"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { apiMode, editNodeLabel, getAtlasPatchForReview, inferExpansionFromCommand, reviewAtlasPatch, startGraphWorkflow, streamJobEvents } from "./api-client";
import { demoEdges, demoNodes, nodePositions as demoNodePositions, patchOperations } from "./demo-data";
import { getQueryClient } from "./query-client";
import type { AtlasGraphEdge, AtlasNodeData, AtlasView, AtlasWorkspaceData, JobStage, PatchOperation } from "./types";

type PanelName =
  | "search"
  | "history"
  | "sources"
  | "export"
  | "review"
  | "none";

interface AtlasState {
  nodes: AtlasNodeData[];
  edges: AtlasGraphEdge[];
  nodePositions: Record<string, { x: number; y: number }>;
  version: number;
  view: AtlasView;
  selectedNodeId: string | null;
  inspectorTab:
    | "overview"
    | "evidence";
  leftCollapsed: boolean;
  inspectorCollapsed: boolean;
  panel: PanelName;
  theme: "light" | "dark" | "system";
  highContrast: boolean;
  reducedMotion: boolean;
  showHypotheses: boolean;
  showEdgeLabels: boolean;
  command: string;
  commandScope: "Current atlas" | "Selected node + evidence";
  jobStage: JobStage | null;
  patch: PatchOperation[];
  atlasId: string | null;
  patchId: string | null;
  toast: string | null;
  savedState: "Saved" | "Saving…" | "Offline" | "Conflict";
  focusDepth: number;
  setView: (view: AtlasView) => void;
  selectNode: (id: string | null) => void;
  setInspectorTab: (tab: AtlasState["inspectorTab"]) => void;
  toggleLeft: () => void;
  toggleInspector: () => void;
  openPanel: (panel: PanelName) => void;
  setTheme: (theme: AtlasState["theme"]) => void;
  toggleHighContrast: () => void;
  toggleReducedMotion: () => void;
  toggleHypotheses: () => void;
  toggleEdgeLabels: () => void;
  setCommand: (command: string) => void;
  setCommandScope: (scope: AtlasState["commandScope"]) => void;
  runCommand: () => void;
  cancelJob: () => void;
  decidePatch: (id: string, decision: PatchOperation["decision"]) => void;
  commitPatch: () => Promise<void>;
  renameNode: (nodeId: string, label: string) => Promise<void>;
  setRemoteWorkspace: (context: {
    atlasId?: string | null;
    patchId?: string | null;
    version?: number;
  }) => void;
  dismissToast: () => void;
  setSavedState: (state: AtlasState["savedState"]) => void;
  setFocusDepth: (depth: number) => void;
}

const stages: JobStage[] = [
  "policy_check",
  "compiling",
  "reasoning",
  "assembling",
  "validating",
  "ready_for_review",
];

let activeTimers: ReturnType<typeof setTimeout>[] = [];
let activeJobAbort: AbortController | null = null;

function clearActiveJob() {
  activeTimers.forEach(clearTimeout);
  activeTimers = [];
  activeJobAbort?.abort();
  activeJobAbort = null;
}

const initialEdges: AtlasGraphEdge[] = demoEdges.map(([source, target, label, status], index) => ({
  id: `edge-${index + 1}`,
  source,
  target,
  label,
  status,
}));

const nodeTypeByPatchCategory: Record<PatchOperation["category"], AtlasNodeData["type"]> = {
  Observation: "event",
  Interpretation: "belief",
  Alternative: "concept",
  Contradiction: "belief",
  Question: "question",
};

const epistemicByPatchCategory: Record<PatchOperation["category"], AtlasNodeData["epistemic"]> = {
  Observation: "confirmed",
  Interpretation: "hypothesis",
  Alternative: "hypothesis",
  Contradiction: "contested",
  Question: "hypothesis",
};

function cloneNodes(nodes: AtlasNodeData[]) {
  return nodes.map((node) => ({
    ...node,
    evidence: node.evidence.map((evidence) => ({ ...evidence })),
    alternatives: node.alternatives ? [...node.alternatives] : undefined,
    contradictions: node.contradictions ? [...node.contradictions] : undefined,
    generator: node.generator ? { ...node.generator } : undefined,
  }));
}

function patchNodeId(operationId: string) {
  return `patch-${operationId}`;
}

function patchEdgeId(source: string, target: string) {
  return `patch-edge-${source}-${target}`;
}

function evidenceLookup(nodes: AtlasNodeData[]) {
  const evidenceById = new Map<string, AtlasNodeData["evidence"][number]>();
  nodes.forEach((node) => {
    node.evidence.forEach((evidence) => {
      if (!evidenceById.has(evidence.id)) evidenceById.set(evidence.id, evidence);
    });
  });
  return evidenceById;
}

function sharedEvidenceAnchor(operation: PatchOperation, nodes: AtlasNodeData[]) {
  if (operation.evidenceIds.length === 0) return null;
  const evidenceIds = new Set(operation.evidenceIds);
  let bestNodeId: string | null = null;
  let bestScore = 0;
  nodes.forEach((node) => {
    const score = node.evidence.reduce((count, evidence) => count + (evidenceIds.has(evidence.id) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      bestNodeId = node.id;
    }
  });
  return bestNodeId;
}

function edgeExists(edges: AtlasGraphEdge[], source: string, target: string, label: string) {
  return edges.some((edge) => edge.source === source && edge.target === target && edge.label === label);
}

function placePatchNode(
  nodeId: string,
  index: number,
  anchorId: string | null,
  positions: Record<string, { x: number; y: number }>,
) {
  const anchor = anchorId ? positions[anchorId] : undefined;
  const center = anchor ?? { x: 840, y: 220 };
  const occupied = Object.entries(positions).filter(([id]) => id !== nodeId).map(([, position]) => position);
  const seed = Array.from(nodeId).reduce((total, char) => total + char.charCodeAt(0), 0);

  for (let attempt = 0; attempt < 36; attempt += 1) {
    const radius = 210 + Math.floor(attempt / 8) * 95;
    const angle = ((seed + index * 53 + attempt * 47) % 360) * (Math.PI / 180);
    const candidate = {
      x: Math.round(center.x + Math.cos(angle) * radius),
      y: Math.round(center.y + Math.sin(angle) * radius),
    };
    const overlaps = occupied.some((position) => {
      const dx = position.x - candidate.x;
      const dy = position.y - candidate.y;
      return Math.sqrt(dx * dx + dy * dy) < 190;
    });
    if (!overlaps) return candidate;
  }

  return { x: center.x + 260 + index * 34, y: center.y + 180 + index * 28 };
}

function withConnectionCounts(nodes: AtlasNodeData[], edges: AtlasGraphEdge[]) {
  const counts = new Map(nodes.map((node) => [node.id, 0]));
  edges.forEach((edge) => {
    counts.set(edge.source, (counts.get(edge.source) ?? 0) + 1);
    counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1);
  });
  return nodes.map((node) => ({ ...node, connectionCount: counts.get(node.id) ?? 0 }));
}

function mapPatchDecision(decision: PatchOperation["decision"]) {
  if (decision === "accepted") return "accept" as const;
  if (decision === "rejected") return "reject" as const;
  if (decision === "deferred") return "defer" as const;
  return null;
}

function applyNodeLabel(
  nodes: AtlasNodeData[],
  nodeId: string,
  label: string,
): AtlasNodeData[] {
  return nodes.map((node) => (node.id === nodeId ? { ...node, label } : node));
}

function patchWorkspaceLabel(
  workspace: AtlasWorkspaceData | undefined,
  nodeId: string,
  label: string,
): AtlasWorkspaceData | undefined {
  if (!workspace) return workspace;
  return {
    ...workspace,
    nodes: applyNodeLabel(workspace.nodes, nodeId, label),
  };
}

async function renameNodeRemote(
  state: AtlasState,
  set: (partial: Partial<AtlasState> | ((state: AtlasState) => Partial<AtlasState>)) => void,
  nodeId: string,
  label: string,
) {
  const atlasId = state.atlasId;
  if (!atlasId) {
    set({ toast: "Open an atlas before renaming nodes." });
    return;
  }

  const previousNodes = state.nodes;
  const previousVersion = state.version;
  set({
    nodes: applyNodeLabel(state.nodes, nodeId, label),
    savedState: "Saving…",
    toast: null,
  });

  const queryClient = getQueryClient();
  const queryKey = ["atlas-workspace", apiMode(), atlasId] as const;
  const previousWorkspace = queryClient.getQueryData<AtlasWorkspaceData>(queryKey);
  queryClient.setQueryData(queryKey, (current: AtlasWorkspaceData | undefined) =>
    patchWorkspaceLabel(current, nodeId, label),
  );

  try {
    const result = await editNodeLabel(atlasId, nodeId, label, state.version);
    set({
      version: result.committedGraphVersion,
      savedState: "Saved",
    });
    queryClient.setQueryData(queryKey, (current: AtlasWorkspaceData | undefined) =>
      current
        ? { ...patchWorkspaceLabel(current, nodeId, label)!, version: result.committedGraphVersion }
        : current,
    );
  } catch (error) {
    set({
      nodes: previousNodes,
      version: previousVersion,
      savedState: "Conflict",
      toast: error instanceof Error ? error.message : "Could not rename this node.",
    });
    queryClient.setQueryData(queryKey, previousWorkspace);
  }
}

function renameNodeLocally(
  state: AtlasState,
  set: (partial: Partial<AtlasState> | ((state: AtlasState) => Partial<AtlasState>)) => void,
  nodeId: string,
  label: string,
) {
  set({
    nodes: applyNodeLabel(state.nodes, nodeId, label),
    version: state.version + 1,
    savedState: "Saved",
    toast: null,
  });
}

function commitPatchLocally(
  state: AtlasState,
  set: (partial: Partial<AtlasState> | ((state: AtlasState) => Partial<AtlasState>)) => void,
) {
  const accepted = state.patch.filter((item) => item.decision === "accepted");
  if (accepted.length === 0) {
    set({
      panel: "none",
      savedState: "Saving…",
      toast: "No changes were committed.",
    });
    setTimeout(() => set({ savedState: "Saved" }), 650);
    return;
  }

  const existingNodeIds = new Set(state.nodes.map((node) => node.id));
  const evidenceById = evidenceLookup(state.nodes);
  const acceptedNodeIds = new Map(accepted.map((operation) => [operation.id, patchNodeId(operation.id)]));
  let nextNodes = [...state.nodes];
  const nextEdges = [...state.edges];
  const nextPositions = { ...state.nodePositions };
  let committedCount = 0;

  accepted.forEach((operation, index) => {
    const nodeId = patchNodeId(operation.id);
    if (existingNodeIds.has(nodeId)) return;

    const dependencyNodeIds = operation.dependsOn
      ?.map((dependencyId) => acceptedNodeIds.get(dependencyId) ?? (existingNodeIds.has(patchNodeId(dependencyId)) ? patchNodeId(dependencyId) : null))
      .filter((dependencyId): dependencyId is string => Boolean(dependencyId)) ?? [];
    const evidenceAnchorId = sharedEvidenceAnchor(operation, nextNodes);
    const fallbackAnchorId = evidenceAnchorId ?? state.selectedNodeId ?? "belief";
    const anchorIds = dependencyNodeIds.length > 0 ? dependencyNodeIds : [fallbackAnchorId].filter((id) => nextNodes.some((node) => node.id === id));
    const positionAnchorId = anchorIds[0] ?? fallbackAnchorId;

    nextPositions[nodeId] = placePatchNode(nodeId, index, positionAnchorId, nextPositions);
    nextNodes.push({
      id: nodeId,
      type: nodeTypeByPatchCategory[operation.category],
      label: operation.title,
      description: operation.detail,
      context: `Committed patch · ${operation.category}`,
      epistemic: epistemicByPatchCategory[operation.category],
      confidence: operation.confidence,
      evidence: operation.evidenceIds.map((id) => evidenceById.get(id)).filter((evidence): evidence is AtlasNodeData["evidence"][number] => Boolean(evidence)).map((evidence) => ({ ...evidence })),
      connectionCount: 0,
      rationale: "Accepted from a bounded patch review.",
      generator: {
        type: "model",
        provider: "Demo patch compiler",
        modelAlias: "bounded-reasoner.mock",
        promptVersion: "reasoner.v2.demo",
      },
    });
    existingNodeIds.add(nodeId);
    committedCount += 1;

    anchorIds.forEach((anchorId) => {
      const label = dependencyNodeIds.includes(anchorId) ? "supports" : operation.category === "Question" ? "opens" : "supports";
      if (edgeExists(nextEdges, anchorId, nodeId, label)) return;
      nextEdges.push({
        id: patchEdgeId(anchorId, nodeId),
        source: anchorId,
        target: nodeId,
        label,
        status: operation.category === "Question" || operation.category === "Interpretation" || operation.category === "Alternative" ? "proposed" : operation.category === "Contradiction" ? "contested" : "accepted",
      });
    });
  });

  const nextVersion = state.version + 1;
  nextNodes = withConnectionCounts(nextNodes, nextEdges);
  set({
    nodes: nextNodes,
    edges: nextEdges,
    nodePositions: nextPositions,
    version: nextVersion,
    patch: state.patch.filter((item) => item.decision !== "accepted"),
    panel: "none",
    view: "overview",
    selectedNodeId: committedCount > 0 ? patchNodeId(accepted[0].id) : state.selectedNodeId,
    savedState: "Saving…",
    toast:
      committedCount > 0
        ? `${committedCount} accepted change${committedCount === 1 ? "" : "s"} committed as version ${nextVersion}.`
        : "Selected changes were already committed.",
  });
  setTimeout(() => set({ savedState: "Saved" }), 650);
}

async function commitPatchRemote(
  state: AtlasState,
  set: (partial: Partial<AtlasState> | ((state: AtlasState) => Partial<AtlasState>)) => void,
) {
  const accepted = state.patch.filter((item) => item.decision === "accepted");
  if (accepted.length === 0) {
    set({
      panel: "none",
      savedState: "Saving…",
      toast: "No changes were committed.",
    });
    setTimeout(() => set({ savedState: "Saved" }), 650);
    return;
  }

  const atlasId = state.atlasId;
  const patchId = state.patchId;
  if (!atlasId || !patchId) {
    set({
      savedState: "Saved",
      toast: "No patch is linked for review. Run an expansion to generate proposed changes.",
    });
    return;
  }

  const decisions = state.patch.flatMap((operation) => {
    const decision = mapPatchDecision(operation.decision);
    if (!decision) return [];
    return [{ operationId: operation.id, decision }];
  });
  if (!decisions.some((decision) => decision.decision === "accept")) {
    set({
      savedState: "Saved",
      toast: "No accepted changes to commit.",
    });
    return;
  }

  set({ savedState: "Saving…" });

  try {
    const result = await reviewAtlasPatch(atlasId, patchId, {
      reviewId: crypto.randomUUID(),
      baseGraphVersion: state.version,
      decisions,
      idempotencyKey: crypto.randomUUID(),
    });

    await getQueryClient().invalidateQueries({
      queryKey: ["atlas-workspace", apiMode(), atlasId],
    });

    const committedCount = result.appliedOperationIds.length;
    set({
      version: result.committedGraphVersion,
      patch: state.patch.filter((item) => item.decision !== "accepted"),
      panel: "none",
      view: "overview",
      savedState: "Saved",
      toast:
        committedCount > 0
          ? `Added to your map · version ${result.committedGraphVersion}.`
          : "Selected changes were already committed.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Patch review failed.";
    const conflict = /409|VERSION_CONFLICT|conflict/i.test(message);
    set({
      savedState: conflict ? "Conflict" : "Saved",
      toast: message,
    });
  }
}

async function runCommandRemote(
  state: AtlasState,
  set: (partial: Partial<AtlasState> | ((state: AtlasState) => Partial<AtlasState>)) => void,
  setRemoteWorkspace: AtlasState["setRemoteWorkspace"],
) {
  const command = state.command.trim();
  if (!command || state.jobStage) return;

  const atlasId = state.atlasId;
  if (!atlasId) {
    set({ toast: "Open an atlas before running graph commands." });
    return;
  }

  const targetNodeId = state.selectedNodeId;
  if (!targetNodeId) {
    set({ toast: "Select a graph object before running this command." });
    return;
  }

  clearActiveJob();
  const abort = new AbortController();
  activeJobAbort = abort;
  const { expansionType, question } = inferExpansionFromCommand(command);

  set({ jobStage: "queued", toast: null });

  let completed = false;
  let startedPatchId: string | null = null;
  let startedBaseVersion: number | null = null;
  let startedReady = false;

  const completeIfReady = async (patchId: string, baseVersion: number) => {
    if (completed || abort.signal.aborted) return;
    completed = true;
    const patch = await getAtlasPatchForReview(atlasId, patchId);
    if (abort.signal.aborted) return;
    setRemoteWorkspace({ patchId, version: baseVersion });
    set({
      jobStage: null,
      command: "",
      panel: "review",
      patch: patch.operations,
      toast: expansionType === "question" ? null : "Suggestions are ready. Accept the ones that fit to add them to the map.",
    });
    activeJobAbort = null;
  };

  try {
    const started = await startGraphWorkflow(atlasId, {
      baseGraphVersion: state.version,
      expansionType,
      targetNodeIds: [targetNodeId],
      question,
      idempotencyKey: crypto.randomUUID(),
      signal: abort.signal,
    });

    startedPatchId = started.patchId;
    startedBaseVersion = started.baseGraphVersion;
    startedReady = started.jobState === "ready_for_review";

    setRemoteWorkspace({
      atlasId,
      patchId: started.patchId,
      version: started.baseGraphVersion,
    });

    // Jobs are often already complete when start returns; open review even if event polling fails.
    if (startedReady) {
      await completeIfReady(started.patchId, started.baseGraphVersion);
      return;
    }

    await streamJobEvents(
      started.jobId,
      (event) => {
        if (abort.signal.aborted) return;
        set({ jobStage: event.stage });
        if (event.stage === "ready_for_review") {
          void completeIfReady(started.patchId, started.baseGraphVersion);
        }
      },
      abort.signal,
    );

    if (!completed && !abort.signal.aborted) {
      await completeIfReady(started.patchId, started.baseGraphVersion);
    }
  } catch (error) {
    if (abort.signal.aborted) return;
    if (!completed && startedReady && startedPatchId !== null && startedBaseVersion !== null) {
      try {
        await completeIfReady(startedPatchId, startedBaseVersion);
        return;
      } catch {
        // Fall through to the original error toast.
      }
    }
    set({
      jobStage: null,
      toast: error instanceof Error ? error.message : "Expansion failed.",
    });
    activeJobAbort = null;
  }
}

function runCommandLocally(
  set: (partial: Partial<AtlasState> | ((state: AtlasState) => Partial<AtlasState>)) => void,
  get: () => AtlasState,
) {
  const command = get().command.trim();
  if (!command || get().jobStage) return;
  clearActiveJob();
  set({ jobStage: "queued", toast: null });
  stages.forEach((stage, index) => {
    activeTimers.push(
      setTimeout(
        () => {
          if (stage === "ready_for_review") {
            set({
              jobStage: null,
              command: "",
              panel: "review",
              toast: "A bounded patch is ready for your review.",
            });
          } else {
            set({ jobStage: stage });
          }
        },
        500 + index * 520,
      ),
    );
  });
}

export const useAtlasStore = create<AtlasState>()(
  persist(
    (set, get) => ({
      nodes: cloneNodes(demoNodes),
      edges: initialEdges.map((edge) => ({ ...edge })),
      nodePositions: { ...demoNodePositions },
      version: 1,
      view: "overview",
      selectedNodeId: "belief",
      inspectorTab: "overview",
      leftCollapsed: false,
      inspectorCollapsed: false,
      panel: "none",
      theme: "dark",
      highContrast: false,
      reducedMotion: false,
      showHypotheses: true,
      showEdgeLabels: true,
      command: "",
      commandScope: "Selected node + evidence",
      jobStage: null,
      patch: patchOperations.map((item) => ({ ...item })),
      atlasId: null,
      patchId: null,
      toast: null,
      savedState: "Saved",
      focusDepth: 1,
      setView: (view) => set({ view }),
      selectNode: (selectedNodeId) =>
        set({
          selectedNodeId,
          inspectorCollapsed: selectedNodeId ? false : get().inspectorCollapsed,
          inspectorTab: "overview",
        }),
      setInspectorTab: (inspectorTab) => set({ inspectorTab }),
      toggleLeft: () => set((state) => ({ leftCollapsed: !state.leftCollapsed })),
      toggleInspector: () =>
        set((state) => ({ inspectorCollapsed: !state.inspectorCollapsed })),
      openPanel: (panel) => set({ panel }),
      setTheme: (theme) => set({ theme }),
      toggleHighContrast: () =>
        set((state) => ({ highContrast: !state.highContrast })),
      toggleReducedMotion: () =>
        set((state) => ({ reducedMotion: !state.reducedMotion })),
      toggleHypotheses: () =>
        set((state) => ({ showHypotheses: !state.showHypotheses })),
      toggleEdgeLabels: () =>
        set((state) => ({ showEdgeLabels: !state.showEdgeLabels })),
      setCommand: (command) => set({ command }),
      setCommandScope: (commandScope) => set({ commandScope }),
      runCommand: () => {
        if (apiMode() === "configured") {
          void runCommandRemote(get(), set, get().setRemoteWorkspace);
          return;
        }
        runCommandLocally(set, get);
      },
      cancelJob: () => {
        clearActiveJob();
        set({ jobStage: null, toast: "Expansion cancelled. The atlas was not changed." });
      },
      decidePatch: (id, decision) =>
        set((state) => {
          const patch = state.patch.map((item) =>
            item.id === id ? { ...item, decision } : item,
          );
          if (decision === "rejected") {
            for (let index = 0; index < patch.length; index += 1) {
              if (patch[index].dependsOn?.includes(id)) {
                patch[index] = { ...patch[index], decision: "deferred" };
              }
            }
          } else if (decision === "accepted") {
            const operation = patch.find((item) => item.id === id);
            if (operation?.dependsOn) {
              for (let index = 0; index < patch.length; index += 1) {
                if (operation.dependsOn.includes(patch[index].id) && patch[index].decision === "pending") {
                  patch[index] = { ...patch[index], decision: "accepted" };
                }
              }
            }
            for (let index = 0; index < patch.length; index += 1) {
              if (patch[index].dependsOn?.includes(id) && patch[index].decision === "pending") {
                patch[index] = { ...patch[index], decision: "accepted" };
              }
            }
          }
          return { patch, savedState: "Saving…" };
        }),
      commitPatch: async () => {
        const state = get();
        if (apiMode() === "configured") {
          await commitPatchRemote(state, set);
          return;
        }
        commitPatchLocally(state, set);
      },
      renameNode: async (nodeId, label) => {
        const trimmed = label.trim();
        if (!trimmed) {
          set({ toast: "Title cannot be empty." });
          return;
        }
        if (trimmed.length > 80) {
          set({ toast: "Title must be 80 characters or fewer." });
          return;
        }
        const state = get();
        if (apiMode() === "configured") {
          await renameNodeRemote(state, set, nodeId, trimmed);
          return;
        }
        renameNodeLocally(state, set, nodeId, trimmed);
      },
      setRemoteWorkspace: (context) =>
        set((state) => ({
          atlasId: context.atlasId !== undefined ? context.atlasId : state.atlasId,
          patchId: context.patchId !== undefined ? context.patchId : state.patchId,
          version: context.version !== undefined ? context.version : state.version,
        })),
      dismissToast: () => set({ toast: null }),
      setSavedState: (savedState) => set({ savedState }),
      setFocusDepth: (focusDepth) => set({ focusDepth }),
    }),
    {
      name: "human-atlas-ui-preferences",
      // v2: the redesigned interface is dark by default; earlier saved "light" defaults move to dark.
      version: 2,
      migrate: (persisted, version) => {
        type Preferences = Pick<AtlasState, "theme" | "highContrast" | "reducedMotion" | "leftCollapsed" | "inspectorCollapsed" | "showHypotheses" | "showEdgeLabels">;
        const state = (persisted ?? {}) as Preferences;
        return version < 2 ? { ...state, theme: "dark" as const } : state;
      },
      partialize: (state) => ({
        theme: state.theme,
        highContrast: state.highContrast,
        reducedMotion: state.reducedMotion,
        leftCollapsed: state.leftCollapsed,
        inspectorCollapsed: state.inspectorCollapsed,
        showHypotheses: state.showHypotheses,
        showEdgeLabels: state.showEdgeLabels,
      }),
    },
  ),
);
