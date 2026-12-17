"use client";

import {
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileText,
  GitBranch,
  LayoutDashboard,
  Map,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { demoStories } from "../lib/demo-data";
import { useAtlasStore } from "../lib/atlas-store";
import type { AtlasNodeData, AtlasView } from "../lib/types";
import { Brand } from "./brand";

const views: { id: AtlasView; label: string; icon: typeof Map }[] = [
  { id: "overview", label: "Overview", icon: Map },
  { id: "focus", label: "Focus", icon: GitBranch },
];

function SidebarSection({ title, count, children, initialOpen = true }: { title: string; count?: number; children: React.ReactNode; initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return <section className="sidebar-section"><button className="sidebar-section__title" onClick={() => setOpen((value) => !value)} aria-expanded={open}>{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}<span>{title}</span>{typeof count === "number" && <i>{count}</i>}</button>{open && <div className="sidebar-section__content">{children}</div>}</section>;
}

export function AtlasSidebar({ nodes }: { nodes?: AtlasNodeData[] }) {
  const collapsed = useAtlasStore((state) => state.leftCollapsed);
  const toggleLeft = useAtlasStore((state) => state.toggleLeft);
  const view = useAtlasStore((state) => state.view);
  const setView = useAtlasStore((state) => state.setView);
  const openPanel = useAtlasStore((state) => state.openPanel);
  const questionNodes = nodes?.filter((node) => node.type === "question" && node.epistemic !== "archived") ?? [];
  const sourceNodes = nodes?.filter((node) => node.type === "source") ?? [];

  if (collapsed) return <aside className="atlas-sidebar atlas-sidebar--collapsed" aria-label="Atlas library collapsed"><div className="sidebar-brand"><Brand compact /></div><nav><Link href="/atlases" title="Your atlases"><LayoutDashboard size={17} /></Link><button title="Search" onClick={() => openPanel("search")}><Search size={17} /></button>{views.map(({ id, label, icon: Icon }) => <button key={id} className={view === id ? "is-active" : ""} title={label} onClick={() => setView(id)}><Icon size={17} /></button>)}</nav><button className="sidebar-expand" onClick={toggleLeft} title="Expand library"><PanelLeftOpen size={17} /></button></aside>;

  return <aside className="atlas-sidebar" aria-label="Atlas library">
    <div className="sidebar-brand"><Brand /><button onClick={toggleLeft} title="Collapse library"><PanelLeftClose size={16} /></button></div>
    <Link className="back-to-atlases" href="/atlases"><LayoutDashboard size={14} /> All atlases</Link>
    <button className="sidebar-search" onClick={() => openPanel("search")}><Search size={14} /><span>Search this atlas</span><kbd>⌘K</kbd></button>
    <div className="sidebar-scroll">
      <SidebarSection title="Views">
        {views.map(({ id, label, icon: Icon }) => <button className={`sidebar-row ${view === id ? "is-active" : ""}`} key={id} onClick={() => setView(id)}><Icon size={14} /><span>{label}</span>{view === id && <i>Current</i>}</button>)}
      </SidebarSection>
      <SidebarSection title="Open questions" count={nodes ? questionNodes.length : 3}>
        {nodes ? questionNodes.map((node) => <button className="sidebar-text-row" key={node.id} onClick={() => useAtlasStore.getState().selectNode(node.id)}><CircleHelp size={13} /><span>{node.label}</span></button>) : <>
          <button className="sidebar-text-row" onClick={() => useAtlasStore.getState().selectNode("question")}><CircleHelp size={13} /><span>When did this expectation begin?</span></button>
          <button className="sidebar-text-row"><CircleHelp size={13} /><span>What made the private conversation possible?</span></button>
          <button className="sidebar-text-row"><CircleHelp size={13} /><span>What would change the next meeting?</span></button>
        </>}
        {nodes && questionNodes.length === 0 && <button className="sidebar-text-row" disabled><CircleHelp size={13} /><span>No open questions yet</span></button>}
      </SidebarSection>
      <SidebarSection title="Sources" count={nodes ? sourceNodes.length : 2}>
        {nodes ? sourceNodes.map((node) => <button className="sidebar-source" key={node.id} onClick={() => useAtlasStore.getState().selectNode(node.id)}><FileText size={13} /><span><strong>{node.label}</strong><small>{node.description || "Source revision"}</small></span></button>) : demoStories.map((story) => <button className="sidebar-source" key={story.id} onClick={() => openPanel("sources")}><FileText size={13} /><span><strong>{story.title}</strong><small>{story.date}</small></span></button>)}
        {nodes && sourceNodes.length === 0 && <button className="sidebar-source" disabled><FileText size={13} /><span><strong>No source node visible</strong><small>Load a wider neighborhood</small></span></button>}
      </SidebarSection>
    </div>
    <div className="sidebar-footer"><Link href="/settings/privacy-data"><Settings size={14} /> Settings</Link><span className="user-orb">YK</span></div>
  </aside>;
}
