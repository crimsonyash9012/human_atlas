"use client";

import {
  BookOpen,
  Bookmark,
  Check,
  ChevronRight,
  Download,
  Eye,
  FileJson,
  FileText,
  Filter,
  GitCompareArrows,
  Link2,
  Search,
  ShieldCheck,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { demoStories, versions } from "../lib/demo-data";
import { useAtlasStore } from "../lib/atlas-store";
import type { PatchOperation } from "../lib/types";
import { stateLabels, typeLabels } from "./atlas-node";

function PanelShell({ title, subtitle, children, wide = false, side = false }: { title: string; subtitle?: string; children: React.ReactNode; wide?: boolean; side?: boolean }) {
  const close = () => useAtlasStore.getState().openPanel("none");
  return <div className={`overlay-root ${side ? "overlay-root--side" : ""}`} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}><section className={`overlay-panel ${wide ? "overlay-panel--wide" : ""} ${side ? "overlay-panel--side" : ""}`} role="dialog" aria-modal="true" aria-label={title}><header><div><span>{subtitle}</span><h2>{title}</h2></div><button onClick={close} aria-label="Close panel"><X size={17} /></button></header>{children}</section></div>;
}

function SearchPanel() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const nodes = useAtlasStore((state) => state.nodes);
  const results = useMemo(() => nodes.filter((node) => !query || `${node.label} ${node.description} ${typeLabels[node.type]}`.toLowerCase().includes(query.toLowerCase())).filter((node) => filter === "All" || typeLabels[node.type] === filter), [nodes, query, filter]);
  const openResult = (id: string) => { useAtlasStore.getState().selectNode(id); useAtlasStore.getState().openPanel("none"); };
  return <PanelShell title="Search this atlas" subtitle="⌘ K · Global search" wide><div className="search-panel"><div className="search-input-large"><Search size={18} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search labels, evidence, sources, or questions…" /><kbd>Esc</kbd></div><div className="search-filters"><Filter size={13} />{["All", "Event", "Emotion", "Belief", "Question"].map((item) => <button key={item} className={filter === item ? "is-active" : ""} onClick={() => setFilter(item)}>{item}</button>)}</div><div className="search-results"><div className="search-results__meta"><span>{results.length} semantic objects</span><small>Protected lexical search · current workspace</small></div>{results.map((node) => <button key={node.id} onClick={() => openResult(node.id)}><span className={`search-type search-type--${node.type}`}>{typeLabels[node.type]}</span><div><strong>{node.label}</strong><small>{node.description}</small></div><span className={`search-state search-state--${node.epistemic}`}>{stateLabels[node.epistemic]}</span><ChevronRight size={14} /></button>)}{results.length === 0 && <div className="empty-search"><Search size={22} /><h3>No results for “{query}”</h3><p>Try a broader phrase or remove the type filter.</p><button onClick={() => { setQuery(""); setFilter("All"); }}>Clear search</button></div>}</div></div></PanelShell>;
}

function SourcePanel() {
  const [storyId, setStoryId] = useState("story-1");
  const nodes = useAtlasStore((state) => state.nodes);
  const selectedNodeId = useAtlasStore((state) => state.selectedNodeId);
  const node = nodes.find((item) => item.id === selectedNodeId) ?? nodes.find((item) => item.id === "belief") ?? nodes[0];
  if (!node) return <PanelShell title="Source evidence" subtitle="No selection" wide><div className="empty-search"><BookOpen size={22} /><h3>No graph object selected</h3><p>Select an object on the atlas to inspect linked source evidence.</p></div></PanelShell>;
  const story = demoStories.find((item) => item.id === storyId) ?? demoStories[0];
  const evidence = node.evidence.find((item) => item.sourceTitle === story.title) ?? node.evidence[0];
  const highlighted = evidence && story.text.includes(evidence.excerpt)
    ? [story.text.slice(0, story.text.indexOf(evidence.excerpt)), evidence.excerpt, story.text.slice(story.text.indexOf(evidence.excerpt) + evidence.excerpt.length)]
    : [story.text, "", ""];
  return <PanelShell title="Source evidence" subtitle={`${node.evidence.length} passages linked to selection`} wide><div className="source-panel"><aside>{demoStories.map((item) => <button className={story.id === item.id ? "is-active" : ""} key={item.id} onClick={() => setStoryId(item.id)}><FileText size={15} /><span><strong>{item.title}</strong><small>{item.revision}<br />{item.date}</small></span></button>)}</aside><article className="source-document"><header><div><span>{story.revision}</span><h3>{story.title}</h3></div><div><span>{story.wordCount} words</span><button><Bookmark size={14} /> Save passage</button></div></header><div className="source-provenance"><ShieldCheck size={14} /><span>Immutable source · Unicode offsets preserved</span>{evidence && <small>characters {evidence.start}–{evidence.end}</small>}</div><div className="source-copy"><p>{highlighted[0]}{highlighted[1] && <mark>{highlighted[1]}<span>{evidence?.role} · {evidence?.directness}</span></mark>}{highlighted[2]}</p></div><footer><span><BookOpen size={13} /> Story revision: {story.id}-r1</span><span>Added by you · never overwritten</span></footer></article><aside className="source-link-detail"><span className="inspector-section-label">Linked object</span><strong>{node.label}</strong><span className={`state-pill state-pill--${node.epistemic}`}>{stateLabels[node.epistemic]}</span><dl><div><dt>Evidence role</dt><dd>{evidence?.role ?? "No link"}</dd></div><div><dt>Directness</dt><dd>{evidence?.directness ?? "—"}</dd></div><div><dt>Independence group</dt><dd>{evidence?.independenceGroup ?? "—"}</dd></div></dl><button onClick={() => useAtlasStore.getState().setInspectorTab("evidence")}>Open in inspector <ChevronRight size={13} /></button></aside></div></PanelShell>;
}

function HistoryPanel() {
  const [preview, setPreview] = useState<string | null>(null);
  const previewVersion = versions.find((version) => version.id === preview);
  return <PanelShell title="Version history" subtitle="Reversible, append-only changes" side><div className="history-panel">{previewVersion && <div className="version-preview-banner"><Eye size={15} /><div><strong>Previewing version {previewVersion.version}</strong><span>Read-only · current atlas is unchanged</span></div><button onClick={() => setPreview(null)}>Exit preview</button></div>}<div className="history-list">{versions.map((version, index) => <article key={version.id} className={preview === version.id ? "is-previewed" : ""}><div className="history-line"><i>{index === 0 ? <Check size={11} /> : version.version}</i>{index < versions.length - 1 && <span />}</div><div className="history-entry"><div><span>{version.timestamp}</span><small>Version {version.version}</small></div><h3>{version.title}</h3><p>{version.description}</p><footer><span>{version.actor}</span><span>+{version.changes.added} added</span><span>~{version.changes.changed} changed</span>{version.changes.removed > 0 && <span>-{version.changes.removed} removed</span>}</footer><div><button onClick={() => setPreview(version.id)}><Eye size={13} /> Preview</button>{index > 0 && <button><GitCompareArrows size={13} /> Compare</button>}{index > 0 && <button onClick={() => useAtlasStore.setState({ toast: `Version ${version.version} restored as a new compensating version.`, panel: "none" })}><Undo2 size={13} /> Restore</button>}</div></div></article>)}</div><div className="history-integrity"><ShieldCheck size={14} /><p>Restoring never rewrites history. It creates a new version that compensates for later changes.</p></div></div></PanelShell>;
}

function ExportPanel() {
  const [scope, setScope] = useState("Current view");
  const [format, setFormat] = useState("Readable PDF");
  const [redactSources, setRedactSources] = useState(true);
  const [redactNames, setRedactNames] = useState(false);
  const [ready, setReady] = useState(false);
  const prepare = async () => {
    try { await fetch("/api/v1/exports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scope, format, redactSources, redactNames }) }); } catch {}
    setReady(true);
  };
  return <PanelShell title="Export with control" subtitle="Redaction preview" wide><div className="export-panel"><section><span className="inspector-section-label">1. Choose scope</span><div className="export-options">{["Current view", "Selected neighborhood", "Complete atlas"].map((item) => <label key={item} className={scope === item ? "is-active" : ""}><input type="radio" name="scope" checked={scope === item} onChange={() => setScope(item)} /><i>{scope === item && <Check size={11} />}</i><div><strong>{item}</strong><small>{item === "Current view" ? "11 visible objects and displayed connections" : item === "Selected neighborhood" ? "Selected object plus one hop" : "27 objects, 2 sources, and review history"}</small></div></label>)}</div></section><section><span className="inspector-section-label">2. Redact sensitive detail</span><label className="export-toggle"><div><strong>Hide source excerpts</strong><small>Keep object labels and evidence counts, remove quoted writing.</small></div><span className="switch"><input type="checkbox" checked={redactSources} onChange={(event) => setRedactSources(event.target.checked)} /><i /></span></label><label className="export-toggle"><div><strong>Replace person labels</strong><small>Use “Person 1,” “Person 2,” and so on.</small></div><span className="switch"><input type="checkbox" checked={redactNames} onChange={(event) => setRedactNames(event.target.checked)} /><i /></span></label></section><section><span className="inspector-section-label">3. Format</span><div className="format-options">{[{ name: "Readable PDF", icon: FileText }, { name: "Structured JSON", icon: FileJson }].map(({ name, icon: Icon }) => <button key={name} className={format === name ? "is-active" : ""} onClick={() => setFormat(name)}><Icon size={18} /><strong>{name}</strong><small>{name === "Readable PDF" ? "Evidence-aware brief and visual outline" : "Schema-versioned graph and provenance"}</small>{format === name && <Check size={13} />}</button>)}</div></section><div className="export-preview"><div><Eye size={14} /><span>Preview summary</span></div><p>{scope} · {format} · {redactSources ? "source excerpts hidden" : "source excerpts included"} · {redactNames ? "person labels replaced" : "person labels retained"}</p><small>Exports contain visible epistemic labels and AI limitations.</small></div><button className="button button--ink export-submit" onClick={prepare}>{ready ? <><Check size={15} /> Export prepared</> : <><Download size={15} /> Prepare private export</>}</button></div></PanelShell>;
}

function PatchDecisionButton({ operation, decision, icon: Icon, label }: { operation: PatchOperation; decision: PatchOperation["decision"]; icon: typeof Check; label: string }) {
  const decide = useAtlasStore((state) => state.decidePatch);
  return <button className={operation.decision === decision ? "is-active" : ""} onClick={() => decide(operation.id, decision)} title={label}><Icon size={13} />{label}</button>;
}

function confidenceLabel(confidence?: PatchOperation["confidence"]) {
  if (!confidence) return null;
  if (confidence === "strong") return "Strong support";
  if (confidence === "mixed") return "Mixed support";
  return "Limited support";
}

function ReviewPanel() {
  const patch = useAtlasStore((state) => state.patch);
  const commitPatch = useAtlasStore((state) => state.commitPatch);
  const decide = useAtlasStore((state) => state.decidePatch);
  const accepted = patch.filter((item) => item.decision === "accepted").length;
  const answer = patch.find((item) => item.question);
  // Links follow their node's decision automatically, so only node proposals are listed.
  const proposals = patch.filter((item) => item !== answer && item.nodeType);
  const acceptedNodes = patch.filter((item) => item.nodeType && item.decision === "accepted").length;
  const pendingNodes = patch.filter((item) => item.nodeType && item.decision === "pending").length;
  const saveAnswer = async () => {
    if (!answer) return;
    decide(answer.id, "accepted");
    await commitPatch();
  };

  return (
    <PanelShell title={answer ? "Answer" : "Suggested additions"} subtitle={answer ? "Grounded in your story and the selected node" : "Nothing changes until you accept"} side>
      <div className="review-panel">
        {answer && (
          <article className={`answer-card patch-operation--${answer.decision}`}>
            <p className="answer-card__question">{answer.question}</p>
            <div className="answer-card__body">
              {answer.detail.split(/\n{2,}/u).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
            </div>
            {answer.quotes && answer.quotes.length > 0 && (
              <div className="answer-card__quotes">
                <span className="inspector-section-label">From your story</span>
                {answer.quotes.map((quote) => <blockquote key={quote}>“{quote}”</blockquote>)}
              </div>
            )}
            {answer.alternative && <p className="answer-card__extra"><strong>Another reading</strong>{answer.alternative}</p>}
            {answer.followUp && <p className="answer-card__extra"><strong>To reflect on</strong>{answer.followUp}</p>}
            <footer>
              <span>Save as <em>{answer.title}</em></span>
              <div>
                <button type="button" className={answer.decision === "accepted" ? "is-active" : ""} onClick={() => void saveAnswer()}><Check size={13} />Add to map</button>
                <PatchDecisionButton operation={answer} decision="rejected" icon={X} label="Discard" />
              </div>
            </footer>
          </article>
        )}

        {!answer && (
          <div className="review-summary">
            <div>
              <Sparkles size={15} />
              <span>{proposals.length} suggestion{proposals.length === 1 ? "" : "s"} from your story</span>
            </div>
            <p>Each one quotes the part of your story it comes from. Accept what fits; skip the rest.</p>
          </div>
        )}

        <div className="review-groups">
          {proposals.map((operation) => (
            <article key={operation.id} className={`patch-operation patch-operation--${operation.decision}`}>
              <header>
                <span>{operation.nodeType ? operation.nodeType.replace(/_/gu, " ") : "Connection"}</span>
                {operation.confidence && <small>{confidenceLabel(operation.confidence)}</small>}
              </header>
              <h3>{operation.title}</h3>
              <p>{operation.detail}</p>
              {operation.quotes?.[0] && <blockquote>“{operation.quotes[0]}”</blockquote>}
              {operation.dependsOn && operation.decision === "deferred" && (
                <div className="dependency-note">
                  <Link2 size={12} />
                  <span>Deferred because the node it connects was not accepted.</span>
                </div>
              )}
              <footer>
                <span />
                <div>
                  <PatchDecisionButton operation={operation} decision="accepted" icon={Check} label="Accept" />
                  <PatchDecisionButton operation={operation} decision="rejected" icon={X} label="Skip" />
                </div>
              </footer>
            </article>
          ))}
        </div>

        {proposals.length > 0 && <div className="review-commit">
          <div>
            <strong>{acceptedNodes} accepted · {pendingNodes} pending</strong>
            <button type="button" className="text-button" onClick={() => patch.forEach((item) => item.decision !== "accepted" && decide(item.id, "accepted"))}>Accept all</button>
          </div>
          <button className="button button--ink" disabled={accepted === 0} onClick={commitPatch}>
            Add {acceptedNodes || ""} to map
          </button>
        </div>}
      </div>
    </PanelShell>
  );
}

export function AtlasOverlays() {
  const panel = useAtlasStore((state) => state.panel);
  if (panel === "search") return <SearchPanel />;
  if (panel === "sources") return <SourcePanel />;
  if (panel === "history") return <HistoryPanel />;
  if (panel === "export") return <ExportPanel />;
  if (panel === "review") return <ReviewPanel />;
  return null;
}

export function AtlasToast() {
  const toast = useAtlasStore((state) => state.toast);
  const dismiss = useAtlasStore((state) => state.dismissToast);
  if (!toast) return null;
  return (
    <div className="atlas-toast" role="status">
      <Check size={14} aria-hidden="true" />
      <span>{toast}</span>
      <button type="button" onClick={dismiss} aria-label="Dismiss">
        <X size={13} />
      </button>
    </div>
  );
}
