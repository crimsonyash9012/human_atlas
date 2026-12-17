"use client";

import { ArrowLeft, ArrowRight, Check, CircleHelp, FileText, LockKeyhole, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createAtlas } from "../lib/api-client";
import { useAtlasStore } from "../lib/atlas-store";
import { Brand } from "./brand";

const sampleStory =
  "After the quarterly presentation, my manager said the recommendation felt rushed. I stayed quiet even though I disagreed with part of the feedback. I was anxious that pushing back in front of everyone could damage the relationship. Later, I wrote down that I want to express disagreement clearly without making the conversation adversarial.";

const processingStages = [
  { key: "source", label: "Saving your story" },
  { key: "graph", label: "Creating the atlas" },
  { key: "workflow", label: "AI is reading your story and building the map" },
  { key: "loading", label: "Preparing the graph view" },
  { key: "open", label: "Opening your map" },
];

export function NewAtlasPage() {
  const router = useRouter();
  const [story, setStory] = useState("");
  const [title, setTitle] = useState("");
  const [saveState, setSaveState] = useState<"Not saved" | "Saving…" | "Draft saved" | "Held in this session">("Not saved");
  const [processing, setProcessing] = useState(false);
  const [stage, setStage] = useState(0);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdAtlasId, setCreatedAtlasId] = useState<string | null>(null);
  const [initialJobState, setInitialJobState] = useState<string | null>(null);
  const draftId = useRef<string | null>(null);
  const savedDraftId = useRef<string | null>(null);
  const creationId = useRef<string | null>(null);
  const creationRequest = useRef<AbortController | null>(null);
  const words = useMemo(() => story.trim() ? story.trim().split(/\s+/u).length : 0, [story]);

  const abortCreation = useCallback(() => {
    creationRequest.current?.abort();
    creationRequest.current = null;
  }, []);

  useEffect(() => {
    if (!story) return;
    let request: AbortController | null = null;
    const timer = setTimeout(async () => {
      draftId.current ??= crypto.randomUUID();
      request = new AbortController();
      try {
        const response = await fetch("/api/v1/drafts", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title, content: story, draftId: draftId.current }),
          signal: request.signal,
        });
        const result = (await response.json()) as { saved?: boolean; draft_id?: string };
        if (!response.ok) throw new Error("Draft save failed");
        savedDraftId.current = result.saved && result.draft_id ? result.draft_id : null;
        setSaveState(savedDraftId.current ? "Draft saved" : "Held in this session");
      } catch {
        if (request?.signal.aborted) return;
        // The editor keeps the current in-memory draft even if the durable demo store is unavailable.
        savedDraftId.current = null;
        setSaveState("Held in this session");
      }
    }, 700);
    return () => {
      clearTimeout(timer);
      request?.abort();
    };
  }, [story, title]);

  useEffect(() => abortCreation, [abortCreation]);

  const begin = async () => {
    if (!story.trim()) return;
    abortCreation();
    creationId.current ??= crypto.randomUUID();
    const request = new AbortController();
    creationRequest.current = request;
    setProcessing(true);
    setStage(0);
    setComplete(false);
    setError(null);
    setCreatedAtlasId(null);
    setInitialJobState(null);
    try {
      setStage(2);
      const result = await createAtlas({
        title,
        sourceText: story,
        draftId: savedDraftId.current,
        idempotencyKey: creationId.current,
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      setStage(3);
      setCreatedAtlasId(result.graph.id);
      setInitialJobState(result.initialExpansion?.job.state ?? null);
      // The initial analysis is applied on creation; only a still-open proposal needs a review link.
      useAtlasStore.getState().setRemoteWorkspace({
        atlasId: result.graph.id,
        patchId: result.initialExpansion?.job.state === "ready_for_review" ? result.initialExpansion.job.patch_id : null,
        version: result.graph.version,
      });
      setComplete(true);
      setStage(4);
      router.push(`/atlases/${encodeURIComponent(result.graph.id)}/overview`);
    } catch (caught) {
      if (request.signal.aborted) return;
      setError(caught instanceof Error ? caught.message : "The atlas could not be created.");
      setProcessing(false);
      setComplete(false);
    } finally {
      if (creationRequest.current === request) creationRequest.current = null;
    }
  };

  const cancelProcessing = () => {
    abortCreation();
    setProcessing(false);
    setComplete(false);
    setError(null);
  };

  return (
    <main className="capture-page">
      <header className="capture-header">
        <Brand />
        <nav><Link href="/atlases"><ArrowLeft size={15} /> Your atlases</Link><span>{saveState === "Draft saved" && <Check size={12} />}{saveState}</span><button aria-label="Help"><CircleHelp size={17} /></button></nav>
      </header>

      {!processing ? <section className="capture-layout">
        <aside>
          <span className="capture-step">New atlas · Story 1</span>
          <h1>What feels complicated right now?</h1>
          <p>Write it as it comes. The AI reads the whole story, works out what is happening underneath and builds your map. Your words are kept exactly as written.</p>
          <div className="capture-prompts">
            <span>You might include</span>
            <p>What happened?</p><p>What did you notice or feel?</p><p>What is still unclear?</p><p>What changed afterward?</p>
          </div>
          <button className="sample-story-button" onClick={() => { setStory(sampleStory); setTitle("Setting boundaries at work"); }}><FileText size={15} /> Use a fictional example</button>
          <div className="capture-privacy"><LockKeyhole size={17} /><p><strong>Private draft</strong><br />Your source is never overwritten by the map.</p></div>
        </aside>
        <div className="story-editor">
          <div className="story-editor__title"><label htmlFor="atlas-title">Atlas title <span>Optional</span></label><input id="atlas-title" value={title} onChange={(event) => { setTitle(event.target.value); if (story) setSaveState("Saving…"); }} placeholder="Untitled atlas" maxLength={200} /></div>
          <div className="story-editor__body"><label className="sr-only" htmlFor="story">Your story</label><textarea id="story" value={story} onChange={(event) => { setStory(event.target.value); setSaveState("Saving…"); }} placeholder="Start wherever makes sense…" maxLength={60_000} autoFocus /></div>
          <div className="story-editor__footer">
            <span className={words > 0 && words < 100 ? "is-warning" : ""}>{words.toLocaleString()} words {words > 0 && words < 100 && "· a shorter note will produce a sparse map"}</span>
            <button className="button button--ink" disabled={!story.trim() || processing} onClick={() => void begin()}>Build my map <ArrowRight size={16} /></button>
          </div>
          {error && <div className="capture-error" role="alert"><CircleHelp size={16} /><span>{error}</span></div>}
        </div>
      </section> : <section className="processing-layout">
        <div className="processing-card">
          <span className="section-label">Building your map</span>
          <h1>{complete ? "Your map is ready." : "Reading your story."}</h1>
          <p>{complete ? "Every node links back to the words in your story it came from. Edit anything, ask about any node, or extend it." : "The AI is identifying the people, events, feelings, beliefs and underlying needs in your story, then connecting them. This usually takes 10–30 seconds."}</p>
          <div className="processing-progress"><span style={{ width: `${complete ? 100 : ((stage + 1) / processingStages.length) * 100}%` }} /></div>
          <ol>{processingStages.map((item, index) => <li key={item.key} className={complete || index < stage ? "is-complete" : index === stage ? "is-active" : ""}><i>{complete || index < stage ? <Check size={12} /> : index + 1}</i><span>{item.label}</span>{index === 2 && <small>{initialJobState ? (initialJobState === "completed" ? "Map built" : initialJobState.replaceAll("_", " ")) : "Usually 10–30 seconds"}</small>}</li>)}</ol>
          {!complete ? <button className="cancel-processing" onClick={cancelProcessing}><X size={14} /> Cancel mapping</button> : <div className="processing-actions">{createdAtlasId && <Link className="button button--ink" href={`/atlases/${encodeURIComponent(createdAtlasId)}/overview`}>Open map <ArrowRight size={16} /></Link>}<span><ShieldCheck size={14} /> Every node is linked to your story</span></div>}
        </div>
        <aside className="processing-source"><span>Source saved</span><h2>{title || "Untitled atlas"}</h2><p>{story.slice(0, 330)}{story.length > 330 ? "…" : ""}</p><div><Check size={13} /> Saved exactly as written</div></aside>
      </section>}
    </main>
  );
}
