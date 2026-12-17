"use client";

import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Eye,
  LockKeyhole,
  MessageCircleQuestion,
  Quote,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import { LandingAuthControls } from "./auth-controls";
import { Brand } from "./brand";

const sampleNodes = [
  {
    id: "event",
    type: "Event",
    label: "Received difficult feedback",
    state: "You wrote",
    className: "sample-node--event",
  },
  {
    id: "action",
    type: "Behavior",
    label: "Stayed quiet in the meeting",
    state: "AI extracted",
    className: "sample-node--action",
  },
  {
    id: "belief",
    type: "Belief",
    label: "Disagreement may damage the relationship",
    state: "AI inferred",
    className: "sample-node--belief",
  },
  {
    id: "goal",
    type: "Goal",
    label: "Express disagreement clearly and calmly",
    state: "You confirmed",
    className: "sample-node--goal",
  },
];

export function LandingPage() {
  const [selected, setSelected] = useState("belief");
  const selectedNode = sampleNodes.find((node) => node.id === selected) ?? sampleNodes[2];

  return (
    <main className="lp">
      <nav className="lp-nav" aria-label="Primary navigation">
        <Brand />
        <div className="lp-nav__links">
          <a href="#how">How it works</a>
          <a href="#grounded">Grounded answers</a>
          <Link href="/atlases">Your atlases</Link>
        </div>
        <div className="lp-nav__actions">
          <LandingAuthControls />
        </div>
      </nav>

      <section className="lp-hero">
        <div className="lp-hero__copy">
          <p className="lp-hero__eyebrow"><strong>HUMAN ATLAS</strong><span>Story to map</span></p>
          <h1>Tell your story. See what&rsquo;s underneath.</h1>
          <div className="lp-actions">
            <Link className="button button--ink button--large" href="/onboarding">
              Start your atlas <ArrowRight size={17} />
            </Link>
            <Link className="button button--ghost button--large" href="/atlases/work-boundaries/overview">
              See an example
            </Link>
          </div>
        </div>
        <p className="lp-hero__aside">
          <strong>Write what happened in your own words.</strong>{" "}
          The AI reads all of it, names the people, feelings, beliefs and needs involved, and builds a map you can question, edit and extend.
        </p>
      </section>

      <section className="lp-preview" aria-label="Interactive fictional sample">
        <div className="sample-shell">
          <div className="sample-shell__top">
            <div>
              <span className="sample-kicker">Fictional sample</span>
              <h2>Setting boundaries at work</h2>
            </div>
            <span className="saved-pill"><Check size={12} /> Saved</span>
          </div>
          <div className="sample-shell__body">
            <div className="sample-map">
              <div className="sample-grid" aria-hidden="true" />
              <div className="sample-connector connector-1" aria-hidden="true"><span>followed by</span></div>
              <div className="sample-connector connector-2" aria-hidden="true"><span>may contribute to</span></div>
              <div className="sample-connector connector-3" aria-hidden="true"><span>complicates</span></div>
              {sampleNodes.map((node) => (
                <button
                  className={`sample-node ${node.className} ${selected === node.id ? "is-selected" : ""}`}
                  data-id={node.id}
                  key={node.id}
                  onClick={() => setSelected(node.id)}
                  aria-pressed={selected === node.id}
                >
                  <span className="sample-node__meta"><span>{node.type}</span><i>{node.state}</i></span>
                  <strong>{node.label}</strong>
                </button>
              ))}
              <span className="sample-hint"><Sparkles size={13} /> Select a node to inspect it</span>
            </div>
            <aside className="sample-inspector">
              <span className="sample-inspector__type">{selectedNode.type}</span>
              <h3>{selectedNode.label}</h3>
              <span className="epistemic-chip">{selectedNode.state}</span>
              <div className="sample-inspector__section">
                <span>Why it is here</span>
                <p>
                  {selected === "belief"
                    ? "Inferred from “I was anxious that pushing back in front of everyone could damage the relationship.”"
                    : "Taken directly from a passage in the fictional story."}
                </p>
              </div>
              <button className="evidence-button"><Eye size={15} /> View source evidence <ChevronRight size={14} /></button>
              <div className="sample-inspector__controls">
                <button><Check size={13} /> Confirm</button>
                <button><RotateCcw size={13} /> Challenge</button>
              </div>
            </aside>
          </div>
          <div className="sample-command">
            <span>Asking about · {selectedNode.label}</span>
            <p>Why do I avoid disagreeing with my manager?</p>
            <ArrowRight size={16} />
          </div>
        </div>
        <small className="lp-caption">Fictional sample</small>
      </section>

      <section className="lp-section" id="how">
        <span className="lp-eyebrow">How it works</span>
        <h2>From one story to a map of what drives it.</h2>
        <p className="lp-lede">No forms and no categories to fill in. Write the story; the analysis does the structuring.</p>
        <div className="lp-grid">
          <article className="lp-card">
            <span className="lp-step">01</span>
            <h3>Write what happened</h3>
            <p>A conversation, a decision, a feeling you keep coming back to. Your words are saved exactly as written.</p>
          </article>
          <article className="lp-card">
            <span className="lp-step">02</span>
            <h3>AI builds the map</h3>
            <p>It identifies events, emotions and behaviours, then the beliefs, needs and patterns underneath, and connects them.</p>
          </article>
          <article className="lp-card">
            <span className="lp-step">03</span>
            <h3>Click a node and ask</h3>
            <p>Ask anything about any node. Go deeper with causes, patterns, needs or another reading, and keep what fits.</p>
          </article>
        </div>
      </section>

      <section className="lp-section" id="grounded">
        <span className="lp-eyebrow">Grounded answers</span>
        <h2>Answers about your story, not generic advice.</h2>
        <div className="lp-grid">
          <article className="lp-card">
            <Quote size={20} />
            <h3>Quotes, checked</h3>
            <p>Every node and answer points to the exact words in your story it rests on. Quotes are verified before they appear.</p>
          </article>
          <article className="lp-card">
            <MessageCircleQuestion size={20} />
            <h3>The whole context</h3>
            <p>Each question is answered with your full story, the node you selected and everything connected to it.</p>
          </article>
          <article className="lp-card">
            <ShieldCheck size={20} />
            <h3>Possibilities, not verdicts</h3>
            <p>No diagnoses and no labels. Interpretations are offered as possibilities, with another reading alongside.</p>
          </article>
        </div>
      </section>

      <section className="lp-cta">
        <h2>Start with one situation.</h2>
        <p className="lp-cta__promise">You control the map; AI suggestions are not facts.</p>
        <p><LockKeyhole size={14} /> Private to your workspace. Edit, archive or delete anything.</p>
        <Link className="button button--ink button--large" href="/onboarding">Start your atlas <ArrowRight size={17} /></Link>
      </section>

      <footer className="lp-footer">
        <Brand />
        <span>For personal reflection. Not medical care. In an emergency, contact local emergency services.</span>
      </footer>
    </main>
  );
}
