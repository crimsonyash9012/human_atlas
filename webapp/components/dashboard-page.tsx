"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  ArrowRight,
  ChevronRight,
  CircleHelp,
  Ellipsis,
  FilePlus2,
  FolderClock,
  LayoutGrid,
  ListFilter,
  LockKeyhole,
  Plus,
  Search,
  Settings,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { apiMode, listAtlases } from "../lib/api-client";
import { DashboardAuthControls } from "./auth-controls";
import { Brand } from "./brand";

const filters = ["All", "Active", "Processing", "Archived"] as const;

export function DashboardPage() {
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const { data: atlases = [], isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: ["atlases", apiMode()],
    queryFn: listAtlases,
    retry: false,
  });
  const visibleAtlases = useMemo(
    () =>
      atlases.filter((atlas) => {
        if (filter === "All") return true;
        return atlas.status === filter.toLowerCase();
      }),
    [atlases, filter],
  );

  return (
    <main className="dashboard-page">
      <aside className="dashboard-rail">
        <Brand compact />
        <nav aria-label="Workspace navigation">
          <Link className="is-active" href="/atlases" aria-label="Atlases"><LayoutGrid size={18} /></Link>
          <button aria-label="Search"><Search size={18} /></button>
          <button aria-label="Recent activity"><FolderClock size={18} /></button>
          <button aria-label="Archived atlases"><Archive size={18} /></button>
        </nav>
        <div className="dashboard-rail__bottom">
          <Link href="/settings/appearance" aria-label="Settings"><Settings size={18} /></Link>
          <button aria-label="Help"><CircleHelp size={18} /></button>
          <DashboardAuthControls />
        </div>
      </aside>

      <section className="dashboard-main">
        <header className="dashboard-topbar">
          <div>
            <span className="workspace-name">Personal workspace</span>
            <span className="workspace-private"><LockKeyhole size={11} /> Private</span>
          </div>
          <button className="dashboard-search" aria-label="Search atlases"><Search size={15} /><span>Search your atlases</span><kbd>⌘ K</kbd></button>
          <Link className="button button--small button--ink" href="/atlases/new"><Plus size={15} /> New atlas</Link>
        </header>

        <div className="dashboard-content">
          <div className="dashboard-heading">
            <div>
              <span className="dashboard-date">Sunday · 12 July</span>
              <h1>Continue making sense of things.</h1>
              <p>Your atlas returns exactly where you left it. Nothing changes without your review.</p>
            </div>
            <div className="dashboard-summary" aria-label="Workspace summary">
              <div><strong>4</strong><span>Atlases</span></div>
              <div><strong>9</strong><span>Open questions</span></div>
              <div><strong>7</strong><span>Changes to review</span></div>
            </div>
          </div>

          <section className="dashboard-section">
            <div className="dashboard-section__heading">
              <div><h2>Your atlases</h2><p>Recently opened and in progress</p></div>
              <div className="filter-tabs" role="tablist" aria-label="Filter atlases">
                {filters.map((item) => <button key={item} className={filter === item ? "is-active" : ""} onClick={() => setFilter(item)} role="tab" aria-selected={filter === item}>{item}</button>)}
              </div>
            </div>
            <div className="atlas-card-grid" aria-busy={isLoading}>
              {isError && <div className="empty-filter" role="alert"><CircleHelp size={20} /><p>Your atlases could not be loaded. No demo data was substituted.</p><button disabled={isFetching} onClick={() => void refetch()}>{isFetching ? "Trying again…" : "Try again"}</button></div>}
              {visibleAtlases.map((atlas, index) => (
                <article className={`atlas-card atlas-card--${atlas.status}`} key={atlas.id}>
                  <div className="atlas-card__top">
                    <span className="atlas-card__index">0{index + 1}</span>
                    <button aria-label={`More options for ${atlas.title}`}><Ellipsis size={17} /></button>
                  </div>
                  <Link href={`/atlases/${encodeURIComponent(atlas.id)}/overview`}>
                    <div className="atlas-mini-map" aria-hidden="true"><i /><i /><i /><i /><i /></div>
                    <div className="atlas-card__status">
                      <span className={`status-dot status-dot--${atlas.status}`} />
                      {atlas.status === "active" ? "Active atlas" : atlas.status === "processing" ? "Mapping in progress" : atlas.status === "failed" ? "Needs attention" : "Archived"}
                    </div>
                    <h3>{atlas.title}</h3>
                    <p>{atlas.subtitle}</p>
                  </Link>
                  {atlas.status === "processing" && <div className="atlas-progress"><span style={{ width: `${atlas.progress}%` }} /><small>{atlas.stage}</small></div>}
                  {atlas.status === "failed" && <button className="atlas-retry">Retry mapping <ArrowRight size={13} /></button>}
                  <div className="atlas-card__meta">
                    <span>{atlas.nodeCount} objects</span><span>{atlas.sourceCount} sources</span><span>{atlas.updatedAt}</span>
                  </div>
                </article>
              ))}
              {!isError && !isLoading && visibleAtlases.length === 0 && <div className="empty-filter"><ListFilter size={20} /><p>No atlases match this view.</p><button onClick={() => setFilter("All")}>Show all</button></div>}
            </div>
          </section>

          <div className="dashboard-lower-grid">
            <section className="open-questions-card">
              <div className="dashboard-section__heading"><div><h2>Open questions</h2><p>Useful context the atlas does not have yet</p></div><button>View all <ChevronRight size={14} /></button></div>
              <div className="question-list">
                <Link href="/atlases/work-boundaries/overview"><span>Setting boundaries at work</span><strong>What made the private conversation feel possible?</strong><small>Evidence is limited · asked 12 min ago</small><ChevronRight size={15} /></Link>
                <Link href="/atlases/work-boundaries/overview"><span>Deciding whether to move cities</span><strong>What would “belonging” look like in each place?</strong><small>Unanswered · added yesterday</small><ChevronRight size={15} /></Link>
                <Link href="/atlases/work-boundaries/overview"><span>Returning to a creative practice</span><strong>What part of this matters most right now?</strong><small>Sparse source · 6 days ago</small><ChevronRight size={15} /></Link>
              </div>
            </section>
            <aside className="quick-capture-card">
              <span className="quick-capture-card__icon"><FilePlus2 size={18} /></span>
              <span className="section-label">Start with the story</span>
              <h2>Something on your mind?</h2>
              <p>Write freely. The original text stays unchanged, and a map is only proposed after a safety and evidence check.</p>
              <Link href="/atlases/new">Add a story <ArrowRight size={15} /></Link>
              <div><Sparkles size={13} /><span>Short notes are welcome. Sparse input produces a sparse map.</span></div>
            </aside>
          </div>
        </div>
      </section>
    </main>
  );
}
