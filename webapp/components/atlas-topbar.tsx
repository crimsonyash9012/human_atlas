"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  CloudOff,
  History,
  PanelRightOpen,
  RotateCcw,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiMode, deleteAtlas } from "../lib/api-client";
import { useAtlasStore } from "../lib/atlas-store";
import type { AtlasView } from "../lib/types";

const viewLabels: Record<AtlasView, string> = { overview: "Overview", focus: "Focus" };

export function AtlasTopbar({
  atlasId,
  title: atlasTitle = "Setting boundaries at work",
  version = 1,
}: {
  atlasId: string;
  title?: string;
  version?: number;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(atlasTitle);
  const [deleting, setDeleting] = useState(false);
  const view = useAtlasStore((state) => state.view);
  const savedState = useAtlasStore((state) => state.savedState);
  const openPanel = useAtlasStore((state) => state.openPanel);
  const inspectorCollapsed = useAtlasStore((state) => state.inspectorCollapsed);
  const toggleInspector = useAtlasStore((state) => state.toggleInspector);

  useEffect(() => {
    setTitle(atlasTitle);
  }, [atlasTitle]);

  const onDelete = async () => {
    if (deleting) return;
    const confirmed = window.confirm(`Delete “${title}”? This cannot be undone.`);
    if (!confirmed) return;
    setDeleting(true);
    try {
      if (apiMode() === "configured") {
        await deleteAtlas(atlasId, version);
      }
      useAtlasStore.setState({ toast: "Atlas deleted.", panel: "none" });
      router.push("/atlases");
    } catch (error) {
      setDeleting(false);
      useAtlasStore.setState({
        toast: error instanceof Error ? error.message : "Could not delete this atlas.",
      });
    }
  };

  return <header className="atlas-topbar">
    <div className="topbar-history"><Link href="/atlases" aria-label="Back to your atlases"><ArrowLeft size={15} /></Link><button aria-label="Forward" disabled><ArrowRight size={15} /></button></div>
    <div className="topbar-breadcrumb"><span>Personal</span><i>/</i><input aria-label="Atlas title" value={title} onChange={(event) => title.length < 200 && setTitle(event.target.value)} /><i>/</i><span>{viewLabels[view]}</span></div>
    <span className={`save-state save-state--${savedState.toLowerCase().replace("…", "").replace(" ", "-")}`}>{savedState === "Offline" ? <CloudOff size={12} /> : savedState === "Conflict" ? <RotateCcw size={12} /> : <Check size={12} />}{savedState}</span>
    <div className="topbar-actions">
      <button onClick={() => openPanel("history")} title="History"><History size={15} /><span>History</span></button>
      {inspectorCollapsed && <button title="Open inspector" onClick={toggleInspector}><PanelRightOpen size={15} /></button>}
      <button className="topbar-delete" onClick={onDelete} disabled={deleting} title="Delete atlas"><Trash2 size={15} /><span>{deleting ? "Deleting…" : "Delete"}</span></button>
    </div>
  </header>;
}
