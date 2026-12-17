"use client";

import { Check, ChevronRight, Download, LockKeyhole, Moon, ShieldCheck, Sun, Trash2 } from "lucide-react";
import Link from "next/link";
import { useAtlasStore } from "../lib/atlas-store";
import { Brand } from "./brand";

export function SettingsPage({ section = "privacy-data" }: { section?: string }) {
  const theme = useAtlasStore((state) => state.theme);
  const setTheme = useAtlasStore((state) => state.setTheme);
  const highContrast = useAtlasStore((state) => state.highContrast);
  const toggleHighContrast = useAtlasStore((state) => state.toggleHighContrast);
  const reducedMotion = useAtlasStore((state) => state.reducedMotion);
  const toggleReducedMotion = useAtlasStore((state) => state.toggleReducedMotion);
  const active = ["account", "privacy-data", "appearance", "billing"].includes(section) ? section : "privacy-data";

  return <main className="settings-page">
    <aside className="settings-sidebar"><Brand /><Link href="/atlases">← Back to your atlases</Link><nav><Link className={active === "account" ? "is-active" : ""} href="/settings/account">Account</Link><Link className={active === "privacy-data" ? "is-active" : ""} href="/settings/privacy-data">Privacy & data</Link><Link className={active === "appearance" ? "is-active" : ""} href="/settings/appearance">Appearance</Link><Link className={active === "billing" ? "is-active" : ""} href="/settings/billing">Plan & usage</Link></nav><p>Human Atlas is for personal reflection, not medical care. <a href="#">Read AI limitations</a></p></aside>
    <section className="settings-content">
      {active === "privacy-data" && <><div className="settings-heading"><span>Privacy & data</span><h1>Clear controls for sensitive material.</h1><p>See what is stored, export a copy, or begin deletion. No control is hidden behind a support request.</p></div><div className="settings-groups">
        <article><div><LockKeyhole size={19} /><div><h2>Processing consent</h2><p>Version 2.1 accepted on 12 July 2026. Applies only to atlas generation you initiate.</p></div></div><button>Review notice <ChevronRight size={14} /></button></article>
        <article><div><ShieldCheck size={19} /><div><h2>Cross-atlas context</h2><p>Off. Each atlas is reasoned about independently unless you explicitly select more context.</p></div></div><label className="switch"><input type="checkbox" /><span /></label></article>
        <article><div><Download size={19} /><div><h2>Export your data</h2><p>Create a private JSON and readable HTML export with a redaction preview.</p></div></div><button>Prepare export <ChevronRight size={14} /></button></article>
        <article className="danger-row"><div><Trash2 size={19} /><div><h2>Delete account and atlases</h2><p>Reads are blocked immediately. Canonical records, files, caches, and provider remnants are then reconciled.</p></div></div><button>Begin deletion</button></article>
      </div></>}
      {active === "appearance" && <><div className="settings-heading"><span>Appearance</span><h1>Make the atlas comfortable to read.</h1><p>Display preferences are independent from the meaning and state of graph objects.</p></div><div className="settings-groups appearance-settings">
        <article className="theme-row"><div><Sun size={19} /><div><h2>Theme</h2><p>Choose a semantic light or dark surface.</p></div></div><div className="segmented-control">{(["light", "dark", "system"] as const).map((item) => <button key={item} className={theme === item ? "is-active" : ""} onClick={() => setTheme(item)}>{theme === item && <Check size={12} />}{item}</button>)}</div></article>
        <article><div><Moon size={19} /><div><h2>High contrast</h2><p>Increase borders, focus rings, and foreground contrast without changing status meaning.</p></div></div><label className="switch"><input type="checkbox" checked={highContrast} onChange={toggleHighContrast} /><span /></label></article>
        <article><div><Moon size={19} /><div><h2>Reduce motion</h2><p>Remove panel transitions and animated progress while retaining status text.</p></div></div><label className="switch"><input type="checkbox" checked={reducedMotion} onChange={toggleReducedMotion} /><span /></label></article>
      </div></>}
      {active === "account" && <><div className="settings-heading"><span>Account</span><h1>Your account and active sessions.</h1><p>Identity is managed by an external provider; Human Atlas stores only the provider subject and lifecycle metadata.</p></div><div className="settings-groups"><article><div><span className="settings-avatar">YK</span><div><h2>Yash Kumar</h2><p>Demo workspace owner · yash@example.com</p></div></div><button>Edit profile <ChevronRight size={14} /></button></article><article><div><ShieldCheck size={19} /><div><h2>This session</h2><p>Codex desktop · Bengaluru, India · active now</p></div></div><button>Manage sessions</button></article></div></>}
      {active === "billing" && <><div className="settings-heading"><span>Plan & usage</span><h1>Research beta.</h1><p>This demo has no billing. Production entitlements stay separate from sensitive atlas content.</p></div><div className="plan-card"><span>Current plan</span><h2>Private research beta</h2><p>Unlimited fictional demo atlases · external model calls disabled</p><div><strong>0</strong><span>live provider calls this cycle</span></div></div></>}
    </section>
  </main>;
}
