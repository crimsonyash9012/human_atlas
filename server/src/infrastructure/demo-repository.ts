import { createHash, randomUUID } from "node:crypto";
import type { AtlasRepository } from "../application/ports.js";
import { DomainError, idempotencyMismatch, invalidRequest, notFound, versionConflict } from "../domain/errors.js";
import {
  COMMAND_TYPES,
  EDGE_TYPES,
  NODE_TYPES,
  type AtlasEdge,
  type AtlasGraph,
  type AtlasJob,
  type AtlasNode,
  type CommandResult,
  type CreateGraphInput,
  type EdgeType,
  type GraphCommand,
  type GraphListItem,
  type GraphMetadataView,
  type GraphPatch,
  type IdentityContext,
  type InspectorProjection,
  type Neighborhood,
  type NeighborhoodQuery,
  type NodeType,
  type OutlineProjection,
  type Page,
  type PatchOperation,
  type PatchReviewRequest,
  type PatchReviewResult,
  type ReviewState,
  type SavedGraph,
  type SavedReference,
  type SearchResult,
  type TimelinePage,
  type VersionRecord,
} from "../domain/types.js";
import { createDemoGraphs, DEMO_ACTOR, DEMO_TIME, makeMetadata, makeProvenance } from "./demo-data.js";

export interface GraphSnapshot {
  title: string;
  summary: string | null;
  status: AtlasGraph["status"];
  root_node_ids: string[];
  nodes: AtlasNode[];
  edges: AtlasEdge[];
}

interface GraphRecord {
  graph: AtlasGraph;
  versions: VersionRecord[];
  snapshots: Map<number, GraphSnapshot>;
}

interface IdempotentResult<T> {
  fingerprint: string;
  result: T;
}

interface PatchProgress {
  current_base_version: number;
  applied_operation_ids: string[];
  rejected_operation_ids: string[];
}

interface WorkflowStartRecord {
  fingerprint: string;
  job_id: string;
}

/**
 * Serializable form of the deterministic repository.
 *
 * Demo mode keeps this state in memory. The production PostgreSQL adapter uses
 * the same state machine behind a row lock, encrypts this payload before it is
 * persisted, and therefore exercises identical command/review invariants.
 */
export interface AtlasRepositoryState {
  schema_version: 1;
  workspace_id: string;
  graphs: Array<{
    id: string;
    graph: AtlasGraph;
    versions: VersionRecord[];
    snapshots: Array<[number, GraphSnapshot]>;
  }>;
  patches: Array<[string, GraphPatch]>;
  jobs: Array<[string, AtlasJob]>;
  saved_graphs: Array<[string, SavedGraph]>;
  saved_references: Array<[string, SavedReference]>;
  idempotency: Array<[string, IdempotentResult<unknown>]>;
  patch_progress: Array<[string, PatchProgress]>;
  workflow_starts: Array<[string, WorkflowStartRecord]>;
  sequence: number;
  clock_tick: number;
}

export interface DemoAtlasRepositoryOptions {
  /** Seed the fictional local dataset. Defaults to true when no state is supplied. */
  seed?: boolean;
  /** Restore a previously serialized state payload. */
  state?: AtlasRepositoryState;
  /** Production uses wall-clock time and collision-resistant opaque IDs. */
  runtime?: "demo" | "production";
}

export class DemoAtlasRepository implements AtlasRepository {
  private readonly graphs = new Map<string, GraphRecord>();
  private readonly patches = new Map<string, GraphPatch>();
  private readonly jobs = new Map<string, AtlasJob>();
  private readonly savedGraphs = new Map<string, SavedGraph>();
  private readonly savedReferences = new Map<string, SavedReference>();
  private readonly idempotency = new Map<string, IdempotentResult<unknown>>();
  private readonly patchProgress = new Map<string, PatchProgress>();
  private readonly workflowStarts = new Map<string, WorkflowStartRecord>();
  private sequence = 1000;
  private clockTick = 0;
  private readonly runtime: "demo" | "production";

  constructor(
    private readonly workspaceId = "workspace_demo",
    options: DemoAtlasRepositoryOptions = {},
  ) {
    this.runtime = options.runtime ?? "demo";
    if (options.state) {
      this.restoreState(options.state);
      return;
    }
    if (options.seed === false) return;

    for (const graph of createDemoGraphs(workspaceId)) {
      const versions: VersionRecord[] = [];
      const snapshots = new Map<number, GraphSnapshot>();
      for (let version = 1; version <= graph.version; version += 1) {
        versions.push({
          version,
          parent_version: version === 1 ? null : version - 1,
          action: version === 1 ? "initial" : "command",
          summary: version === 1 ? "Created the graph from the submitted narrative." : `Committed graph refinement ${version}.`,
          actor: version === 1 ? { actor_type: "ai", actor_id: null, display_label: "Human Atlas" } : DEMO_ACTOR,
          occurred_at: new Date(Date.parse(DEMO_TIME) - (graph.version - version) * 86_400_000).toISOString(),
          patch_id: null,
          restorable: version !== graph.version,
        });
        snapshots.set(version, this.snapshotOf(graph));
      }
      this.graphs.set(graph.id, { graph, versions, snapshots });
    }

    const seededSavedGraph: SavedGraph = {
      id: "saved_graph_feedback_focus",
      graph_id: "graph_reflection",
      graph_version: 3,
      title: "Feedback pattern focus",
      description: "A focused view saved for the next reflection session.",
      save_mode: "live_view",
      snapshot: null,
      view_state: this.defaultViewState(["node_criticism_pattern", "node_goal_curious_reply"]),
      metadata: makeMetadata(workspaceId, { tags: ["demo", "focus"] }),
    };
    this.savedGraphs.set(seededSavedGraph.id, seededSavedGraph);

    const seededReference: SavedReference = {
      id: "saved_ref_peer_counterexample",
      target: { resource_type: "node", resource_id: "node_peer_counterexample", version: 1 },
      reference_type: "bookmark",
      label: "Peer-feedback counterexample",
      note: "Keep visible when reviewing the tentative authority pattern.",
      external_url: null,
      access_scope: "private",
      metadata: makeMetadata(workspaceId, { tags: ["counterexample"] }),
    };
    this.savedReferences.set(seededReference.id, seededReference);
  }

  exportState(): AtlasRepositoryState {
    return clone({
      schema_version: 1,
      workspace_id: this.workspaceId,
      graphs: [...this.graphs.entries()].map(([id, record]) => ({
        id,
        graph: record.graph,
        versions: record.versions,
        snapshots: [...record.snapshots.entries()],
      })),
      patches: [...this.patches.entries()],
      jobs: [...this.jobs.entries()],
      saved_graphs: [...this.savedGraphs.entries()],
      saved_references: [...this.savedReferences.entries()],
      idempotency: [...this.idempotency.entries()],
      patch_progress: [...this.patchProgress.entries()],
      workflow_starts: [...this.workflowStarts.entries()],
      sequence: this.sequence,
      clock_tick: this.clockTick,
    });
  }

  private restoreState(state: AtlasRepositoryState): void {
    if (state.schema_version !== 1 || state.workspace_id !== this.workspaceId) {
      throw new Error("The repository state does not match this workspace or schema version.");
    }
    for (const item of state.graphs) {
      this.graphs.set(item.id, {
        graph: clone(item.graph),
        versions: clone(item.versions),
        snapshots: new Map(clone(item.snapshots)),
      });
    }
    for (const [key, value] of state.patches) this.patches.set(key, clone(value));
    for (const [key, value] of state.jobs) this.jobs.set(key, clone(value));
    for (const [key, value] of state.saved_graphs) this.savedGraphs.set(key, clone(value));
    for (const [key, value] of state.saved_references) this.savedReferences.set(key, clone(value));
    for (const [key, value] of state.idempotency) this.idempotency.set(key, clone(value));
    for (const [key, value] of state.patch_progress ?? []) this.patchProgress.set(key, clone(value));
    for (const [key, value] of state.workflow_starts ?? []) this.workflowStarts.set(key, clone(value));
    this.sequence = state.sequence;
    this.clockTick = state.clock_tick;
  }

  async listGraphs(
    identity: IdentityContext,
    options: { limit: number; cursor?: string },
  ): Promise<Page<GraphListItem>> {
    this.assertWorkspace(identity);
    const values = [...this.graphs.values()]
      .map(({ graph }) => this.toGraphListItem(graph))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id));
    return paginate(values, options.limit, options.cursor);
  }

  async createGraph(
    identity: IdentityContext,
    input: CreateGraphInput,
    idempotencyKey: string,
  ): Promise<GraphMetadataView> {
    this.assertWorkspace(identity);
    const fingerprint = stableStringify({
      ...input,
      source_text_hash: createHash("sha256").update(input.source_text, "utf8").digest("hex"),
      source_text: undefined,
    });
    const cacheKey = `create-graph:${identity.workspace_id}:${idempotencyKey}`;
    const cached = this.getIdempotent<GraphMetadataView>(cacheKey, fingerprint);
    if (cached) return cached;
    if (input.source_text.length < 1 || input.source_text.length > 60_000 || input.source_text.trim().length < 1) {
      throw invalidRequest("Source text is required and must be at most 60,000 characters.", [
        { path: "source_text", message: "Provide between 1 and 60,000 characters." },
      ]);
    }
    if (!/^[A-Za-z0-9._/-]{1,500}$/u.test(input.source_storage_key) || input.source_storage_key.includes("..")) {
      throw invalidRequest("The source storage key is invalid.", [{ path: "source_storage_key", message: "Use the server-issued object key." }]);
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,34}$/u.test(input.language_tag)) {
      throw invalidRequest("language_tag must be a valid bounded BCP-47-style tag.");
    }
    const graphId = input.graph_id?.trim() || this.nextId("graph");
    if (graphId.length > 128) throw invalidRequest("graph_id must not exceed 128 characters.");
    if (this.graphs.has(graphId)) {
      throw new DomainError({ statusCode: 409, code: "RESOURCE_CONFLICT", message: "A graph with this ID already exists." });
    }
    const title = boundedTitle(input.title.trim() || "Untitled atlas");
    const createdAt = this.nextTime();
    const actor = { actor_type: "user" as const, actor_id: identity.user_id, display_label: "You" };
    const passage = firstEvidencePassage(input.source_text);
    const sourceNodeId = this.nextId("node_source");
    const observationNodeId = this.nextId("node_observation");
    const sourceMetadata = productionMetadata(identity.workspace_id, actor, createdAt, ["source"]);
    const observationMetadata = productionMetadata(identity.workspace_id, { actor_type: "ai", actor_id: null, display_label: "Human Atlas" }, createdAt, ["initial", "extracted"]);
    const sourceNode: AtlasNode = {
      id: sourceNodeId,
      graph_id: graphId,
      node_type: "source",
      label: title,
      description: "Immutable source revision 1",
      epistemic_payload: {
        subject_ref: null,
        proposition: "This node represents the original source revision; its wording is not replaced by generated content.",
        polarity: "not_applicable",
        context: input.source_storage_key,
      },
      temporal: null,
      ontology_concept_ids: [],
      attributes: { story_id: input.story_id, revision: 1, language_tag: input.language_tag },
      provenance: productionProvenance("user_stated", input.story_id, null),
      metadata: sourceMetadata,
    };
    const observationNode: AtlasNode = {
      id: observationNodeId,
      graph_id: graphId,
      node_type: "experience",
      label: boundedLabel(passage.normalized.slice(0, 80)),
      description: passage.text,
      epistemic_payload: {
        subject_ref: null,
        proposition: passage.text,
        polarity: "affirmed",
        context: "Faithful first-pass extraction from the submitted source.",
      },
      temporal: null,
      ontology_concept_ids: [],
      attributes: { compiler: "deterministic-safe-baseline" },
      provenance: productionProvenance("ai_extracted", input.story_id, passage),
      metadata: observationMetadata,
    };
    const edge: AtlasEdge = {
      id: this.nextId("edge"),
      graph_id: graphId,
      from_node_id: observationNodeId,
      to_node_id: sourceNodeId,
      edge_type: "derived_from",
      label: "faithfully extracted from",
      directed: true,
      weight: 1,
      temporal: null,
      provenance: productionProvenance("ai_extracted", input.story_id, passage),
      metadata: clone(observationMetadata),
    };
    const graph: AtlasGraph = {
      id: graphId,
      title,
      summary: "A bounded first map created from one immutable source revision.",
      version: 1,
      status: "active",
      root_node_ids: [observationNodeId],
      nodes: [sourceNode, observationNode],
      edges: [edge],
      source_story_ids: [input.story_id],
      ontology_version: "1.0.0",
      metadata: productionMetadata(identity.workspace_id, actor, createdAt, ["atlas"]),
    };
    const versions: VersionRecord[] = [{
      version: 1,
      parent_version: null,
      action: "initial",
      summary: "Created the graph from immutable source revision 1.",
      actor,
      occurred_at: createdAt,
      patch_id: null,
      restorable: false,
    }];
    this.graphs.set(graphId, {
      graph,
      versions,
      snapshots: new Map([[1, this.snapshotOf(graph)]]),
    });
    const result = await this.getGraphMetadata(identity, graphId);
    this.rememberIdempotent(cacheKey, fingerprint, result);
    return clone(result);
  }

  async getGraphMetadata(identity: IdentityContext, graphId: string): Promise<GraphMetadataView> {
    const graph = this.requireGraph(identity, graphId).graph;
    const counts = {
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      proposed: graph.nodes.filter((node) => node.provenance.review_state === "proposed").length +
        graph.edges.filter((edge) => edge.provenance.review_state === "proposed").length,
      accepted: graph.nodes.filter((node) => ["accepted", "edited"].includes(node.provenance.review_state)).length +
        graph.edges.filter((edge) => ["accepted", "edited"].includes(edge.provenance.review_state)).length,
      archived: graph.nodes.filter((node) => node.provenance.review_state === "archived").length +
        graph.edges.filter((edge) => edge.provenance.review_state === "archived").length,
    };
    const { nodes: _nodes, edges: _edges, ...metadata } = graph;
    return clone({
      ...metadata,
      counts,
      permitted_actions: graph.status === "archived" ? ["restore_graph", "duplicate_graph"] : ["edit", "expand", "save_view", "archive_graph"],
      default_view_state: {
        view_type: "overview" as const,
        focused_node_ids: graph.root_node_ids,
        layout_algorithm: "elk-layered",
        layout_version: "demo-v1",
      },
    });
  }

  async getNeighborhood(
    identity: IdentityContext,
    graphId: string,
    query: NeighborhoodQuery,
  ): Promise<Neighborhood> {
    const graph = this.requireGraph(identity, graphId).graph;
    if (query.max_hops < 0 || query.max_hops > 2) {
      throw invalidRequest("max_hops must be between 0 and 2.", [{ path: "max_hops", message: "Maximum interactive hop count is 2." }]);
    }
    const allNodes = new Map(graph.nodes.map((node) => [node.id, node]));
    const seedIds = query.seed_node_ids.length > 0 ? unique(query.seed_node_ids) : graph.root_node_ids.slice(0, 1);
    for (const seedId of seedIds) {
      if (!allNodes.has(seedId)) throw notFound("Seed node");
    }

    const eligibleNode = (node: AtlasNode): boolean => {
      if (!query.include_archived && node.provenance.review_state === "archived") return false;
      if (!query.include_proposed && node.provenance.review_state === "proposed") return false;
      return query.node_types === undefined || query.node_types.includes(node.node_type);
    };
    const eligibleEdge = (edge: AtlasEdge): boolean => {
      if (!query.include_archived && edge.provenance.review_state === "archived") return false;
      if (!query.include_proposed && edge.provenance.review_state === "proposed") return false;
      return query.edge_types === undefined || query.edge_types.includes(edge.edge_type);
    };

    const visited = new Set<string>();
    const orderedIds: string[] = [];
    let frontier = seedIds;
    for (let depth = 0; depth <= query.max_hops && frontier.length > 0; depth += 1) {
      const next: string[] = [];
      for (const nodeId of frontier) {
        if (visited.has(nodeId)) continue;
        const candidate = allNodes.get(nodeId);
        if (!candidate || (!seedIds.includes(nodeId) && !eligibleNode(candidate))) continue;
        visited.add(nodeId);
        orderedIds.push(nodeId);
        if (depth === query.max_hops) continue;
        for (const edge of graph.edges) {
          if (!eligibleEdge(edge)) continue;
          if ((query.direction === "out" || query.direction === "both") && edge.from_node_id === nodeId) next.push(edge.to_node_id);
          if ((query.direction === "in" || query.direction === "both") && edge.to_node_id === nodeId) next.push(edge.from_node_id);
          if (!edge.directed) {
            if (edge.to_node_id === nodeId) next.push(edge.from_node_id);
            if (edge.from_node_id === nodeId) next.push(edge.to_node_id);
          }
        }
      }
      frontier = unique(next);
    }

    const offset = decodeCursor(query.cursor);
    const pageIds = orderedIds.slice(offset, offset + query.limit);
    const pageSet = new Set(pageIds);
    const nodes = pageIds.map((id) => allNodes.get(id)).filter((node): node is AtlasNode => node !== undefined);
    const edges = graph.edges.filter(
      (edge) => eligibleEdge(edge) && pageSet.has(edge.from_node_id) && pageSet.has(edge.to_node_id),
    );
    const truncated = offset + query.limit < orderedIds.length;
    return clone({
      graph_id: graph.id,
      graph_version: graph.version,
      seed_node_ids: seedIds,
      nodes,
      edges,
      truncated,
      truncation_reason: truncated ? "object_budget" : null,
      continuation_cursor: truncated ? encodeCursor(offset + query.limit) : null,
      projection: { as_of_version: graph.version, freshness: "current" as const },
      permitted_actions: ["focus", "expand", "inspect", "save_reference", "create_edge"],
    });
  }

  async getTimeline(
    identity: IdentityContext,
    graphId: string,
    options: { limit: number; cursor?: string },
  ): Promise<TimelinePage> {
    const graph = this.requireGraph(identity, graphId).graph;
    const temporalNodes = graph.nodes
      .filter((node) => node.temporal !== null && node.provenance.review_state !== "archived")
      .sort((a, b) => (a.temporal?.start ?? "9999").localeCompare(b.temporal?.start ?? "9999") || a.id.localeCompare(b.id));
    const offset = decodeCursor(options.cursor);
    const page = temporalNodes.slice(offset, offset + options.limit);
    const starts = temporalNodes.map((node) => node.temporal?.start).filter((value): value is string => value !== null && value !== undefined);
    const ends = temporalNodes.map((node) => node.temporal?.end ?? node.temporal?.start).filter((value): value is string => value !== null && value !== undefined);
    return clone({
      timeline: {
        id: `timeline_${graph.id}`,
        graph_id: graph.id,
        title: `${graph.title} timeline`,
        items: page.map((node, index) => ({
          id: `timeline_item_${node.id}`,
          node_id: node.id,
          temporal: node.temporal!,
          lane: String(node.metadata.tags[0] ?? "general"),
          order_confidence: timelineConfidence(node.temporal!),
          display_priority: Math.max(50, 100 - (offset + index) * 5),
        })),
        as_of_graph_version: graph.version,
        range: starts.length > 0
          ? {
              start: starts[0] ?? null,
              end: ends.at(-1) ?? null,
              display_text: null,
              precision: "range" as const,
              timezone: null,
              uncertainty_note: null,
            }
          : null,
        metadata: makeMetadata(identity.workspace_id, { version: graph.version, updatedAt: graph.metadata.updated_at }),
      },
      next_cursor: offset + options.limit < temporalNodes.length ? encodeCursor(offset + options.limit) : null,
    });
  }

  async getOutline(
    identity: IdentityContext,
    graphId: string,
    options: { limit: number; cursor?: string },
  ): Promise<OutlineProjection> {
    const graph = this.requireGraph(identity, graphId).graph;
    const nodes = new Map(graph.nodes.filter((node) => node.provenance.review_state !== "archived").map((node) => [node.id, node]));
    const seen = new Set<string>();
    const queue = graph.root_node_ids.map((nodeId) => ({ nodeId, depth: 0, parent: null as string | null }));
    const allItems: OutlineProjection["items"] = [];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (seen.has(current.nodeId)) continue;
      const currentNode = nodes.get(current.nodeId);
      if (!currentNode) continue;
      seen.add(current.nodeId);
      allItems.push({
        id: `outline_${current.nodeId}`,
        node_id: current.nodeId,
        label: currentNode.label,
        node_type: currentNode.node_type,
        depth: current.depth,
        parent_node_id: current.parent,
        review_state: currentNode.provenance.review_state,
        confidence_band: currentNode.provenance.confidence.band,
      });
      const neighbors = graph.edges
        .filter((edge) => edge.from_node_id === current.nodeId && nodes.has(edge.to_node_id))
        .map((edge) => edge.to_node_id)
        .sort();
      for (const neighbor of neighbors) queue.push({ nodeId: neighbor, depth: current.depth + 1, parent: current.nodeId });
    }
    for (const node of [...nodes.values()].sort((a, b) => a.label.localeCompare(b.label))) {
      if (!seen.has(node.id)) {
        allItems.push({
          id: `outline_${node.id}`,
          node_id: node.id,
          label: node.label,
          node_type: node.node_type,
          depth: 0,
          parent_node_id: null,
          review_state: node.provenance.review_state,
          confidence_band: node.provenance.confidence.band,
        });
      }
    }
    const offset = decodeCursor(options.cursor);
    const truncated = offset + options.limit < allItems.length;
    return clone({
      graph_id: graph.id,
      graph_version: graph.version,
      title: `${graph.title} outline`,
      items: allItems.slice(offset, offset + options.limit),
      truncated,
      continuation_cursor: truncated ? encodeCursor(offset + options.limit) : null,
      projection: { as_of_version: graph.version, freshness: "current" as const },
    });
  }

  async getInspector(identity: IdentityContext, graphId: string, objectId: string): Promise<InspectorProjection> {
    const record = this.requireGraph(identity, graphId);
    const graph = record.graph;
    const node = graph.nodes.find((candidate) => candidate.id === objectId);
    const edge = graph.edges.find((candidate) => candidate.id === objectId);
    if (!node && !edge) throw notFound("Graph object");
    const target = node ?? edge!;
    const isNode = node !== undefined;
    const connectedEdges = graph.edges.filter((candidate) =>
      isNode ? candidate.from_node_id === objectId || candidate.to_node_id === objectId : candidate.id === objectId,
    );
    const connectedNodeIds = new Set(
      connectedEdges.flatMap((candidate) => [candidate.from_node_id, candidate.to_node_id]).filter((id) => id !== objectId),
    );
    const contradictions = connectedEdges
      .filter((candidate) => candidate.edge_type === "contradicts_or_complicates")
      .flatMap((candidate) => [candidate.from_node_id, candidate.to_node_id])
      .filter((id) => id !== objectId)
      .map((id) => graph.nodes.find((candidate) => candidate.id === id))
      .filter((candidate): candidate is AtlasNode => candidate !== undefined)
      .map((candidate) => ({ resource_type: "node" as const, resource_id: candidate.id, graph_id: graph.id, version: candidate.metadata.entity_version }));
    const alternatives = connectedEdges
      .filter((candidate) => candidate.edge_type === "similar_to")
      .flatMap((candidate) => [candidate.from_node_id, candidate.to_node_id])
      .filter((id) => id !== objectId)
      .map((id) => graph.nodes.find((candidate) => candidate.id === id))
      .filter((candidate): candidate is AtlasNode => candidate !== undefined)
      .map((candidate) => ({ resource_type: "node" as const, resource_id: candidate.id, graph_id: graph.id, version: candidate.metadata.entity_version }));
    const label = node ? node.label : edge!.label ?? edge!.edge_type.replaceAll("_", " ");
    const description = node ? node.description : `${edge!.from_node_id} → ${edge!.to_node_id}`;
    const objectType = node ? node.node_type : edge!.edge_type;
    return clone({
      target: {
        resource_type: isNode ? "node" as const : "edge" as const,
        resource_id: objectId,
        graph_id: graph.id,
        version: target.metadata.entity_version,
      },
      as_of_graph_version: graph.version,
      display: {
        title: label,
        subtitle: objectType.replaceAll("_", " "),
        description,
        object_type: objectType,
        badges: [target.provenance.epistemic_class.replaceAll("_", " "), target.provenance.review_state, target.provenance.confidence.band.replaceAll("_", " ")],
      },
      provenance: target.provenance,
      evidence: target.provenance.evidence,
      alternatives,
      contradictions,
      connections: [
        ...connectedEdges.map((candidate) => ({ resource_type: "edge" as const, resource_id: candidate.id, graph_id: graph.id, version: candidate.metadata.entity_version })),
        ...[...connectedNodeIds]
          .map((id) => graph.nodes.find((candidate) => candidate.id === id))
          .filter((candidate): candidate is AtlasNode => candidate !== undefined)
          .map((candidate) => ({ resource_type: "node" as const, resource_id: candidate.id, graph_id: graph.id, version: candidate.metadata.entity_version })),
      ],
      history: record.versions.map((version) => ({
        version: version.version,
        action: version.action,
        actor: version.actor,
        occurred_at: version.occurred_at,
        summary: version.summary,
      })),
      actions: inspectorActions(target.provenance.review_state, isNode),
      metadata: makeMetadata(identity.workspace_id, { version: graph.version, updatedAt: graph.metadata.updated_at }),
    });
  }

  async executeCommand(
    identity: IdentityContext,
    graphId: string,
    command: GraphCommand,
    idempotencyKey: string,
  ): Promise<CommandResult> {
    const fingerprint = stableStringify({ graphId, command });
    const cacheKey = `command:${identity.workspace_id}:${idempotencyKey}`;
    const cached = this.getIdempotent<CommandResult>(cacheKey, fingerprint);
    if (cached) return cached;
    const record = this.requireGraph(identity, graphId);
    const graph = record.graph;
    this.assertVersion(graph, command.base_graph_version);
    if (!COMMAND_TYPES.includes(command.operation_type)) {
      throw invalidRequest("Unsupported graph command.", [{ path: "operation_type", message: "Use an allowlisted semantic command." }]);
    }

    const changed: CommandResult["changed_objects"] = [];
    switch (command.operation_type) {
      case "create_node": {
        const node = this.nodeFromPayload(graph, command.payload, identity);
        if (graph.nodes.some((candidate) => candidate.id === node.id)) {
          throw new DomainError({ statusCode: 409, code: "RESOURCE_CONFLICT", message: "A node with this ID already exists." });
        }
        graph.nodes.push(node);
        changed.push({ resource_type: "node", resource_id: node.id, action: "created" });
        break;
      }
      case "edit_node": {
        const node = this.requireNode(graph, requiredString(command.payload, "node_id"));
        if (typeof command.payload.label === "string") node.label = boundedLabel(command.payload.label);
        if (typeof command.payload.description === "string" || command.payload.description === null) node.description = command.payload.description;
        if (typeof command.payload.proposition === "string") node.epistemic_payload.proposition = command.payload.proposition;
        node.provenance.review_state = "edited";
        this.touchEntity(node, identity);
        changed.push({ resource_type: "node", resource_id: node.id, action: "edited" });
        break;
      }
      case "archive_node":
      case "restore_node": {
        const node = this.requireNode(graph, requiredString(command.payload, "node_id"));
        const restore = command.operation_type === "restore_node";
        node.provenance.review_state = restore ? "accepted" : "archived";
        node.metadata.lifecycle_state = restore ? "active" : "archived";
        this.touchEntity(node, identity);
        changed.push({ resource_type: "node", resource_id: node.id, action: restore ? "restored" : "archived" });
        break;
      }
      case "create_edge": {
        const edge = this.edgeFromPayload(graph, command.payload, identity);
        if (graph.edges.some((candidate) => candidate.id === edge.id)) {
          throw new DomainError({ statusCode: 409, code: "RESOURCE_CONFLICT", message: "An edge with this ID already exists." });
        }
        graph.edges.push(edge);
        changed.push({ resource_type: "edge", resource_id: edge.id, action: "created" });
        break;
      }
      case "edit_edge": {
        const edge = this.requireEdge(graph, requiredString(command.payload, "edge_id"));
        if (typeof command.payload.label === "string" || command.payload.label === null) edge.label = command.payload.label;
        if (typeof command.payload.weight === "number") edge.weight = clamp(command.payload.weight, 0, 1);
        edge.provenance.review_state = "edited";
        this.touchEntity(edge, identity);
        changed.push({ resource_type: "edge", resource_id: edge.id, action: "edited" });
        break;
      }
      case "archive_edge":
      case "restore_edge": {
        const edge = this.requireEdge(graph, requiredString(command.payload, "edge_id"));
        const restore = command.operation_type === "restore_edge";
        edge.provenance.review_state = restore ? "accepted" : "archived";
        edge.metadata.lifecycle_state = restore ? "active" : "archived";
        this.touchEntity(edge, identity);
        changed.push({ resource_type: "edge", resource_id: edge.id, action: restore ? "restored" : "archived" });
        break;
      }
      case "rename_graph": {
        graph.title = boundedTitle(requiredString(command.payload, "title"));
        changed.push({ resource_type: "graph", resource_id: graph.id, action: "renamed" });
        break;
      }
      case "archive_graph": {
        graph.status = "archived";
        graph.metadata.lifecycle_state = "archived";
        changed.push({ resource_type: "graph", resource_id: graph.id, action: "archived" });
        break;
      }
    }

    this.commit(record, "command", `${command.operation_type.replaceAll("_", " ")} (${command.command_id})`, null, identity);
    const result: CommandResult = {
      command_id: command.command_id,
      committed_graph_version: graph.version,
      changed_objects: changed,
      invalidated_projections: ["neighborhood", "timeline", "outline", "search"],
      warnings: [],
    };
    this.rememberIdempotent(cacheKey, fingerprint, result);
    return clone(result);
  }

  async getPatch(identity: IdentityContext, graphId: string, patchId: string): Promise<GraphPatch> {
    this.requireGraph(identity, graphId);
    const patch = this.patches.get(patchId);
    if (!patch || patch.graph_id !== graphId) throw notFound("Patch");
    return clone(patch);
  }

  async reviewPatch(
    identity: IdentityContext,
    graphId: string,
    patchId: string,
    review: PatchReviewRequest,
    idempotencyKey: string,
  ): Promise<PatchReviewResult> {
    const fingerprint = stableStringify({ graphId, patchId, review });
    const cacheKey = `patch-review:${identity.workspace_id}:${idempotencyKey}`;
    const cached = this.getIdempotent<PatchReviewResult>(cacheKey, fingerprint);
    if (cached) return cached;
    const record = this.requireGraph(identity, graphId);
    const patch = this.patches.get(patchId);
    if (!patch || patch.graph_id !== graphId) throw notFound("Patch");
    this.assertVersion(record.graph, review.base_graph_version);
    const progress = this.patchProgress.get(patch.id) ?? {
      current_base_version: patch.base_graph_version,
      applied_operation_ids: [],
      rejected_operation_ids: [],
    };
    if (progress.current_base_version !== review.base_graph_version) throw versionConflict(record.graph.version);
    if (patch.status === "committed" || patch.status === "rejected" || patch.status === "invalidated") {
      throw new DomainError({ statusCode: 409, code: "PATCH_NOT_REVIEWABLE", message: "This patch is no longer open for review." });
    }
    if (review.decisions.length === 0) {
      throw invalidRequest("At least one patch decision is required.", [{ path: "decisions", message: "Provide one or more operation decisions." }]);
    }
    const decisionsByOperation = new Map<string, (typeof review.decisions)[number]>();
    for (const decision of review.decisions) {
      if (decisionsByOperation.has(decision.operation_id)) {
        throw invalidRequest("Each patch operation may be decided once.", [{ path: "decisions", message: `Duplicate decision for ${decision.operation_id}.` }]);
      }
      const operation = patch.operations.find((candidate) => candidate.operation_id === decision.operation_id);
      if (!operation) throw notFound("Patch operation");
      if (progress.applied_operation_ids.includes(decision.operation_id) || progress.rejected_operation_ids.includes(decision.operation_id)) {
        throw new DomainError({ statusCode: 409, code: "PATCH_OPERATION_ALREADY_REVIEWED", message: "That patch operation already has a final decision." });
      }
      if (operation.review_requirement === "system_only" && ["accept", "edit_and_accept"].includes(decision.decision)) {
        throw invalidRequest("A system-only patch operation cannot be accepted by this review route.");
      }
      decisionsByOperation.set(decision.operation_id, decision);
    }

    const applied: string[] = [];
    const deferred: string[] = [];
    const rejected: string[] = [];
    const workingRecord: GraphRecord = {
      graph: clone(record.graph),
      versions: clone(record.versions),
      snapshots: new Map([...record.snapshots.entries()].map(([version, snapshot]) => [version, clone(snapshot)])),
    };
    const previouslyApplied = new Set(progress.applied_operation_ids);
    const previouslyRejected = new Set(progress.rejected_operation_ids);
    for (const operation of patch.operations) {
      if (previouslyApplied.has(operation.operation_id) || previouslyRejected.has(operation.operation_id)) continue;
      const decision = decisionsByOperation.get(operation.operation_id);
      if (!decision) {
        deferred.push(operation.operation_id);
        continue;
      }
      if (decision.decision === "reject") {
        rejected.push(operation.operation_id);
        continue;
      }
      if (decision.decision === "defer" || decision.decision === "request_more_evidence") {
        deferred.push(operation.operation_id);
        continue;
      }
      const dependenciesAccepted = operation.depends_on_operation_ids.every((dependencyId) =>
        previouslyApplied.has(dependencyId) || applied.includes(dependencyId));
      if (!dependenciesAccepted) {
        deferred.push(operation.operation_id);
        continue;
      }
      const payload = decision.decision === "edit_and_accept"
        ? editedPatchPayload(operation, decision.edited_payload ?? {})
        : operation.payload;
      this.applyPatchOperation(workingRecord.graph, operation, payload, identity, decision.decision === "edit_and_accept");
      applied.push(operation.operation_id);
    }
    if (applied.length > 0) {
      this.commit(workingRecord, "patch_review", `Reviewed proposal ${patch.id}.`, patch.id, identity);
      record.graph = workingRecord.graph;
      record.versions = workingRecord.versions;
      record.snapshots = workingRecord.snapshots;
      progress.current_base_version = record.graph.version;
    }
    progress.applied_operation_ids = unique([...progress.applied_operation_ids, ...applied]);
    progress.rejected_operation_ids = unique([...progress.rejected_operation_ids, ...rejected]);
    this.patchProgress.set(patch.id, progress);
    const finalizedIds = new Set([...progress.applied_operation_ids, ...progress.rejected_operation_ids]);
    const remaining = patch.operations
      .map((operation) => operation.operation_id)
      .filter((operationId) => !finalizedIds.has(operationId));
    patch.status = remaining.length > 0
      ? "partially_reviewed"
      : progress.applied_operation_ids.length > 0
        ? "committed"
        : "rejected";
    if (remaining.length === 0) this.completeJobForPatch(patch.id, progress.applied_operation_ids.length > 0);
    const result: PatchReviewResult = {
      patch: clone(patch),
      decisions: clone(review.decisions),
      committed_graph_version: record.graph.version,
      applied_operation_ids: applied,
      deferred_operation_ids: remaining,
      rejected_operation_ids: rejected,
    };
    this.rememberIdempotent(cacheKey, fingerprint, result);
    return clone(result);
  }

  async listVersions(
    identity: IdentityContext,
    graphId: string,
    options: { limit: number; cursor?: string },
  ): Promise<Page<VersionRecord>> {
    const record = this.requireGraph(identity, graphId);
    const versions = [...record.versions].sort((a, b) => b.version - a.version).map((version) => ({
      ...version,
      restorable: version.version !== record.graph.version,
    }));
    return paginate(clone(versions), options.limit, options.cursor);
  }

  async restoreVersion(
    identity: IdentityContext,
    graphId: string,
    input: { restore_id: string; base_graph_version: number; target_version: number },
    idempotencyKey: string,
  ): Promise<CommandResult> {
    const fingerprint = stableStringify({ graphId, input });
    const cacheKey = `restore:${identity.workspace_id}:${idempotencyKey}`;
    const cached = this.getIdempotent<CommandResult>(cacheKey, fingerprint);
    if (cached) return cached;
    const record = this.requireGraph(identity, graphId);
    this.assertVersion(record.graph, input.base_graph_version);
    const target = record.snapshots.get(input.target_version);
    if (!target) throw notFound("Target graph version");
    record.graph.title = target.title;
    record.graph.summary = target.summary;
    record.graph.status = target.status;
    record.graph.metadata.lifecycle_state = target.status === "archived" ? "archived" : "active";
    record.graph.root_node_ids = clone(target.root_node_ids);
    record.graph.nodes = clone(target.nodes);
    record.graph.edges = clone(target.edges);
    this.commit(record, "restore", `Restored the semantic state from version ${input.target_version}.`, null, identity);
    const result: CommandResult = {
      command_id: input.restore_id,
      committed_graph_version: record.graph.version,
      changed_objects: [{ resource_type: "graph", resource_id: graphId, action: `restored_from_v${input.target_version}` }],
      invalidated_projections: ["neighborhood", "timeline", "outline", "search", "inspector"],
      warnings: ["Restore created a new compensating version; history was preserved."],
    };
    this.rememberIdempotent(cacheKey, fingerprint, result);
    return clone(result);
  }

  async listSavedGraphs(
    identity: IdentityContext,
    options: { limit: number; cursor?: string },
  ): Promise<Page<SavedGraph>> {
    this.assertWorkspace(identity);
    const values = [...this.savedGraphs.values()]
      .filter((item) => item.metadata.workspace_id === identity.workspace_id)
      .sort((a, b) => b.metadata.updated_at.localeCompare(a.metadata.updated_at) || a.id.localeCompare(b.id));
    return paginate(clone(values), options.limit, options.cursor);
  }

  async createSavedGraph(
    identity: IdentityContext,
    input: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SavedGraph> {
    const fingerprint = stableStringify(input);
    const cacheKey = `saved-graph:${identity.workspace_id}:${idempotencyKey}`;
    const cached = this.getIdempotent<SavedGraph>(cacheKey, fingerprint);
    if (cached) return cached;
    const graphId = requiredString(input, "graph_id");
    const graph = this.requireGraph(identity, graphId).graph;
    const saveMode = input.save_mode === "immutable_snapshot" ? "immutable_snapshot" : "live_view";
    const focusedIds = stringArray(input.view_state && isRecord(input.view_state) ? input.view_state.focused_node_ids : undefined);
    const saved: SavedGraph = {
      id: optionalString(input.id) ?? this.nextId("saved_graph"),
      graph_id: graph.id,
      graph_version: graph.version,
      title: boundedTitle(optionalString(input.title) ?? `${graph.title} view`),
      description: nullableString(input.description),
      save_mode: saveMode,
      snapshot: saveMode === "immutable_snapshot" ? clone(graph) : null,
      view_state: this.defaultViewState(focusedIds.length > 0 ? focusedIds : graph.root_node_ids),
      metadata: makeMetadata(identity.workspace_id, { updatedAt: this.nextTime(), tags: ["saved-view"] }),
    };
    if (this.savedGraphs.has(saved.id)) throw new DomainError({ statusCode: 409, code: "RESOURCE_CONFLICT", message: "That saved graph ID already exists." });
    this.savedGraphs.set(saved.id, saved);
    this.rememberIdempotent(cacheKey, fingerprint, saved);
    return clone(saved);
  }

  async deleteSavedGraph(identity: IdentityContext, savedGraphId: string): Promise<void> {
    const saved = this.savedGraphs.get(savedGraphId);
    if (!saved || saved.metadata.workspace_id !== identity.workspace_id) throw notFound("Saved graph");
    this.savedGraphs.delete(savedGraphId);
  }

  async listSavedReferences(
    identity: IdentityContext,
    options: { limit: number; cursor?: string },
  ): Promise<Page<SavedReference>> {
    this.assertWorkspace(identity);
    const values = [...this.savedReferences.values()]
      .filter((item) => item.metadata.workspace_id === identity.workspace_id)
      .sort((a, b) => b.metadata.updated_at.localeCompare(a.metadata.updated_at) || a.id.localeCompare(b.id));
    return paginate(clone(values), options.limit, options.cursor);
  }

  async createSavedReference(
    identity: IdentityContext,
    input: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SavedReference> {
    const fingerprint = stableStringify(input);
    const cacheKey = `saved-reference:${identity.workspace_id}:${idempotencyKey}`;
    const cached = this.getIdempotent<SavedReference>(cacheKey, fingerprint);
    if (cached) return cached;
    const targetInput = isRecord(input.target) ? input.target : {};
    const targetType = optionalString(targetInput.resource_type) ?? "node";
    if (!["graph", "node", "edge", "evidence", "saved_graph"].includes(targetType)) {
      throw invalidRequest("Unsupported saved-reference target type.", [{ path: "target.resource_type", message: "Use a Human Atlas resource type." }]);
    }
    const referenceType = optionalString(input.reference_type) ?? "bookmark";
    if (!["bookmark", "citation", "evidence", "cross_graph_link", "external_resource"].includes(referenceType)) {
      throw invalidRequest("Unsupported reference type.", [{ path: "reference_type", message: "Use an allowlisted reference type." }]);
    }
    const saved: SavedReference = {
      id: optionalString(input.id) ?? this.nextId("saved_ref"),
      target: {
        resource_type: targetType as SavedReference["target"]["resource_type"],
        resource_id: requiredString(targetInput, "resource_id"),
        version: typeof targetInput.version === "number" ? targetInput.version : null,
      },
      reference_type: referenceType as SavedReference["reference_type"],
      label: boundedLabel(requiredString(input, "label")),
      note: nullableString(input.note),
      external_url: nullableString(input.external_url),
      access_scope: input.access_scope === "shared_package" ? "shared_package" : "private",
      metadata: makeMetadata(identity.workspace_id, { updatedAt: this.nextTime(), tags: ["saved-reference"] }),
    };
    if (saved.reference_type === "external_resource" && saved.external_url === null) {
      throw invalidRequest("external_url is required for an external resource.", [{ path: "external_url", message: "Provide an HTTPS URL." }]);
    }
    if (saved.external_url && !saved.external_url.startsWith("https://")) {
      throw invalidRequest("Only HTTPS external references are accepted.", [{ path: "external_url", message: "URL must start with https://." }]);
    }
    this.assertReferenceTarget(identity, saved);
    if (this.savedReferences.has(saved.id)) throw new DomainError({ statusCode: 409, code: "RESOURCE_CONFLICT", message: "That saved reference ID already exists." });
    this.savedReferences.set(saved.id, saved);
    this.rememberIdempotent(cacheKey, fingerprint, saved);
    return clone(saved);
  }

  async deleteSavedReference(identity: IdentityContext, savedReferenceId: string): Promise<void> {
    const saved = this.savedReferences.get(savedReferenceId);
    if (!saved || saved.metadata.workspace_id !== identity.workspace_id) throw notFound("Saved reference");
    this.savedReferences.delete(savedReferenceId);
  }

  async search(
    identity: IdentityContext,
    options: { query: string; graphId?: string; resourceTypes?: string[]; limit: number; cursor?: string },
  ): Promise<Page<SearchResult>> {
    this.assertWorkspace(identity);
    const query = options.query.trim().toLocaleLowerCase();
    if (query.length < 1) throw invalidRequest("A non-empty search query is required.", [{ path: "q", message: "Enter at least one character." }]);
    const results: SearchResult[] = [];
    for (const { graph } of this.graphs.values()) {
      if (options.graphId && options.graphId !== graph.id) continue;
      if (!options.resourceTypes || options.resourceTypes.includes("graph")) {
        const match = textMatch(query, [graph.title, graph.summary ?? ""]);
        if (match.score > 0) results.push({
          resource_type: "graph",
          resource_id: graph.id,
          graph_id: graph.id,
          title: graph.title,
          excerpt: graph.summary,
          score: match.score,
          matched_fields: match.fields.map((field) => field === 0 ? "title" : "summary"),
          review_state: null,
        });
      }
      if (!options.resourceTypes || options.resourceTypes.includes("node")) {
        for (const node of graph.nodes) {
          if (node.provenance.review_state === "archived" || node.provenance.review_state === "rejected") continue;
          const match = textMatch(query, [node.label, node.description ?? "", node.epistemic_payload.proposition, node.metadata.tags.join(" ")]);
          if (match.score > 0) results.push({
            resource_type: "node",
            resource_id: node.id,
            graph_id: graph.id,
            title: node.label,
            excerpt: node.description,
            score: match.score,
            matched_fields: match.fields.map((field) => ["label", "description", "proposition", "tags"][field] ?? "content"),
            review_state: node.provenance.review_state,
          });
        }
      }
      if (!options.resourceTypes || options.resourceTypes.includes("edge")) {
        for (const edge of graph.edges) {
          const match = textMatch(query, [edge.label ?? "", edge.edge_type.replaceAll("_", " ")]);
          if (match.score > 0) results.push({
            resource_type: "edge",
            resource_id: edge.id,
            graph_id: graph.id,
            title: edge.label ?? edge.edge_type.replaceAll("_", " "),
            excerpt: `${edge.from_node_id} → ${edge.to_node_id}`,
            score: match.score,
            matched_fields: match.fields.map((field) => field === 0 ? "label" : "edge_type"),
            review_state: edge.provenance.review_state,
          });
        }
      }
    }
    if (!options.resourceTypes || options.resourceTypes.includes("saved_reference")) {
      for (const reference of this.savedReferences.values()) {
        const match = textMatch(query, [reference.label, reference.note ?? ""]);
        if (match.score > 0) results.push({
          resource_type: "saved_reference",
          resource_id: reference.id,
          graph_id: null,
          title: reference.label,
          excerpt: reference.note,
          score: match.score,
          matched_fields: match.fields.map((field) => field === 0 ? "label" : "note"),
          review_state: null,
        });
      }
    }
    results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title) || a.resource_id.localeCompare(b.resource_id));
    return paginate(results, options.limit, options.cursor);
  }

  /** Internal Temporal-demo hook; production uses an AI job repository inside a transaction. */
  saveProposal(
    patch: GraphPatch,
    job: AtlasJob,
    workflowStart?: { key: string; fingerprint: string },
  ): void {
    this.patches.set(patch.id, clone(patch));
    this.jobs.set(job.id, clone(job));
    this.patchProgress.set(patch.id, {
      current_base_version: patch.base_graph_version,
      applied_operation_ids: [],
      rejected_operation_ids: [],
    });
    if (workflowStart) {
      const existing = this.workflowStarts.get(workflowStart.key);
      if (existing && existing.fingerprint !== workflowStart.fingerprint) throw idempotencyMismatch();
      this.workflowStarts.set(workflowStart.key, {
        fingerprint: workflowStart.fingerprint,
        job_id: job.id,
      });
    }
  }

  findWorkflowStart(
    identity: IdentityContext,
    key: string,
    fingerprint: string,
  ): { job: AtlasJob; patch: GraphPatch } | null {
    this.assertWorkspace(identity);
    const existing = this.workflowStarts.get(key);
    if (!existing) return null;
    if (existing.fingerprint !== fingerprint) throw idempotencyMismatch();
    const job = this.findJob(identity, existing.job_id);
    const patch = this.patches.get(job.patch_id);
    if (!patch) throw new Error("The persisted workflow start references a missing patch.");
    return { job, patch: clone(patch) };
  }

  /** Internal Temporal-demo hook. */
  findJob(identity: IdentityContext, jobId: string): AtlasJob {
    this.assertWorkspace(identity);
    const job = this.jobs.get(jobId);
    if (!job || job.workspace_id !== identity.workspace_id) throw notFound("Job");
    return clone(job);
  }

  /** Internal workflow hook that performs the same precondition check as a canonical write. */
  assertGraphBaseVersion(identity: IdentityContext, graphId: string, baseVersion: number): AtlasGraph {
    const graph = this.requireGraph(identity, graphId).graph;
    this.assertVersion(graph, baseVersion);
    return clone(graph);
  }

  nextDeterministicId(prefix: string): string {
    return this.nextId(prefix);
  }

  nextDeterministicTime(): string {
    return this.nextTime();
  }

  private completeJobForPatch(patchId: string, committed: boolean): void {
    const job = [...this.jobs.values()].find((candidate) => candidate.patch_id === patchId);
    if (!job) return;
    const startSequence = job.events.at(-1)?.sequence ?? 0;
    if (committed) {
      job.events.push(
        {
          sequence: startSequence + 1,
          stage: "generating_brief",
          occurred_at: this.nextTime(),
          message: "Generating a grounded brief from committed object IDs.",
          progress: 0.94,
        },
        {
          sequence: startSequence + 2,
          stage: "completed",
          occurred_at: this.nextTime(),
          message: "The reviewed patch was committed and the brief is ready.",
          progress: 1,
        },
      );
      job.state = "completed";
    } else {
      job.events.push({
        sequence: startSequence + 1,
        stage: "completed",
        occurred_at: this.nextTime(),
        message: "The review completed without committing proposal operations.",
        progress: 1,
      });
      job.state = "completed";
    }
    job.updated_at = job.events.at(-1)!.occurred_at;
  }

  private applyPatchOperation(
    graph: AtlasGraph,
    operation: PatchOperation,
    payload: Record<string, unknown>,
    identity: IdentityContext,
    edited: boolean,
  ): void {
    if (operation.operation_type !== "add") {
      throw new DomainError({ statusCode: 422, code: "PATCH_VALIDATION_FAILED", message: "The demo adapter only generates bounded add operations." });
    }
    if (operation.target_type === "node") {
      const node = clone(payload) as unknown as AtlasNode;
      if (!node.id || !NODE_TYPES.includes(node.node_type)) {
        throw new DomainError({ statusCode: 422, code: "PATCH_VALIDATION_FAILED", message: "A proposed node did not match the canonical node contract." });
      }
      if (graph.nodes.some((candidate) => candidate.id === node.id)) {
        throw new DomainError({ statusCode: 422, code: "PATCH_VALIDATION_FAILED", message: "A proposed node ID already exists." });
      }
      node.graph_id = graph.id;
      node.provenance.review_state = edited ? "edited" : "accepted";
      node.metadata.workspace_id = identity.workspace_id;
      node.metadata.updated_by = { actor_type: "user", actor_id: identity.user_id, display_label: "You" };
      node.metadata.updated_at = this.nextTime();
      graph.nodes.push(node);
      return;
    }
    if (operation.target_type !== "edge") {
      throw new DomainError({ statusCode: 422, code: "PATCH_VALIDATION_FAILED", message: "The demo adapter only applies node and edge proposal operations." });
    }
    const edge = clone(payload) as unknown as AtlasEdge;
    if (!edge.id || !EDGE_TYPES.includes(edge.edge_type) || !graph.nodes.some((node) => node.id === edge.from_node_id) || !graph.nodes.some((node) => node.id === edge.to_node_id)) {
      throw new DomainError({ statusCode: 422, code: "PATCH_VALIDATION_FAILED", message: "A proposed edge did not satisfy endpoint or ontology rules." });
    }
    edge.graph_id = graph.id;
    edge.provenance.review_state = edited ? "edited" : "accepted";
    edge.metadata.workspace_id = identity.workspace_id;
    edge.metadata.updated_by = { actor_type: "user", actor_id: identity.user_id, display_label: "You" };
    edge.metadata.updated_at = this.nextTime();
    graph.edges.push(edge);
  }

  private nodeFromPayload(graph: AtlasGraph, payload: Record<string, unknown>, identity: IdentityContext): AtlasNode {
    const nodeType = requiredString(payload, "node_type") as NodeType;
    if (!NODE_TYPES.includes(nodeType)) {
      throw invalidRequest("Unsupported node type.", [{ path: "payload.node_type", message: "Use a canonical Human Atlas node type." }]);
    }
    const label = boundedLabel(requiredString(payload, "label"));
    const proposition = optionalString(payload.proposition) ?? label;
    const id = optionalString(payload.id) ?? this.nextId("node");
    return {
      id,
      graph_id: graph.id,
      node_type: nodeType,
      label,
      description: nullableString(payload.description) ?? proposition,
      epistemic_payload: {
        subject_ref: nullableString(payload.subject_ref),
        proposition,
        polarity: payload.polarity === "negated" || payload.polarity === "uncertain" || payload.polarity === "not_applicable" ? payload.polarity : "affirmed",
        context: nullableString(payload.context),
      },
      temporal: null,
      ontology_concept_ids: stringArray(payload.ontology_concept_ids),
      attributes: isRecord(payload.attributes) ? clone(payload.attributes) : {},
      provenance: makeProvenance({
        epistemicClass: "user_created",
        reviewState: "accepted",
        band: "directly_stated",
        score: null,
        sourceScope: graph.source_story_ids,
      }),
      metadata: makeMetadata(identity.workspace_id, {
        actor: { actor_type: "user", actor_id: identity.user_id, display_label: "You" },
        updatedAt: this.nextTime(),
      }),
    };
  }

  private edgeFromPayload(graph: AtlasGraph, payload: Record<string, unknown>, identity: IdentityContext): AtlasEdge {
    const edgeType = requiredString(payload, "edge_type") as EdgeType;
    if (!EDGE_TYPES.includes(edgeType)) {
      throw invalidRequest("Unsupported edge type.", [{ path: "payload.edge_type", message: "Use a canonical Human Atlas edge type." }]);
    }
    const fromNodeId = requiredString(payload, "from_node_id");
    const toNodeId = requiredString(payload, "to_node_id");
    this.requireNode(graph, fromNodeId);
    this.requireNode(graph, toNodeId);
    if (fromNodeId === toNodeId) throw invalidRequest("Self-edges are not supported by the demo ontology.");
    return {
      id: optionalString(payload.id) ?? this.nextId("edge"),
      graph_id: graph.id,
      from_node_id: fromNodeId,
      to_node_id: toNodeId,
      edge_type: edgeType,
      label: nullableString(payload.label),
      directed: typeof payload.directed === "boolean" ? payload.directed : !["associated_with", "similar_to"].includes(edgeType),
      weight: typeof payload.weight === "number" ? clamp(payload.weight, 0, 1) : null,
      temporal: null,
      provenance: makeProvenance({ epistemicClass: "user_created", reviewState: "accepted", band: "directly_stated", score: null }),
      metadata: makeMetadata(identity.workspace_id, {
        actor: { actor_type: "user", actor_id: identity.user_id, display_label: "You" },
        updatedAt: this.nextTime(),
      }),
    };
  }

  private defaultViewState(focusedNodeIds: string[]): SavedGraph["view_state"] {
    return {
      view_type: "focus",
      viewport: { center_x: 0, center_y: 0, zoom: 1 },
      selected_node_id: focusedNodeIds[0] ?? null,
      focused_node_ids: unique(focusedNodeIds),
      collapsed_node_ids: [],
      filters: { node_types: [], review_states: [], epistemic_classes: [], search_text: null },
      positions: focusedNodeIds.map((nodeId, index) => ({ node_id: nodeId, x: index * 260, y: 0, pinned: false })),
      layout_algorithm: "elk-layered",
      layout_version: "demo-v1",
    };
  }

  private commit(
    record: GraphRecord,
    action: VersionRecord["action"],
    summary: string,
    patchId: string | null,
    identity: IdentityContext,
  ): void {
    const graph = record.graph;
    const parentVersion = graph.version;
    graph.version += 1;
    graph.metadata.entity_version += 1;
    graph.metadata.updated_at = this.nextTime();
    graph.metadata.updated_by = { actor_type: "user", actor_id: identity.user_id, display_label: "You" };
    record.versions.push({
      version: graph.version,
      parent_version: parentVersion,
      action,
      summary,
      actor: graph.metadata.updated_by,
      occurred_at: graph.metadata.updated_at,
      patch_id: patchId,
      restorable: false,
    });
    record.snapshots.set(graph.version, this.snapshotOf(graph));
  }

  private snapshotOf(graph: AtlasGraph): GraphSnapshot {
    return clone({
      title: graph.title,
      summary: graph.summary,
      status: graph.status,
      root_node_ids: graph.root_node_ids,
      nodes: graph.nodes,
      edges: graph.edges,
    });
  }

  private touchEntity(entity: AtlasNode | AtlasEdge, identity: IdentityContext): void {
    entity.metadata.entity_version += 1;
    entity.metadata.updated_at = this.nextTime();
    entity.metadata.updated_by = { actor_type: "user", actor_id: identity.user_id, display_label: "You" };
  }

  private requireGraph(identity: IdentityContext, graphId: string): GraphRecord {
    this.assertWorkspace(identity);
    const record = this.graphs.get(graphId);
    if (!record || record.graph.metadata.workspace_id !== identity.workspace_id) throw notFound("Graph");
    return record;
  }

  private requireNode(graph: AtlasGraph, nodeId: string): AtlasNode {
    const node = graph.nodes.find((candidate) => candidate.id === nodeId);
    if (!node) throw notFound("Node");
    return node;
  }

  private requireEdge(graph: AtlasGraph, edgeId: string): AtlasEdge {
    const edge = graph.edges.find((candidate) => candidate.id === edgeId);
    if (!edge) throw notFound("Edge");
    return edge;
  }

  private assertReferenceTarget(identity: IdentityContext, reference: SavedReference): void {
    const { resource_type: type, resource_id: id } = reference.target;
    if (reference.reference_type === "external_resource") return;
    if (type === "graph") {
      this.requireGraph(identity, id);
      return;
    }
    if (type === "saved_graph") {
      const saved = this.savedGraphs.get(id);
      if (!saved || saved.metadata.workspace_id !== identity.workspace_id) throw notFound("Saved-reference target");
      return;
    }
    if (type === "node" || type === "edge") {
      const exists = [...this.graphs.values()].some(({ graph }) =>
        graph.metadata.workspace_id === identity.workspace_id &&
        (type === "node" ? graph.nodes.some((node) => node.id === id) : graph.edges.some((edge) => edge.id === id)),
      );
      if (!exists) throw notFound("Saved-reference target");
      return;
    }
    const evidenceExists = [...this.graphs.values()].some(({ graph }) =>
      graph.metadata.workspace_id === identity.workspace_id &&
      [...graph.nodes, ...graph.edges].some((object) => object.provenance.evidence.some((evidence) => evidence.evidence_id === id)),
    );
    if (!evidenceExists) throw notFound("Saved-reference target");
  }

  private assertWorkspace(identity: IdentityContext): void {
    if (identity.workspace_id !== this.workspaceId) {
      throw new DomainError({ statusCode: 403, code: "FORBIDDEN", message: "This workspace is not available to the authenticated identity." });
    }
  }

  private assertVersion(graph: AtlasGraph, baseVersion: number): void {
    if (!Number.isInteger(baseVersion) || baseVersion !== graph.version) throw versionConflict(graph.version);
  }

  private toGraphListItem(graph: AtlasGraph): GraphListItem {
    return {
      id: graph.id,
      title: graph.title,
      summary: graph.summary,
      version: graph.version,
      status: graph.status,
      node_count: graph.nodes.length,
      edge_count: graph.edges.length,
      pending_review_count: graph.nodes.filter((node) => node.provenance.review_state === "proposed").length +
        graph.edges.filter((edge) => edge.provenance.review_state === "proposed").length,
      root_node_ids: [...graph.root_node_ids],
      updated_at: graph.metadata.updated_at,
    };
  }

  private getIdempotent<T>(key: string, fingerprint: string): T | null {
    const cached = this.idempotency.get(key);
    if (!cached) return null;
    if (cached.fingerprint !== fingerprint) throw idempotencyMismatch();
    return clone(cached.result as T);
  }

  private rememberIdempotent<T>(key: string, fingerprint: string, result: T): void {
    this.idempotency.set(key, { fingerprint, result: clone(result) });
  }

  private nextId(prefix: string): string {
    if (this.runtime === "production") return `${prefix}_${randomUUID()}`;
    this.sequence += 1;
    return `${prefix}_demo_${this.sequence}`;
  }

  private nextTime(): string {
    if (this.runtime === "production") return new Date().toISOString();
    this.clockTick += 1;
    return new Date(Date.parse(DEMO_TIME) + this.clockTick * 60_000).toISOString();
  }
}

interface EvidencePassage {
  text: string;
  normalized: string;
  start: number;
  end: number;
}

function firstEvidencePassage(source: string): EvidencePassage {
  const firstNonWhitespace = source.search(/\S/u);
  const start = Math.max(0, firstNonWhitespace);
  const bounded = source.slice(start, Math.min(source.length, start + 800));
  const sentenceEnd = bounded.search(/[.!?](?:\s|$)/u);
  const newlineEnd = bounded.search(/\r?\n/u);
  const candidates = [sentenceEnd >= 0 ? sentenceEnd + 1 : -1, newlineEnd]
    .filter((value) => value > 0);
  const relativeEnd = candidates.length > 0 ? Math.min(...candidates) : bounded.length;
  const text = bounded.slice(0, Math.max(1, relativeEnd));
  const normalized = text.replace(/\s+/gu, " ").trim() || "Initial source observation";
  return { text, normalized, start, end: start + text.length };
}

function productionMetadata(
  workspaceId: string,
  actor: import("../domain/types.js").Actor,
  timestamp: string,
  tags: string[],
): import("../domain/types.js").Metadata {
  return {
    schema_version: "1.0.0",
    entity_version: 1,
    workspace_id: workspaceId,
    created_at: timestamp,
    updated_at: timestamp,
    created_by: actor,
    updated_by: actor,
    sensitivity: "sensitive",
    lifecycle_state: "active",
    tags,
    extensions: {},
  };
}

function productionProvenance(
  epistemicClass: "user_stated" | "ai_extracted",
  storyId: string,
  passage: EvidencePassage | null,
): import("../domain/types.js").Provenance {
  const provenance = makeProvenance({
    epistemicClass,
    reviewState: "accepted",
    band: "directly_stated",
    score: null,
    sourceScope: [storyId],
    evidenceExcerpt: passage?.text,
    rationale: epistemicClass === "ai_extracted"
      ? "Faithful extraction of explicit source wording; no motive or causal claim was added."
      : undefined,
  });
  provenance.generator = epistemicClass === "ai_extracted"
    ? { generator_type: "rule", provider: "human-atlas", model: null, version: "story-compiler.rule-v1", job_id: null }
    : { generator_type: "human", provider: null, model: null, version: "source-entry-v1", job_id: null };
  provenance.confidence.calibration_version = null;
  if (passage && provenance.evidence[0]) {
    provenance.evidence[0].story_id = storyId;
    provenance.evidence[0].revision_id = `revision_${storyId}_1`;
    provenance.evidence[0].start_offset = passage.start;
    provenance.evidence[0].end_offset = passage.end;
    provenance.evidence[0].excerpt_hash = createHash("sha256").update(passage.text, "utf8").digest("hex");
    provenance.evidence[0].directness = "direct";
  }
  return provenance;
}

function editedPatchPayload(
  operation: PatchOperation,
  edited: Record<string, unknown>,
): Record<string, unknown> {
  const allowed = operation.target_type === "node"
    ? new Set(["label", "description", "epistemic_payload", "attributes"])
    : operation.target_type === "edge"
      ? new Set(["label", "weight"])
      : operation.target_type === "graph"
        ? new Set(["title", "summary"])
        : new Set<string>();
  const forbidden = Object.keys(edited).filter((key) => !allowed.has(key));
  if (forbidden.length > 0) {
    throw invalidRequest("Edited patch payload contains protected fields.", forbidden.map((key) => ({
      path: `edited_payload.${key}`,
      message: "IDs, provenance, evidence, generator, and metadata are server-controlled.",
    })));
  }
  const merged = { ...clone(operation.payload), ...clone(edited) };
  if (operation.target_type === "node" && edited.epistemic_payload !== undefined) {
    if (!isRecord(edited.epistemic_payload) || !isRecord(operation.payload.epistemic_payload)) {
      throw invalidRequest("edited_payload.epistemic_payload must be an object.");
    }
    const allowedEpistemic = new Set(["proposition", "polarity", "context"]);
    const protectedKeys = Object.keys(edited.epistemic_payload).filter((key) => !allowedEpistemic.has(key));
    if (protectedKeys.length > 0) {
      throw invalidRequest("Edited epistemic payload contains protected fields.", protectedKeys.map((key) => ({
        path: `edited_payload.epistemic_payload.${key}`,
        message: "This field cannot be changed during patch review.",
      })));
    }
    merged.epistemic_payload = {
      ...clone(operation.payload.epistemic_payload),
      ...clone(edited.epistemic_payload),
    };
  }
  return merged;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ offset }), "utf8").toString("base64url");
}

function decodeCursor(cursor?: string): number {
  if (!cursor) return 0;
  try {
    const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { offset?: unknown };
    if (!Number.isInteger(decoded.offset) || Number(decoded.offset) < 0) throw new Error("invalid");
    return Number(decoded.offset);
  } catch {
    throw invalidRequest("The pagination cursor is invalid.", [{ path: "cursor", message: "Use the opaque cursor returned by the API." }]);
  }
}

function paginate<T>(values: T[], limit: number, cursor?: string): Page<T> {
  const offset = decodeCursor(cursor);
  const boundedLimit = clamp(Math.trunc(limit), 1, 100);
  const items = values.slice(offset, offset + boundedLimit);
  return {
    items,
    next_cursor: offset + boundedLimit < values.length ? encodeCursor(offset + boundedLimit) : null,
    total: values.length,
  };
}

function requiredString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw invalidRequest(`A non-empty ${key} is required.`, [{ path: key, message: "Required non-empty string." }]);
  }
  return value.trim();
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return unique(value.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim()));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedLabel(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 80) {
    throw invalidRequest("Labels must contain between 1 and 80 characters.", [{ path: "label", message: "Maximum length is 80." }]);
  }
  return trimmed;
}

function boundedTitle(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 200) {
    throw invalidRequest("Titles must contain between 1 and 200 characters.", [{ path: "title", message: "Maximum length is 200." }]);
  }
  return trimmed;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function timelineConfidence(temporal: NonNullable<AtlasNode["temporal"]>): "exact" | "high" | "moderate" | "low" | "unknown" {
  if (temporal.precision === "exact" || temporal.precision === "day") return "exact";
  if (temporal.precision === "month") return "high";
  if (temporal.precision === "year" || temporal.precision === "range") return "moderate";
  if (temporal.precision === "relative") return "low";
  return "unknown";
}

function inspectorActions(reviewState: ReviewState, isNode: boolean): InspectorProjection["actions"] {
  const archived = reviewState === "archived";
  return [
    { action: "accept", enabled: reviewState === "proposed", disabled_reason: reviewState === "proposed" ? null : "Object is not proposed." },
    { action: "edit", enabled: !archived, disabled_reason: archived ? "Restore before editing." : null },
    { action: "reject", enabled: reviewState === "proposed", disabled_reason: reviewState === "proposed" ? null : "Only proposals can be rejected." },
    { action: "restore", enabled: archived, disabled_reason: archived ? null : "Object is active." },
    { action: "archive", enabled: !archived, disabled_reason: archived ? "Object is already archived." : null },
    { action: "merge", enabled: isNode && !archived, disabled_reason: isNode ? (archived ? "Restore before merging." : null) : "Only nodes can be merged." },
    { action: "split", enabled: isNode && !archived, disabled_reason: isNode ? (archived ? "Restore before splitting." : null) : "Only nodes can be split." },
    { action: "expand", enabled: isNode && !archived, disabled_reason: isNode ? (archived ? "Restore before expanding." : null) : "Only nodes can be expanded." },
    { action: "show_evidence", enabled: true, disabled_reason: null },
    { action: "report", enabled: true, disabled_reason: null },
  ];
}

function textMatch(query: string, fields: string[]): { score: number; fields: number[] } {
  const matchedFields: number[] = [];
  let score = 0;
  fields.forEach((field, index) => {
    const normalized = field.toLocaleLowerCase();
    if (normalized === query) {
      score += 1;
      matchedFields.push(index);
    } else if (normalized.startsWith(query)) {
      score += 0.8 - index * 0.05;
      matchedFields.push(index);
    } else if (normalized.includes(query)) {
      score += 0.6 - index * 0.05;
      matchedFields.push(index);
    }
  });
  return { score: Math.max(0, Number(score.toFixed(3))), fields: unique(matchedFields) };
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
