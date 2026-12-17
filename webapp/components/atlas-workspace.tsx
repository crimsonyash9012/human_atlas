"use client";

import {
  Focus,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect } from "react";
import { apiMode, getAtlasWorkspace } from "../lib/api-client";
import { useAtlasStore } from "../lib/atlas-store";
import type { AtlasView, AtlasWorkspaceData } from "../lib/types";
import { AtlasCanvas } from "./atlas-canvas";
import { AtlasCommandBar } from "./atlas-command-bar";
import { AtlasInspector } from "./atlas-inspector";
import { AtlasOverlays, AtlasToast } from "./atlas-overlays";
import { AtlasSidebar } from "./atlas-sidebar";
import { AtlasTopbar } from "./atlas-topbar";
import { Brand } from "./brand";

const views: AtlasView[] = ["overview", "focus"];

function WorkspaceCenter({ atlasId, workspace }: { atlasId: string; workspace?: AtlasWorkspaceData }) {
  const view = useAtlasStore((state) => state.view);
  const nodes = useAtlasStore((state) => workspace?.nodes ?? state.nodes);
  const edges = useAtlasStore((state) => workspace?.edges ?? state.edges);
  const showHypotheses = useAtlasStore((state) => state.showHypotheses);
  const toggleHypotheses = useAtlasStore((state) => state.toggleHypotheses);
  const visibleCount = nodes.length;
  const totalCount = workspace?.counts.nodes ?? nodes.length;

  return <section className="workspace-center">
    <div className="workspace-viewbar">
      <div><span>{visibleCount} of {totalCount} objects visible</span>{view === "focus" && <span className="focus-chip"><Focus size={12} /> 1-hop neighborhood</span>}</div>
      <div><label><input type="checkbox" checked={showHypotheses} onChange={toggleHypotheses} /> Possibilities</label></div>
    </div>
    <div className="workspace-stage">
      {view === "overview" && <AtlasCanvas atlasId={atlasId} nodes={nodes} edges={edges} />}
      {view === "focus" && <AtlasCanvas atlasId={atlasId} focus nodes={nodes} edges={edges} />}
    </div>
    <AtlasCommandBar nodes={nodes} />
  </section>;
}

export function AtlasWorkspace({ atlasId, initialView = "overview" }: { atlasId: string; initialView?: AtlasView }) {
  const remoteMode = apiMode() === "configured";
  const { data: workspace, isError, isLoading, error } = useQuery({
    queryKey: ["atlas-workspace", apiMode(), atlasId],
    queryFn: () => getAtlasWorkspace(atlasId),
    enabled: remoteMode,
    retry: false,
  });
  const view = useAtlasStore((state) => state.view);
  const setView = useAtlasStore((state) => state.setView);
  const leftCollapsed = useAtlasStore((state) => state.leftCollapsed);
  const inspectorCollapsed = useAtlasStore((state) => state.inspectorCollapsed);
  const openPanel = useAtlasStore((state) => state.openPanel);
  const selectedNodeId = useAtlasStore((state) => state.selectedNodeId);
  const selectNode = useAtlasStore((state) => state.selectNode);
  const storeNodes = useAtlasStore((state) => state.nodes);
  const patch = useAtlasStore((state) => state.patch);

  useEffect(() => {
    if (!remoteMode) return;
    useAtlasStore.getState().setRemoteWorkspace({
      atlasId,
      version: workspace?.version,
    });
  }, [remoteMode, atlasId, workspace?.version]);

  useEffect(() => {
    setView(initialView === "focus" ? "focus" : "overview");
  }, [initialView, setView]);

  useEffect(() => {
    const path = `/atlases/${encodeURIComponent(atlasId)}/${view}`;
    if (window.location.pathname !== path) window.history.replaceState({}, "", path);
  }, [atlasId, view]);

  useEffect(() => {
    const nodes = workspace?.nodes ?? storeNodes;
    if (selectedNodeId && nodes.some((node) => node.id === selectedNodeId)) return;
    const rootNodeId = workspace?.rootNodeIds.find((id) => nodes.some((node) => node.id === id));
    selectNode(rootNodeId ?? nodes.find((node) => node.id === "belief")?.id ?? nodes[0]?.id ?? null);
  }, [selectNode, selectedNodeId, storeNodes, workspace]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const editing = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); openPanel("search"); return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === "\\") {
        event.preventDefault(); useAtlasStore.getState().toggleLeft(); return;
      }
      if (event.key === "Escape") {
        if (useAtlasStore.getState().panel !== "none") openPanel("none");
        else useAtlasStore.getState().selectNode(null);
        return;
      }
      if (editing) return;
      if (["1", "2"].includes(event.key)) {
        setView(views[Number(event.key) - 1]); return;
      }
      if (event.key.toLowerCase() === "f" && useAtlasStore.getState().selectedNodeId) setView("focus");
      if (event.key.toLowerCase() === "e" && useAtlasStore.getState().selectedNodeId) {
        useAtlasStore.getState().setCommand("Expand this selection using only its direct evidence");
        document.querySelector<HTMLInputElement>(".command-input input")?.focus();
      }
      if (event.key === "/") {
        event.preventDefault(); document.querySelector<HTMLInputElement>(".command-input input")?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openPanel, setView]);

  if (remoteMode && isLoading) {
    return <WorkspaceStatus title="Loading atlas" message="Opening your atlas from the Human Atlas API." status="loading" />;
  }

  if (remoteMode && (isError || !workspace)) {
    return (
      <WorkspaceStatus
        title="Atlas could not be loaded"
        message={error instanceof Error ? error.message : "The configured Human Atlas API did not return this atlas."}
        status="error"
      />
    );
  }

  const nodes = workspace?.nodes ?? storeNodes;
  const summary = workspace ? {
    title: workspace.title,
    nodeCount: workspace.counts.nodes,
    sourceCount: workspace.counts.sources,
    proposedCount: workspace.counts.proposed,
    openQuestions: workspace.counts.openQuestions,
  } : {
    title: "Setting boundaries at work",
    nodeCount: nodes.length,
    sourceCount: nodes.filter((node) => node.type === "source").length,
    proposedCount: patch.length,
    openQuestions: nodes.filter((node) => node.type === "question" && node.epistemic !== "archived").length,
  };

  return <main className={`atlas-workspace ${leftCollapsed ? "library-collapsed" : ""} ${inspectorCollapsed ? "inspector-collapsed" : ""}`}>
    <AtlasTopbar atlasId={atlasId} title={workspace?.title} version={workspace?.version ?? 1} />
    <div className="workspace-body">
      <AtlasSidebar nodes={nodes} />
      <WorkspaceCenter atlasId={atlasId} workspace={workspace} />
      {!inspectorCollapsed && <AtlasInspector nodes={nodes} edges={workspace?.edges} summary={summary} />}
    </div>
    <div className="mobile-workspace-nav" aria-label="Mobile workspace navigation">{views.map((item) => <button key={item} className={view === item ? "is-active" : ""} onClick={() => setView(item)}>{item}</button>)}</div>
    <AtlasOverlays />
    <AtlasToast />
  </main>;
}

function WorkspaceStatus({
  title,
  message,
  status,
}: {
  title: string;
  message: string;
  status: "loading" | "error";
}) {
  return (
    <main className={`workspace-status-page workspace-status-page--${status}`}>
      <header>
        <Brand />
        <Link href="/atlases">Your atlases</Link>
      </header>
      <section>
        {status === "loading" ? (
          <div className="workspace-status-spinner" aria-hidden="true" />
        ) : (
          <div className="workspace-status-mark" aria-hidden="true" />
        )}
        <h1>{title}</h1>
        <p>{message}</p>
        {status === "error" && (
          <Link className="button button--ink" href="/atlases">
            Back to atlases
          </Link>
        )}
      </section>
    </main>
  );
}
