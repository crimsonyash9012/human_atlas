"use client";

import "@xyflow/react/dist/style.css";
import {
  Background,
  BackgroundVariant,
  ControlButton,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  type Edge,
  type NodeMouseHandler,
  type OnNodeDrag,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import { LayoutGrid } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAtlasStore } from "../lib/atlas-store";
import { layoutGraph, type Point } from "../lib/graph-layout";
import {
  clearNodePositions,
  layoutMemoryKey,
  loadNodePositions,
  saveNodePositions,
} from "../lib/session-node-positions";
import type { AtlasEdgeData, AtlasGraphEdge, AtlasNodeData } from "../lib/types";
import { AtlasNode, type AtlasFlowNode } from "./atlas-node";
import { FloatingEdge } from "./floating-edge";

function flowNodesFrom(nodes: AtlasNodeData[], positions: Record<string, Point>): AtlasFlowNode[] {
  return nodes.map((node) => ({
    id: node.id,
    type: "atlas",
    position: positions[node.id] ?? { x: 0, y: 0 },
    data: node,
  }));
}

function flowEdgesFrom(edges: AtlasGraphEdge[]): Edge<AtlasEdgeData>[] {
  return edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: edge.label,
    type: "floating",
    data: { label: edge.label, status: edge.status },
    markerEnd: { type: MarkerType.ArrowClosed, width: 13, height: 13 },
    className: `atlas-edge atlas-edge--${edge.status}`,
    style: {
      stroke: edge.status === "contested" ? "var(--coral)" : edge.status === "proposed" ? "var(--violet)" : "var(--line-strong)",
      strokeDasharray: edge.status === "proposed" ? "6 5" : undefined,
      strokeWidth: edge.status === "contested" ? 1.7 : 1.35,
    },
    labelStyle: { fontSize: 9, fill: "var(--ink-soft)", fontWeight: 560 },
    labelBgStyle: { fill: "var(--paper)", fillOpacity: 0.94 },
    labelBgPadding: [5, 3],
    labelBgBorderRadius: 4,
  }));
}

const nodeTypes = { atlas: AtlasNode };
const edgeTypes = { floating: FloatingEdge };

/** Re-runs the relationship layout for every node, forgetting manual placement. */
function TidyLayoutButton({ onTidy }: { onTidy: () => void }) {
  const { fitView } = useReactFlow();
  return (
    <ControlButton
      onClick={() => {
        onTidy();
        window.setTimeout(() => void fitView({ padding: 0.1, duration: 300 }), 60);
      }}
      title="Re-arrange by relationship (forgets manual positions)"
      aria-label="Re-arrange by relationship"
    >
      <LayoutGrid size={14} />
    </ControlButton>
  );
}

export function AtlasCanvas({
  atlasId,
  focus = false,
  nodes: nodeData,
  edges: edgeData,
  nodePositions: positionData,
}: {
  atlasId: string;
  focus?: boolean;
  nodes?: AtlasNodeData[];
  edges?: AtlasGraphEdge[];
  nodePositions?: Record<string, { x: number; y: number }>;
}) {
  const storeNodes = useAtlasStore((state) => state.nodes);
  const storeEdges = useAtlasStore((state) => state.edges);
  const storePositions = useAtlasStore((state) => state.nodePositions);
  const graphNodes = nodeData ?? storeNodes;
  const graphEdges = edgeData ?? storeEdges;
  // Spatial memory is keyed by atlas and source story, so it survives reloads and later visits.
  const sourceSignature = graphNodes.filter((node) => node.type === "source").map((node) => node.context ?? node.id).sort().join("|");
  const memoryKey = layoutMemoryKey(atlasId, sourceSignature);
  const [memoryRevision, setMemoryRevision] = useState(0);
  const positions = useMemo(() => {
    void memoryRevision;
    const remembered = loadNodePositions(memoryKey);
    const seed: Record<string, Point> = { ...(positionData ?? storePositions), ...remembered };
    const fixed: Record<string, Point> = {};
    for (const node of graphNodes) if (seed[node.id]) fixed[node.id] = seed[node.id]!;
    return layoutGraph({ nodeIds: graphNodes.map((node) => node.id), edges: graphEdges, fixed });
  }, [graphEdges, graphNodes, memoryKey, memoryRevision, positionData, storePositions]);

  // Remember every placement, including newly placed nodes, so the map never reshuffles.
  useEffect(() => {
    saveNodePositions(memoryKey, { ...loadNodePositions(memoryKey), ...positions });
  }, [memoryKey, positions]);

  const initialNodes = useMemo(() => flowNodesFrom(graphNodes, positions), [graphNodes, positions]);
  const initialEdges = useMemo(() => flowEdgesFrom(graphEdges), [graphEdges]);
  const [nodes, setNodes, onNodesChange] = useNodesState<AtlasFlowNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<AtlasEdgeData>>(initialEdges);
  const selectedNodeId = useAtlasStore((state) => state.selectedNodeId);
  const selectNode = useAtlasStore((state) => state.selectNode);
  const showHypotheses = useAtlasStore((state) => state.showHypotheses);
  const showEdgeLabels = useAtlasStore((state) => state.showEdgeLabels);
  const focusDepth = useAtlasStore((state) => state.focusDepth);

  useEffect(() => {
    setNodes(initialNodes);
  }, [initialNodes, setNodes]);

  useEffect(() => {
    setEdges(initialEdges);
  }, [initialEdges, setEdges]);

  const visibleIds = useMemo(() => {
    if (!focus || !selectedNodeId) return new Set(nodes.map((node) => node.id));
    const ids = new Set([selectedNodeId]);
    const frontier = new Set([selectedNodeId]);
    for (let depth = 0; depth < focusDepth; depth += 1) {
      const next = new Set<string>();
      edges.forEach((edge) => {
        if (frontier.has(edge.source)) { ids.add(edge.target); next.add(edge.target); }
        if (frontier.has(edge.target)) { ids.add(edge.source); next.add(edge.source); }
      });
      frontier.clear();
      next.forEach((id) => frontier.add(id));
    }
    return ids;
  }, [edges, focus, focusDepth, nodes, selectedNodeId]);

  const renderedNodes = nodes
    .filter((node) => visibleIds.has(node.id))
    .filter((node) => showHypotheses || !["hypothesis", "contested"].includes(node.data.epistemic))
    .map((node) => ({ ...node, selected: node.id === selectedNodeId }));
  const renderedNodeIds = new Set(renderedNodes.map((node) => node.id));
  const renderedEdges = edges
    .filter((edge) => renderedNodeIds.has(edge.source) && renderedNodeIds.has(edge.target))
    .map((edge) => ({ ...edge, label: showEdgeLabels ? edge.data?.label : undefined }));

  const handleNodeClick: NodeMouseHandler<AtlasFlowNode> = (_, node) => selectNode(node.id);

  const handleNodeDragStop: OnNodeDrag<AtlasFlowNode> = useCallback((_, draggedNode, draggedNodes) => {
    const remembered = loadNodePositions(memoryKey);
    for (const node of draggedNodes.length ? draggedNodes : [draggedNode]) {
      remembered[node.id] = { x: Math.round(node.position.x), y: Math.round(node.position.y) };
    }
    saveNodePositions(memoryKey, remembered);
    setMemoryRevision((value) => value + 1);
  }, [memoryKey]);

  const tidyLayout = useCallback(() => {
    clearNodePositions(memoryKey);
    setMemoryRevision((value) => value + 1);
  }, [memoryKey]);

  return (
    <div className="graph-canvas" aria-label={focus ? "Focused atlas neighborhood" : "Atlas overview graph"}>
      <ReactFlow<AtlasFlowNode, Edge<AtlasEdgeData>>
        nodes={renderedNodes}
        edges={renderedEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={handleNodeClick}
        onNodeDragStop={handleNodeDragStop}
        onPaneClick={() => selectNode(null)}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: 0.1, minZoom: 0.42, maxZoom: 1.05 }}
        minZoom={0.28}
        maxZoom={1.65}
        nodesDraggable
        nodesConnectable={false}
        multiSelectionKeyCode="Shift"
        selectionKeyCode="Shift"
        deleteKeyCode={null}
        panOnScroll
        zoomOnDoubleClick={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="var(--line-strong)" gap={21} size={0.75} variant={BackgroundVariant.Dots} />
        <MiniMap
          className="atlas-minimap"
          pannable
          zoomable
          nodeColor={(node) => {
            const data = node.data as AtlasNodeData;
            if (data.type === "emotion") return "var(--coral)";
            if (data.type === "belief") return "var(--violet)";
            if (data.type === "goal") return "var(--moss)";
            return "var(--blue)";
          }}
          maskColor="color-mix(in srgb, var(--paper) 75%, transparent)"
        />
        <Controls className="atlas-controls" showInteractive={false}>
          <TidyLayoutButton onTidy={tidyLayout} />
        </Controls>
      </ReactFlow>
      {focus && <div className="focus-depth-control"><span>Neighborhood</span>{[1, 2].map((depth) => <button key={depth} className={focusDepth === depth ? "is-active" : ""} onClick={() => useAtlasStore.getState().setFocusDepth(depth)}>{depth} hop{depth > 1 ? "s" : ""}</button>)}</div>}
      <div className="canvas-legend" aria-label="Graph state legend"><span className="legend-stated">You wrote</span><span className="legend-extracted">AI extracted</span><span className="legend-hypothesis">Possibility</span><span className="legend-confirmed">You confirmed</span><span className="legend-contested">Evidence mixed</span></div>
    </div>
  );
}
