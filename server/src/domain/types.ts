export const NODE_TYPES = [
  "source",
  "person",
  "event",
  "experience",
  "emotion",
  "belief",
  "need_value",
  "goal",
  "behavior",
  "question",
  "pattern",
  "strategy",
  "concept",
] as const;

export type NodeType = (typeof NODE_TYPES)[number];

export const EDGE_TYPES = [
  "mentions",
  "involves",
  "precedes",
  "associated_with",
  "contributes_to",
  "supports",
  "contradicts_or_complicates",
  "expresses",
  "motivated_by",
  "blocks",
  "part_of",
  "similar_to",
  "answers",
  "derived_from",
] as const;

export type EdgeType = (typeof EDGE_TYPES)[number];
export type ReviewState = "proposed" | "accepted" | "edited" | "rejected" | "archived";
export type EpistemicClass =
  | "user_stated"
  | "ai_extracted"
  | "ai_inferred"
  | "user_created"
  | "imported";
export type GraphStatus =
  | "empty"
  | "generating"
  | "review_required"
  | "active"
  | "archived"
  | "deleting"
  | "failed";

export interface Actor {
  actor_type: "user" | "ai" | "system" | "import" | "support";
  actor_id: string | null;
  display_label: string | null;
}

export interface Metadata {
  schema_version: "1.0.0";
  entity_version: number;
  workspace_id: string;
  created_at: string;
  updated_at: string;
  created_by: Actor;
  updated_by: Actor | null;
  sensitivity: "standard" | "sensitive" | "highly_sensitive";
  lifecycle_state: "active" | "archived" | "deleting" | "deleted";
  tags: string[];
  extensions: Record<string, unknown>;
}

export interface Temporal {
  start: string | null;
  end: string | null;
  display_text: string | null;
  precision: "exact" | "day" | "month" | "year" | "range" | "relative" | "unknown";
  timezone: string | null;
  uncertainty_note: string | null;
}

export interface EvidenceReference {
  evidence_id: string;
  story_id: string;
  revision_id: string;
  segment_id: string | null;
  start_offset: number | null;
  end_offset: number | null;
  excerpt_hash: string | null;
  excerpt: string | null;
  role: "supports" | "contradicts" | "qualifies" | "context" | "attribution";
  directness: "direct" | "paraphrased" | "inferred";
  independence_group: string | null;
}

export interface Confidence {
  band: "directly_stated" | "strong" | "moderate" | "tentative" | "contested" | "unknown";
  raw_score: number | null;
  calibration_version: string | null;
  components: {
    directness: number;
    evidence_quality: number;
    evidence_coverage: number;
    attribution_clarity: number;
    entity_resolution: number;
    temporal_clarity: number;
    cross_context_support: number;
    alternative_pressure: number;
    contradiction_pressure: number;
    inference_depth: number;
  };
  epistemic_cap: string | null;
}

export interface Generator {
  generator_type: "human" | "model" | "rule" | "import" | "migration";
  provider: string | null;
  model: string | null;
  version: string;
  job_id: string | null;
}

export interface Provenance {
  epistemic_class: EpistemicClass;
  review_state: ReviewState;
  evidence: EvidenceReference[];
  confidence: Confidence;
  generator: Generator;
  rationale_summary: string | null;
  supersedes_id: string | null;
  source_scope: string[];
}

export interface AtlasNode {
  id: string;
  graph_id: string;
  node_type: NodeType;
  label: string;
  description: string | null;
  epistemic_payload: {
    subject_ref: string | null;
    proposition: string;
    polarity: "affirmed" | "negated" | "uncertain" | "not_applicable";
    context: string | null;
  };
  temporal: Temporal | null;
  ontology_concept_ids: string[];
  attributes: Record<string, unknown>;
  provenance: Provenance;
  metadata: Metadata;
}

export interface AtlasEdge {
  id: string;
  graph_id: string;
  from_node_id: string;
  to_node_id: string;
  edge_type: EdgeType;
  label: string | null;
  directed: boolean;
  weight: number | null;
  temporal: Temporal | null;
  provenance: Provenance;
  metadata: Metadata;
}

export interface AtlasGraph {
  id: string;
  title: string;
  summary: string | null;
  version: number;
  status: GraphStatus;
  root_node_ids: string[];
  nodes: AtlasNode[];
  edges: AtlasEdge[];
  source_story_ids: string[];
  ontology_version: string;
  metadata: Metadata;
}

export interface GraphListItem {
  id: string;
  title: string;
  summary: string | null;
  version: number;
  status: GraphStatus;
  node_count: number;
  edge_count: number;
  pending_review_count: number;
  root_node_ids: string[];
  updated_at: string;
}

export interface CreateGraphInput {
  /** Optional client-generated UUID/string; the repository creates one when absent. */
  graph_id?: string;
  /** Immutable source revision identifier whose bytes are stored by ObjectStore. */
  story_id: string;
  title: string;
  source_text: string;
  source_storage_key: string;
  language_tag: string;
}

export interface GraphMetadataView extends Omit<AtlasGraph, "nodes" | "edges"> {
  counts: {
    nodes: number;
    edges: number;
    proposed: number;
    accepted: number;
    archived: number;
  };
  permitted_actions: string[];
  default_view_state: {
    view_type: "overview";
    focused_node_ids: string[];
    layout_algorithm: string;
    layout_version: string;
  };
}

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
  total: number;
}

export interface NeighborhoodQuery {
  seed_node_ids: string[];
  direction: "in" | "out" | "both";
  max_hops: number;
  limit: number;
  cursor?: string;
  node_types?: NodeType[];
  edge_types?: EdgeType[];
  include_proposed: boolean;
  include_archived: boolean;
}

export interface Neighborhood {
  graph_id: string;
  graph_version: number;
  seed_node_ids: string[];
  nodes: AtlasNode[];
  edges: AtlasEdge[];
  truncated: boolean;
  truncation_reason: "object_budget" | null;
  continuation_cursor: string | null;
  projection: {
    as_of_version: number;
    freshness: "current";
  };
  permitted_actions: string[];
}

export interface TimelineProjection {
  id: string;
  graph_id: string;
  title: string;
  items: Array<{
    id: string;
    node_id: string;
    temporal: Temporal;
    lane: string;
    order_confidence: "exact" | "high" | "moderate" | "low" | "unknown";
    display_priority: number;
  }>;
  as_of_graph_version: number;
  range: Temporal | null;
  metadata: Metadata;
}

export interface TimelinePage {
  timeline: TimelineProjection;
  next_cursor: string | null;
}

export interface OutlineItem {
  id: string;
  node_id: string;
  label: string;
  node_type: NodeType;
  depth: number;
  parent_node_id: string | null;
  review_state: ReviewState;
  confidence_band: Confidence["band"];
}

export interface OutlineProjection {
  graph_id: string;
  graph_version: number;
  title: string;
  items: OutlineItem[];
  truncated: boolean;
  continuation_cursor: string | null;
  projection: { as_of_version: number; freshness: "current" };
}

export interface InspectorProjection {
  target: { resource_type: "node" | "edge"; resource_id: string; graph_id: string; version: number };
  as_of_graph_version: number;
  display: {
    title: string;
    subtitle: string | null;
    description: string | null;
    object_type: string;
    badges: string[];
  };
  provenance: Provenance;
  evidence: EvidenceReference[];
  alternatives: Array<{ resource_type: "node"; resource_id: string; graph_id?: string | null; version?: number | null }>;
  contradictions: Array<{ resource_type: "node"; resource_id: string; graph_id?: string | null; version?: number | null }>;
  connections: Array<{ resource_type: "node" | "edge"; resource_id: string; graph_id?: string | null; version?: number | null }>;
  history: Array<{
    version: number;
    action: string;
    actor: Actor;
    occurred_at: string;
    summary: string | null;
  }>;
  actions: Array<{
    action: "accept" | "edit" | "reject" | "restore" | "archive" | "merge" | "split" | "expand" | "show_evidence" | "report";
    enabled: boolean;
    disabled_reason: string | null;
  }>;
  metadata: Metadata;
}

export const COMMAND_TYPES = [
  "create_node",
  "edit_node",
  "archive_node",
  "restore_node",
  "create_edge",
  "edit_edge",
  "archive_edge",
  "restore_edge",
  "rename_graph",
  "archive_graph",
] as const;

export type CommandType = (typeof COMMAND_TYPES)[number];

export interface GraphCommand {
  command_id: string;
  base_graph_version: number;
  operation_type: CommandType;
  payload: Record<string, unknown>;
  intent?: { source?: string; summary?: string };
}

export interface CommandResult {
  command_id: string;
  committed_graph_version: number;
  changed_objects: Array<{ resource_type: "graph" | "node" | "edge"; resource_id: string; action: string }>;
  invalidated_projections: string[];
  warnings: string[];
}

export type ExpansionType =
  | "initial_graph"
  | "story_append"
  | "node_detail"
  | "causal"
  | "temporal"
  | "pattern"
  | "contrast"
  | "need_value"
  | "goal_blocker"
  | "cross_graph"
  | "question";

export interface ExpansionRequest {
  graph_id: string;
  base_graph_version: number;
  expansion_type: ExpansionType;
  target_node_ids: string[];
  question: string | null;
  idempotency_key?: string;
}

export interface PatchOperation {
  operation_id: string;
  operation_type: "add" | "update" | "archive" | "restore" | "merge" | "split" | "accept" | "edit_accept" | "reject";
  target_type: "node" | "edge" | "graph" | "relationship" | "emotion" | "question";
  target_id: string | null;
  payload: Record<string, unknown>;
  depends_on_operation_ids: string[];
  review_requirement: "batch_allowed" | "individual_required" | "system_only";
}

export interface GraphPatch {
  id: string;
  graph_id: string;
  base_graph_version: number;
  status: "proposed" | "partially_reviewed" | "committed" | "rejected" | "invalidated";
  operations: PatchOperation[];
  context_manifest_id: string;
  created_at: string;
  generator: Generator;
}

export type PatchDecisionType = "accept" | "edit_and_accept" | "reject" | "defer" | "request_more_evidence";

export interface PatchDecision {
  operation_id: string;
  decision: PatchDecisionType;
  edited_payload?: Record<string, unknown>;
  reason?: string;
}

export interface PatchReviewRequest {
  review_id: string;
  base_graph_version: number;
  decisions: PatchDecision[];
}

export interface PatchReviewResult {
  patch: GraphPatch;
  decisions: PatchDecision[];
  committed_graph_version: number;
  applied_operation_ids: string[];
  deferred_operation_ids: string[];
  rejected_operation_ids: string[];
}

export type JobStage =
  | "queued"
  | "policy_check"
  | "compiling"
  | "reasoning"
  | "assembling"
  | "validating"
  | "ready_for_review"
  | "generating_brief"
  | "completed"
  | "failed"
  | "cancelled";

export interface JobEvent {
  sequence: number;
  stage: JobStage;
  occurred_at: string;
  message: string;
  progress: number;
}

export interface AtlasJob {
  id: string;
  graph_id: string;
  workspace_id: string;
  job_type: "initial_graph" | "expansion" | "question";
  state: JobStage;
  base_graph_version: number;
  patch_id: string;
  pipeline_version: string;
  layer_2_skipped: boolean;
  created_at: string;
  updated_at: string;
  events: JobEvent[];
  failure: { code: string; message: string; retryable: boolean } | null;
}

export interface VersionRecord {
  version: number;
  parent_version: number | null;
  action: "initial" | "command" | "patch_review" | "restore";
  summary: string;
  actor: Actor;
  occurred_at: string;
  patch_id: string | null;
  restorable: boolean;
}

export interface SavedGraph {
  id: string;
  graph_id: string;
  graph_version: number;
  title: string;
  description: string | null;
  save_mode: "live_view" | "immutable_snapshot";
  snapshot: AtlasGraph | null;
  view_state: {
    view_type: "overview" | "focus" | "timeline" | "outline";
    viewport: { center_x: number; center_y: number; zoom: number };
    selected_node_id: string | null;
    focused_node_ids: string[];
    collapsed_node_ids: string[];
    filters: {
      node_types: NodeType[];
      review_states: ReviewState[];
      epistemic_classes: EpistemicClass[];
      search_text: string | null;
    };
    positions: Array<{ node_id: string; x: number; y: number; pinned: boolean }>;
    layout_algorithm: string;
    layout_version: string;
  };
  metadata: Metadata;
}

export interface SavedReference {
  id: string;
  target: { resource_type: "graph" | "node" | "edge" | "evidence" | "saved_graph"; resource_id: string; version: number | null };
  reference_type: "bookmark" | "citation" | "evidence" | "cross_graph_link" | "external_resource";
  label: string;
  note: string | null;
  external_url: string | null;
  access_scope: "private" | "shared_package";
  metadata: Metadata;
}

export interface SearchResult {
  resource_type: "graph" | "node" | "edge" | "saved_reference";
  resource_id: string;
  graph_id: string | null;
  title: string;
  excerpt: string | null;
  score: number;
  matched_fields: string[];
  review_state: ReviewState | null;
}

export interface IdentityContext {
  user_id: string;
  workspace_id: string;
  roles: string[];
  entitlements: string[];
}
