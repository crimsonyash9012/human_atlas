"use client";

import { ArrowLeft, ArrowRight, Check, ExternalLink, LockKeyhole, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Brand } from "./brand";

const steps = ["Welcome", "Privacy", "Boundaries"];

export function OnboardingPage() {
  const [step, setStep] = useState(0);
  const [adult, setAdult] = useState(false);
  const [consent, setConsent] = useState(false);

  return (
    <main className="onboarding-page">
      <header className="onboarding-header"><Brand /><Link href="/">Leave setup</Link></header>
      <div className="onboarding-layout">
        <aside>
          <span className="section-label">Before you begin</span>
          <h1>A clear promise about sensitive reflection.</h1>
          <p>Human Atlas works with personal writing. Setup is intentionally short, but the important parts are never hidden.</p>
          <ol>{steps.map((name, index) => <li key={name} className={step === index ? "is-active" : step > index ? "is-complete" : ""}><span>{step > index ? <Check size={13} /> : index + 1}</span><div><strong>{name}</strong><small>{index === 0 ? "Intended use" : index === 1 ? "Processing & control" : "What AI can—and cannot—know"}</small></div></li>)}</ol>
          <div className="onboarding-assurance"><ShieldCheck size={20} /><p><strong>Your story remains yours.</strong><br />Export or delete it from settings at any time.</p></div>
        </aside>
        <section className="onboarding-card">
          {step === 0 && <>
            <span className="onboarding-step">Step 1 of 3</span>
            <h2>This is a thinking instrument, not a therapist.</h2>
            <p className="onboarding-lede">Human Atlas helps make your own writing easier to inspect. It does not diagnose, treat, monitor, or know more than the context you choose to share.</p>
            <div className="boundary-list">
              <article><span><Check size={14} /></span><div><strong>AI suggestions stay visibly uncertain</strong><p>Direct statements, extractions, and hypotheses are always distinguished.</p></div></article>
              <article><span><Check size={14} /></span><div><strong>You approve semantic changes</strong><p>New interpretations arrive as a patch you can partially accept, edit, or reject.</p></div></article>
              <article><span><Check size={14} /></span><div><strong>No active crisis monitoring</strong><p>If immediate help is needed, contact local emergency services or a qualified professional.</p></div></article>
            </div>
            <label className="consent-check"><input type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} /><span><i>{adult && <Check size={12} />}</i>I confirm I am 18 or older.</span></label>
          </>}
          {step === 1 && <>
            <span className="onboarding-step">Step 2 of 3</span>
            <h2>Your data is processed only to build the atlas you ask for.</h2>
            <p className="onboarding-lede">The original source is stored as an immutable revision. Approved model providers may process bounded excerpts under configured retention controls.</p>
            <div className="privacy-cards">
              <article><LockKeyhole size={18} /><strong>Private workspace</strong><p>No public links or ad targeting. Access is scoped to your account.</p></article>
              <article><ExternalLink size={18} /><strong>Bounded providers</strong><p>Only the context needed for a specific mapping job is sent.</p></article>
              <article><ArrowLeft size={18} /><strong>Deletion workflow</strong><p>Deletion blocks reads immediately, then reconciles every storage layer.</p></article>
            </div>
            <label className="consent-check"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span><i>{consent && <Check size={12} />}</i>I consent to processing sensitive personal text to create my atlas. <a href="#">Read the detailed notice</a></span></label>
          </>}
          {step === 2 && <>
            <span className="onboarding-step">Step 3 of 3</span>
            <h2>Three labels keep the map honest.</h2>
            <p className="onboarding-lede">You will see these everywhere—in the canvas, history, and exports.</p>
            <div className="epistemic-demo">
              <article className="state-stated"><span>You wrote</span><strong>“I was anxious about pushing back.”</strong><p>A direct statement from your source.</p></article>
              <article className="state-extracted"><span>AI extracted</span><strong>Anxiety about public disagreement</strong><p>Faithful structure tied to exact evidence.</p></article>
              <article className="state-hypothesis"><span>A possibility</span><strong>Public settings may feel especially risky</strong><p>An interpretation to inspect, not a conclusion.</p></article>
            </div>
          </>}
          <div className="onboarding-actions">
            <button className="button button--ghost" disabled={step === 0} onClick={() => setStep((value) => Math.max(0, value - 1))}><ArrowLeft size={16} /> Back</button>
            {step < 2 ? <button className="button button--ink" disabled={(step === 0 && !adult) || (step === 1 && !consent)} onClick={() => setStep((value) => value + 1)}>Continue <ArrowRight size={16} /></button> : <Link className="button button--ink" href="/atlases/new">Add your first story <ArrowRight size={16} /></Link>}
          </div>
        </section>
      </div>
    </main>
  );
}
