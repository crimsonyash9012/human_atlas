"use client";

import {
  Archive,
  BookOpen,
  Check,
  CircleHelp,
  Edit3,
  Eye,
  GitBranch,
  PanelRightClose,
  RotateCcw,
  X,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useAtlasStore } from "../lib/atlas-store";
import type { AtlasGraphEdge, AtlasNodeData } from "../lib/types";
import { stateLabels, typeLabels } from "./atlas-node";

const tabs = ["overview", "evidence"] as const;
const TITLE_MAX_LENGTH = 80;

interface AtlasInspectorSummary {
  title: string;
  nodeCount: number;
  sourceCount: number;
  proposedCount: number;
  openQuestions: number;
}

export function AtlasInspector({
  nodes,
  edges: edgesProp,
  summary,
}: {
  nodes?: AtlasNodeData[];
  edges?: AtlasGraphEdge[];
  summary?: AtlasInspectorSummary;
}) {
  const storeNodes = useAtlasStore((state) => state.nodes);
  const storeEdges = useAtlasStore((state) => state.edges);
  const patch = useAtlasStore((state) => state.patch);
  const graphNodes = nodes ?? storeNodes;
  const edges = edgesProp ?? storeEdges;
  const selectedNodeId = useAtlasStore((state) => state.selectedNodeId);
  const inspectorTab = useAtlasStore((state) => state.inspectorTab);
  const setInspectorTab = useAtlasStore((state) => state.setInspectorTab);
  const openPanel = useAtlasStore((state) => state.openPanel);
  const toggleInspector = useAtlasStore((state) => state.toggleInspector);
  const showHypotheses = useAtlasStore((state) => state.showHypotheses);
  const toggleHypotheses = useAtlasStore((state) => state.toggleHypotheses);
  const showEdgeLabels = useAtlasStore((state) => state.showEdgeLabels);
  const toggleEdgeLabels = useAtlasStore((state) => state.toggleEdgeLabels);
  const renameNode = useAtlasStore((state) => state.renameNode);
  const node = graphNodes.find((item) => item.id === selectedNodeId);
  const activeTab = tabs.includes(inspectorTab as (typeof tabs)[number]) ? inspectorTab : "overview";
  const meaning = node ? resolveWhatItMeans(node, graphNodes, edges) : "";
  const context = node ? resolveContext(node, graphNodes, edges) : undefined;
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [savingTitle, setSavingTitle] = useState(false);
  const titleInputId = useId();

  useEffect(() => {
    setEditingTitle(false);
    setTitleDraft(node?.label ?? "");
    setSavingTitle(false);
  }, [node?.id, node?.label]);

  if (!node) {
    const atlasSummary = summary ?? {
      title: "Setting boundaries at work",
      nodeCount: graphNodes.length,
      sourceCount: graphNodes.filter((item) => item.type === "source").length,
      proposedCount: patch.length,
      openQuestions: graphNodes.filter((item) => item.type === "question" && item.epistemic !== "archived").length,
    };
    return <aside className="atlas-inspector" aria-label="Atlas summary">
      <div className="inspector-top"><span>Atlas summary</span><button aria-label="Collapse inspector" onClick={toggleInspector}><PanelRightClose size={16} /></button></div>
      <div className="empty-inspector"><span className="empty-inspector__mark"><GitBranch size={21} /></span><h2>{atlasSummary.title}</h2><p>{atlasSummary.nodeCount} semantic objects across {atlasSummary.sourceCount} source revision{atlasSummary.sourceCount === 1 ? "" : "s"}. Select anything on the map to inspect its evidence.</p><dl><div><dt>Accepted</dt><dd>{Math.max(0, atlasSummary.nodeCount - atlasSummary.proposedCount)}</dd></div><div><dt>To review</dt><dd>{atlasSummary.proposedCount}</dd></div><div><dt>Open questions</dt><dd>{atlasSummary.openQuestions}</dd></div></dl><button onClick={() => openPanel("review")} disabled={atlasSummary.proposedCount === 0}>Review {atlasSummary.proposedCount} proposed change{atlasSummary.proposedCount === 1 ? "" : "s"}</button><section><span>Display</span><label><input type="checkbox" checked={showHypotheses} onChange={toggleHypotheses} /> Show possibilities</label><label><input type="checkbox" checked={showEdgeLabels} onChange={toggleEdgeLabels} /> Show relationship labels</label></section></div>
    </aside>;
  }

  const beginEditTitle = () => {
    setTitleDraft(node.label);
    setEditingTitle(true);
  };

  const cancelEditTitle = () => {
    setTitleDraft(node.label);
    setEditingTitle(false);
  };

  const saveTitle = async () => {
    const next = titleDraft.trim();
    if (!next || next === node.label || next.length > TITLE_MAX_LENGTH) {
      if (!next) return;
      if (next.length > TITLE_MAX_LENGTH) return;
      setEditingTitle(false);
      return;
    }
    setSavingTitle(true);
    try {
      await renameNode(node.id, next);
      setEditingTitle(false);
    } finally {
      setSavingTitle(false);
    }
  };

  return <aside className="atlas-inspector" aria-label={`Inspector for ${node.label}`}>
    <div className="inspector-top"><span>{typeLabels[node.type]}</span></div>
    <div className="inspector-header">
      <span className={`inspector-type inspector-type--${node.type}`}>{typeLabels[node.type]}</span>
      {editingTitle ? (
        <form
          className="inspector-title-editor"
          onSubmit={(event) => {
            event.preventDefault();
            void saveTitle();
          }}
        >
          <label className="sr-only" htmlFor={titleInputId}>Node title</label>
          <textarea
            id={titleInputId}
            value={titleDraft}
            maxLength={TITLE_MAX_LENGTH}
            rows={3}
            autoFocus
            disabled={savingTitle}
            onChange={(event) => setTitleDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                cancelEditTitle();
              }
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void saveTitle();
              }
            }}
          />
          <div className="inspector-title-editor__meta">
            <small>{titleDraft.trim().length}/{TITLE_MAX_LENGTH}</small>
            <div>
              <button type="button" onClick={cancelEditTitle} disabled={savingTitle}>Cancel</button>
              <button type="submit" disabled={savingTitle || !titleDraft.trim() || titleDraft.trim() === node.label}>
                {savingTitle ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="inspector-title-row">
          <h2>{node.label}</h2>
          <button type="button" title="Edit title" aria-label="Edit title" onClick={beginEditTitle}>
            <Edit3 size={14} />
          </button>
        </div>
      )}
      <div className="inspector-state-row"><span className={`state-pill state-pill--${node.epistemic}`}>{node.epistemic === "confirmed" && <Check size={11} />}{node.epistemic === "contested" && <CircleHelp size={11} />}{stateLabels[node.epistemic]}</span>{node.confidence && <span>{node.confidence === "strong" ? "Strong support" : node.confidence === "mixed" ? "Mixed evidence" : "Limited evidence"}</span>}</div>
    </div>
    <div className="inspector-tabs" role="tablist" aria-label="Inspector sections">{tabs.map((tab) => <button key={tab} className={activeTab === tab ? "is-active" : ""} onClick={() => setInspectorTab(tab)} role="tab" aria-selected={activeTab === tab}>{tab}</button>)}</div>
    <div className="inspector-content">
      {activeTab === "overview" && <>
        <section><span className="inspector-section-label">What it means here</span><p className="inspector-description">{meaning}</p>{context && <div className="context-row"><span>Context</span><strong>{context}</strong></div>}</section>
        <section><span className="inspector-section-label">At a glance</span><div className="inspector-stats"><button onClick={() => setInspectorTab("evidence")}><strong>{node.evidence.length}</strong><span>Evidence</span><Eye size={13} /></button></div></section>
      </>}
      {activeTab === "evidence" && <section className="evidence-list"><div className="evidence-list__heading"><span className="inspector-section-label">Source evidence</span><small>{node.evidence.length} linked passage{node.evidence.length === 1 ? "" : "s"}</small></div>{node.evidence.length === 0 ? <div className="empty-tab"><CircleHelp size={20} /><h3>No evidence is expected</h3><p>This is an open question, not a supported claim.</p></div> : node.evidence.map((item) => <button key={item.id} className={`evidence-card evidence-card--${item.role}`} onClick={() => openPanel("sources")}><div><span>{item.role}</span><small>{item.directness}</small></div><blockquote>“{item.excerpt}”</blockquote><footer><BookOpen size={12} /><span>{item.sourceTitle}</span><small>{item.revision} · {item.date}</small></footer></button>)}</section>}
    </div>
    <div className="inspector-actions">
      {["hypothesis", "contested"].includes(node.epistemic) ? <><button className="inspector-primary"><Check size={14} /> Confirm</button><button title="Edit title" aria-label="Edit title" onClick={beginEditTitle}><Edit3 size={14} /></button><button title="Challenge"><RotateCcw size={14} /></button><button title="Reject"><X size={14} /></button></> : <><button className="inspector-primary" onClick={() => openPanel("sources")}><BookOpen size={14} /> View evidence</button><button title="Edit title" aria-label="Edit title" onClick={beginEditTitle}><Edit3 size={14} /></button><button title="Archive"><Archive size={14} /></button></>}
    </div>
  </aside>;
}

function connectedNodes(nodeId: string, nodes: AtlasNodeData[], edges: { source: string; target: string }[]) {
  const ids = new Set(
    edges
      .filter((edge) => edge.source === nodeId || edge.target === nodeId)
      .map((edge) => (edge.source === nodeId ? edge.target : edge.source)),
  );
  return nodes.filter((candidate) => ids.has(candidate.id));
}

function longestText(...values: Array<string | undefined>) {
  return values
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value))
    .sort((a, b) => b.length - a.length)[0];
}

function isTruncated(text: string) {
  return /(?:…|\.\.\.)\s*$/u.test(text);
}

function resolveWhatItMeans(
  node: AtlasNodeData,
  nodes: AtlasNodeData[],
  edges: { source: string; target: string }[],
) {
  const text = node.description?.trim() ?? "";
  const detailPrefix = "A more specific, reviewable detail about ";
  if (!text) return text;

  if (text.startsWith(detailPrefix) && isTruncated(text)) {
    const stub = text.slice(detailPrefix.length).replace(/(?:…|\.\.\.)\s*$/u, "");
    const parent =
      longestText(...connectedNodes(node.id, nodes, edges).map((item) => item.description)) ??
      longestText(
        ...nodes
          .filter((item) => item.id !== node.id)
          .filter((item) => item.description.startsWith(stub) || item.label.startsWith(stub))
          .map((item) => item.description),
      );
    if (parent && parent.length > stub.length) {
      return `${detailPrefix}${parent}`;
    }
  }

  if (isTruncated(text)) {
    const parent = longestText(...connectedNodes(node.id, nodes, edges).map((item) => item.description));
    if (parent && parent.length > text.length) return parent;
  }

  return text;
}

function resolveContext(
  node: AtlasNodeData,
  nodes: AtlasNodeData[],
  edges: { source: string; target: string }[],
) {
  const text = node.context?.trim();
  if (!text) return undefined;
  const expansionPrefix = "Expansion of ";
  if (text.startsWith(expansionPrefix) && isTruncated(text)) {
    const parent = longestText(...connectedNodes(node.id, nodes, edges).map((item) => item.description));
    if (parent) return `${expansionPrefix}${parent}`;
  }
  return text;
}
