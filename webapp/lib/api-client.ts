import { resolveAuthToken } from "./auth-token";
import { demoAtlases } from "./demo-data";
import type {
  AtlasEvidence,
  AtlasGraphEdge,
  AtlasNodeData,
  AtlasSummary,
  AtlasWorkspaceData,
  ConfidenceTier,
  EpistemicState,
  EvidenceRole,
  JobStage,
  NodeType,
  PatchOperation,
} from "./types";

const configuredApiBase = process.env.NEXT_PUBLIC_HUMAN_ATLAS_API_URL?.replace(/\/$/u, "");

type CanonicalReviewState = "proposed" | "accepted" | "edited" | "rejected" | "archived";
type CanonicalEpistemicClass = "user_stated" | "ai_extracted" | "ai_inferred" | "user_created" | "imported";
type CanonicalConfidenceBand = "directly_stated" | "strong" | "moderate" | "tentative" | "contested" | "unknown";

interface GraphListResponse {
  items: Array<{
    id: string;
    title: string;
    summary: string | null;
    status: string;
    node_count: number;
    pending_review_count: number;
    updated_at: string;
    source_count?: number;
  }>;
}

export interface GraphMetadataResponse {
  id: string;
  title: string;
  summary: string | null;
  version: number;
  status: string;
  root_node_ids: string[];
  source_story_ids: string[];
  metadata?: {
    updated_at?: string;
  };
  counts?: {
    nodes: number;
    edges: number;
    proposed: number;
    accepted: number;
    archived: number;
  };
}

interface CanonicalEvidenceReference {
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

interface CanonicalNode {
  id: string;
  node_type: NodeType;
  label: string;
  description: string | null;
  epistemic_payload?: {
    context?: string | null;
    proposition?: string;
  };
  temporal?: {
    display_text?: string | null;
  } | null;
  provenance: {
    epistemic_class: CanonicalEpistemicClass;
    review_state: CanonicalReviewState;
    evidence: CanonicalEvidenceReference[];
    confidence: {
      band: CanonicalConfidenceBand;
    };
    rationale_summary: string | null;
    generator?: {
      generator_type?: "human" | "model" | "rule" | "import" | "migration";
      provider?: string | null;
      model?: string | null;
      version?: string;
    };
  };
}

interface CanonicalEdge {
  id: string;
  from_node_id: string;
  to_node_id: string;
  edge_type: string;
  label: string | null;
  provenance: {
    review_state: CanonicalReviewState;
    confidence?: {
      band?: CanonicalConfidenceBand;
    };
  };
}

interface NeighborhoodResponse {
  graph_version: number;
  nodes: CanonicalNode[];
  edges: CanonicalEdge[];
}

interface CreateAtlasResponse {
  graph: GraphMetadataResponse;
  initial_expansion?: {
    job: {
      id: string;
      state: string;
      graph_id: string;
      patch_id: string;
    };
    links: {
      job: string;
      events: string;
      patch: string;
    };
  };
}

export interface CreateAtlasInput {
  title: string;
  sourceText: string;
  draftId?: string | null;
  idempotencyKey: string;
  signal?: AbortSignal;
}

export interface CreateAtlasResult {
  graph: GraphMetadataResponse;
  initialExpansion?: CreateAtlasResponse["initial_expansion"];
}

export async function listAtlases(): Promise<AtlasSummary[]> {
  if (!configuredApiBase) return demoAtlases;
  const payload = await atlasFetch<Partial<GraphListResponse>>("/v1/graphs");
  if (!Array.isArray(payload.items)) {
    throw new Error("Atlas API returned an invalid graph list.");
  }
  return payload.items.map((graph) => ({
    id: graph.id,
    title: graph.title,
    subtitle: graph.summary ?? "No summary yet",
    updatedAt: formatUpdatedAt(graph.updated_at),
    status: graph.status === "archived" ? "archived" : graph.status === "failed" ? "failed" : ["generating", "deleting"].includes(graph.status) ? "processing" : "active",
    nodeCount: graph.node_count,
    sourceCount: graph.source_count ?? 0,
    openQuestions: graph.pending_review_count,
  }));
}

export async function createAtlas(input: CreateAtlasInput): Promise<CreateAtlasResult> {
  if (!configuredApiBase) {
    throw new Error("Set NEXT_PUBLIC_HUMAN_ATLAS_API_URL before creating real atlases.");
  }
  const payload = await atlasFetch<CreateAtlasResponse>("/v1/graphs", {
    method: "POST",
    signal: input.signal,
    headers: {
      "content-type": "application/json",
      "idempotency-key": input.idempotencyKey,
    },
    body: JSON.stringify({
      title: input.title.trim() || "Untitled atlas",
      source_text: input.sourceText,
      draft_id: input.draftId || undefined,
      language_tag: "en",
      start_initial_expansion: true,
    }),
  });
  if (!payload.graph?.id) throw new Error("Atlas API returned an invalid create response.");
  return { graph: payload.graph, initialExpansion: payload.initial_expansion };
}

/**
 * The API caps one neighbourhood request at two hops, but an AI-built map can be deeper. Walk
 * outward from the roots until no new nodes appear so every node of the map is shown.
 */
async function loadWholeNeighborhood(encodedId: string, search: URLSearchParams, roots: string[]): Promise<NeighborhoodResponse> {
  const first = await atlasFetch<NeighborhoodResponse>(`/v1/graphs/${encodedId}/neighborhood?${search.toString()}`);
  const nodes = new Map(first.nodes.map((node) => [node.id, node]));
  const edges = new Map(first.edges.map((edge) => [edge.id, edge]));
  const expanded = new Set(roots);
  for (let round = 0; round < 6 && nodes.size < 400; round += 1) {
    const frontier = [...nodes.keys()].filter((id) => !expanded.has(id)).slice(0, 40);
    if (frontier.length === 0) break;
    frontier.forEach((id) => expanded.add(id));
    const next = new URLSearchParams(search);
    next.set("seed_node_ids", frontier.join(","));
    const page = await atlasFetch<NeighborhoodResponse>(`/v1/graphs/${encodedId}/neighborhood?${next.toString()}`);
    page.nodes.forEach((node) => nodes.set(node.id, node));
    page.edges.forEach((edge) => edges.set(edge.id, edge));
  }
  return { ...first, nodes: [...nodes.values()], edges: [...edges.values()] };
}

export async function getAtlasWorkspace(atlasId: string): Promise<AtlasWorkspaceData> {
  if (!configuredApiBase) {
    throw new Error("A configured Human Atlas API is required to load canonical atlas data.");
  }
  const encodedId = encodeURIComponent(atlasId);
  const metadata = await atlasFetch<GraphMetadataResponse>(`/v1/graphs/${encodedId}`);
  const search = new URLSearchParams({
    direction: "both",
    max_hops: "2",
    limit: "100",
    include_proposed: "true",
    include_archived: "false",
  });
  if (metadata.root_node_ids.length > 0) {
    search.set("seed_node_ids", metadata.root_node_ids.join(","));
  }
  const neighborhood = await loadWholeNeighborhood(encodedId, search, metadata.root_node_ids);
  const connectionCounts = countConnections(neighborhood.nodes, neighborhood.edges);
  const nodes = neighborhood.nodes.map((node) => mapNode(node, connectionCounts.get(node.id) ?? 0));
  const edges = neighborhood.edges.map(mapEdge);
  const questionCount = nodes.filter((node) => node.type === "question" && node.epistemic !== "archived").length;
  const sourceCount = nodes.filter((node) => node.type === "source").length || metadata.source_story_ids.length;
  return {
    id: metadata.id,
    title: metadata.title,
    summary: metadata.summary ?? "No summary yet",
    version: neighborhood.graph_version || metadata.version,
    status: mapGraphStatus(metadata.status),
    rootNodeIds: metadata.root_node_ids,
    nodes,
    edges,
    counts: {
      nodes: metadata.counts?.nodes ?? nodes.length,
      edges: metadata.counts?.edges ?? edges.length,
      proposed: metadata.counts?.proposed ?? nodes.filter((node) => node.proposed).length,
      accepted: metadata.counts?.accepted ?? nodes.filter((node) => !node.proposed && node.epistemic !== "archived").length,
      archived: metadata.counts?.archived ?? nodes.filter((node) => node.epistemic === "archived").length,
      sources: sourceCount,
      openQuestions: questionCount,
    },
    updatedAt: formatUpdatedAt(metadata.metadata?.updated_at ?? new Date().toISOString()),
  };
}

export function apiMode() {
  return configuredApiBase ? "configured" : "deterministic-demo";
}

export type PatchReviewDecision = "accept" | "edit_and_accept" | "reject" | "defer" | "request_more_evidence";

export interface ReviewAtlasPatchInput {
  reviewId: string;
  baseGraphVersion: number;
  decisions: Array<{
    operationId: string;
    decision: PatchReviewDecision;
    reason?: string;
  }>;
  idempotencyKey: string;
}

export interface ReviewAtlasPatchResult {
  committedGraphVersion: number;
  appliedOperationIds: string[];
  deferredOperationIds: string[];
  rejectedOperationIds: string[];
}

export async function deleteAtlas(atlasId: string, baseGraphVersion: number): Promise<void> {
  const encodedId = encodeURIComponent(atlasId);
  await atlasFetch(`/v1/graphs/${encodedId}/commands`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": `delete-atlas-${atlasId}-${Date.now()}`,
    },
    body: JSON.stringify({
      command_id: `cmd_delete_${atlasId}_${Date.now()}`,
      base_graph_version: baseGraphVersion,
      operation_type: "delete_graph",
      payload: {},
    }),
  });
}

export async function editNodeLabel(
  atlasId: string,
  nodeId: string,
  label: string,
  baseGraphVersion: number,
): Promise<{ committedGraphVersion: number }> {
  const encodedId = encodeURIComponent(atlasId);
  const commandId = `cmd_edit_node_${nodeId}_${Date.now()}`;
  const payload = await atlasFetch<{ committed_graph_version: number }>(`/v1/graphs/${encodedId}/commands`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": commandId,
    },
    body: JSON.stringify({
      command_id: commandId,
      base_graph_version: baseGraphVersion,
      operation_type: "edit_node",
      payload: {
        node_id: nodeId,
        label,
      },
    }),
  });
  return { committedGraphVersion: payload.committed_graph_version };
}

export async function reviewAtlasPatch(
  atlasId: string,
  patchId: string,
  input: ReviewAtlasPatchInput,
): Promise<ReviewAtlasPatchResult> {
  const encodedGraphId = encodeURIComponent(atlasId);
  const encodedPatchId = encodeURIComponent(patchId);
  const payload = await atlasFetch<{
    committed_graph_version: number;
    applied_operation_ids: string[];
    deferred_operation_ids: string[];
    rejected_operation_ids: string[];
  }>(`/v1/graphs/${encodedGraphId}/patches/${encodedPatchId}/reviews`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": input.idempotencyKey,
    },
    body: JSON.stringify({
      review_id: input.reviewId,
      base_graph_version: input.baseGraphVersion,
      decisions: input.decisions.map((decision) => ({
        operation_id: decision.operationId,
        decision: decision.decision,
        reason: decision.reason,
      })),
    }),
  });
  return {
    committedGraphVersion: payload.committed_graph_version,
    appliedOperationIds: payload.applied_operation_ids,
    deferredOperationIds: payload.deferred_operation_ids,
    rejectedOperationIds: payload.rejected_operation_ids,
  };
}

export type GraphExpansionType =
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

export interface StartGraphWorkflowInput {
  baseGraphVersion: number;
  expansionType: GraphExpansionType;
  targetNodeIds: string[];
  question?: string | null;
  idempotencyKey: string;
  signal?: AbortSignal;
}

export interface StartGraphWorkflowResult {
  jobId: string;
  jobState: string;
  patchId: string;
  baseGraphVersion: number;
  graphId: string;
}

export interface RemoteJobEvent {
  sequence: number;
  stage: JobStage;
  message: string;
  progress: number;
}

export interface RemoteGraphPatch {
  id: string;
  graphId: string;
  baseGraphVersion: number;
  operations: PatchOperation[];
}

interface WorkflowStartResponse {
  job: {
    id: string;
    state: string;
    graph_id: string;
    patch_id: string;
  };
  patch: {
    id: string;
    base_graph_version: number;
  };
}

interface CanonicalPatchResponse {
  id: string;
  graph_id: string;
  base_graph_version: number;
  operations: Array<{
    operation_id: string;
    operation_type: string;
    target_type: string;
    payload: Record<string, unknown>;
    depends_on_operation_ids: string[];
    review_requirement: "batch_allowed" | "individual_required" | "system_only";
  }>;
}

const JOB_STAGES = new Set<JobStage>([
  "queued",
  "policy_check",
  "compiling",
  "reasoning",
  "assembling",
  "validating",
  "ready_for_review",
  "generating_brief",
  "completed",
  "failed",
  "cancelled",
]);

/**
 * Suggestion chips map to a specific expansion of the selected node. Anything the person types
 * is sent to the model as a question, verbatim, so their words always reach the analysis.
 */
export const SUGGESTED_COMMANDS: ReadonlyArray<{ label: string; command: string; expansionType: GraphExpansionType }> = [
  { label: "Why might this be?", command: "Why might this be happening?", expansionType: "causal" },
  { label: "Underlying need", command: "What need or value is underneath this?", expansionType: "need_value" },
  { label: "Find a pattern", command: "Is this part of a recurring pattern?", expansionType: "pattern" },
  { label: "Another reading", command: "What in my story complicates this?", expansionType: "contrast" },
  { label: "More detail", command: "Add more detail from my story", expansionType: "node_detail" },
  { label: "Next step", command: "What small next step could help?", expansionType: "goal_blocker" },
];

export function inferExpansionFromCommand(command: string): {
  expansionType: GraphExpansionType;
  question?: string;
} {
  const trimmed = command.trim();
  const suggestion = SUGGESTED_COMMANDS.find((item) => item.command === trimmed);
  if (suggestion) return { expansionType: suggestion.expansionType };
  return { expansionType: "question", question: trimmed };
}

export async function startGraphWorkflow(
  atlasId: string,
  input: StartGraphWorkflowInput,
): Promise<StartGraphWorkflowResult> {
  const encodedId = encodeURIComponent(atlasId);
  const isQuestion = input.expansionType === "question";
  const path = isQuestion
    ? `/v1/graphs/${encodedId}/questions`
    : `/v1/graphs/${encodedId}/expansions`;
  const payload = await atlasFetch<WorkflowStartResponse>(path, {
    method: "POST",
    signal: input.signal,
    headers: {
      "content-type": "application/json",
      "idempotency-key": input.idempotencyKey,
    },
    body: JSON.stringify(
      isQuestion
        ? {
            base_graph_version: input.baseGraphVersion,
            target_node_ids: input.targetNodeIds,
            question: input.question ?? "",
          }
        : {
            base_graph_version: input.baseGraphVersion,
            expansion_type: input.expansionType,
            target_node_ids: input.targetNodeIds,
            question: input.question ?? undefined,
          },
    ),
  });
  if (!payload.job?.id || !payload.patch?.id) {
    throw new Error("Atlas API returned an invalid workflow response.");
  }
  return {
    jobId: payload.job.id,
    jobState: payload.job.state,
    patchId: payload.patch.id,
    baseGraphVersion: payload.patch.base_graph_version,
    graphId: payload.job.graph_id,
  };
}

export async function getAtlasPatchForReview(atlasId: string, patchId: string): Promise<RemoteGraphPatch> {
  const encodedGraphId = encodeURIComponent(atlasId);
  const encodedPatchId = encodeURIComponent(patchId);
  const payload = await atlasFetch<CanonicalPatchResponse>(
    `/v1/graphs/${encodedGraphId}/patches/${encodedPatchId}`,
  );
  return {
    id: payload.id,
    graphId: payload.graph_id,
    baseGraphVersion: payload.base_graph_version,
    operations: payload.operations.map(mapCanonicalPatchOperation),
  };
}

export async function streamJobEvents(
  jobId: string,
  onEvent: (event: RemoteJobEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!configuredApiBase) throw new Error("Human Atlas API URL is not configured.");

  // Prefer JSON — jobs often complete synchronously and JSON keeps CORS on the normal Fastify path.
  try {
    const payload = await atlasFetch<{
      items?: Array<{ sequence?: number; stage?: string; message?: string; progress?: number }>;
    }>(`/v1/jobs/${encodeURIComponent(jobId)}/events?format=json`, { signal });
    for (const item of payload.items ?? []) {
      const stage = item.stage ? parseJobStage(item.stage) : null;
      if (!stage) continue;
      onEvent({
        sequence: item.sequence ?? 0,
        stage,
        message: item.message ?? "",
        progress: item.progress ?? 0,
      });
    }
    return;
  } catch (error) {
    if (signal?.aborted) throw error;
    // Fall through to SSE for servers that only expose the stream form.
  }

  const headers = new Headers({ accept: "text/event-stream" });
  const token = await resolveAuthToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${configuredApiBase}/v1/jobs/${encodeURIComponent(jobId)}/events`, {
      credentials: "include",
      headers,
      signal,
    });
  } catch {
    throw new Error(atlasUnavailableMessage());
  }
  if (!response.ok) throw new Error(await atlasErrorMessage(response));
  if (!response.body) throw new Error("Atlas API returned an empty job event stream.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parsed = parseSseBuffer(buffer);
    buffer = parsed.rest;
    for (const frame of parsed.frames) {
      if (!frame.data) continue;
      const payload = JSON.parse(frame.data) as {
        sequence?: number;
        stage?: string;
        message?: string;
        progress?: number;
      };
      const stage = payload.stage ? parseJobStage(payload.stage) : parseJobStage(frame.event);
      if (!stage) continue;
      onEvent({
        sequence: payload.sequence ?? 0,
        stage,
        message: payload.message ?? "",
        progress: payload.progress ?? 0,
      });
    }
  }
}

function parseJobStage(value: string): JobStage | null {
  return JOB_STAGES.has(value as JobStage) ? (value as JobStage) : null;
}

function parseSseBuffer(buffer: string) {
  const frames: Array<{ event: string; data: string }> = [];
  const chunks = buffer.split("\n\n");
  const rest = chunks.pop() ?? "";
  for (const chunk of chunks) {
    if (!chunk.trim()) continue;
    let event = "message";
    let data = "";
    for (const line of chunk.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data += (data ? "\n" : "") + line.slice(5).trim();
    }
    frames.push({ event, data });
  }
  return { frames, rest };
}

function mapCanonicalPatchOperation(operation: CanonicalPatchResponse["operations"][number]): PatchOperation {
  const payload = operation.payload;
  const dependsOn = operation.depends_on_operation_ids.length > 0 ? operation.depends_on_operation_ids : undefined;
  const risk = operation.review_requirement === "individual_required" ? "individual-review" : "low";
  if (operation.target_type === "edge") {
    return {
      id: operation.operation_id,
      category: payload.edge_type === "contradicts_or_complicates" ? "Contradiction" : "Observation",
      title: String(payload.label ?? "Proposed connection"),
      detail: readPayloadText(payload, "rationale_summary", "label", "Proposed graph connection."),
      evidenceIds: evidenceIdsFromPayload(payload),
      dependsOn,
      risk,
      decision: "pending",
    };
  }

  const nodeType = String(payload.node_type ?? "");
  const epistemicPayload = payload.epistemic_payload as { proposition?: string; context?: string } | undefined;
  const provenance = payload.provenance as { confidence?: { band?: CanonicalConfidenceBand }; evidence?: Array<{ excerpt?: string }> } | undefined;
  const attributes = (payload.attributes ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
  return {
    id: operation.operation_id,
    category: patchCategoryForNodeType(nodeType, payload),
    title: String(payload.label ?? "Proposed change").replace(/^\w/u, (char) => char.toUpperCase()),
    detail: readPayloadText(payload, "description", "proposition") || epistemicPayload?.proposition || "Proposed graph change.",
    nodeType: nodeType || undefined,
    question: text(attributes.source_question),
    alternative: text(attributes.alternative_reading),
    followUp: text(attributes.follow_up_question),
    quotes: (provenance?.evidence ?? []).map((item) => item.excerpt?.trim() ?? "").filter(Boolean),
    confidence: provenance?.confidence?.band ? mapConfidence(provenance.confidence.band) : undefined,
    evidenceIds: evidenceIdsFromPayload(payload),
    dependsOn,
    risk,
    decision: "pending",
  };
}

function patchCategoryForNodeType(nodeType: string, payload: Record<string, unknown>): PatchOperation["category"] {
  if (nodeType === "question") return "Question";
  if (nodeType === "belief") return "Interpretation";
  if (nodeType === "pattern" || nodeType === "need_value" || nodeType === "concept") return "Alternative";
  const attributes = payload.attributes as { expansion_type?: string } | undefined;
  if (attributes?.expansion_type === "contrast") return "Contradiction";
  if (attributes?.expansion_type === "question") return "Question";
  return "Observation";
}

function evidenceIdsFromPayload(payload: Record<string, unknown>): string[] {
  const provenance = payload.provenance as { evidence?: Array<{ evidence_id?: string }> } | undefined;
  return provenance?.evidence?.map((item) => item.evidence_id).filter((id): id is string => Boolean(id)) ?? [];
}

function readPayloadText(payload: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  const epistemicPayload = payload.epistemic_payload as { proposition?: string } | undefined;
  return epistemicPayload?.proposition ?? "";
}

async function atlasFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!configuredApiBase) throw new Error("Human Atlas API URL is not configured.");
  const headers = new Headers(init.headers);
  if (!headers.has("accept")) headers.set("accept", "application/json");
  if (!headers.has("authorization")) {
    const token = await resolveAuthToken();
    if (token) headers.set("authorization", `Bearer ${token}`);
  }
  let response: Response;
  try {
    response = await fetch(`${configuredApiBase}${path}`, {
      ...init,
      credentials: "include",
      headers,
    });
  } catch {
    throw new Error(atlasUnavailableMessage());
  }
  if (!response.ok) throw new Error(await atlasErrorMessage(response));
  return response.json() as Promise<T>;
}

function atlasUnavailableMessage(): string {
  if (configuredApiBase && /(^https?:\/\/)?(127\.0\.0\.1|localhost)(:\d+)?/u.test(configuredApiBase)) {
    return `The Human Atlas API is not reachable at ${configuredApiBase}. Start the API server or unset NEXT_PUBLIC_HUMAN_ATLAS_API_URL to use demo data.`;
  }
  return `The Human Atlas API is not reachable at ${configuredApiBase}.`;
}

async function atlasErrorMessage(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { error?: { message?: string; code?: string } };
    const message = payload.error?.message;
    const code = payload.error?.code;
    if (message && code) return `${message} (${code})`;
    if (message) return message;
  } catch {
    // Use the generic status message below.
  }
  return `Atlas API returned ${response.status}`;
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
}

function mapGraphStatus(status: string): AtlasSummary["status"] {
  if (status === "archived") return "archived";
  if (status === "failed") return "failed";
  if (["generating", "deleting", "empty"].includes(status)) return "processing";
  return "active";
}

function countConnections(nodes: CanonicalNode[], edges: CanonicalEdge[]): Map<string, number> {
  const counts = new Map(nodes.map((node) => [node.id, 0]));
  for (const edge of edges) {
    counts.set(edge.from_node_id, (counts.get(edge.from_node_id) ?? 0) + 1);
    counts.set(edge.to_node_id, (counts.get(edge.to_node_id) ?? 0) + 1);
  }
  return counts;
}

function mapNode(node: CanonicalNode, connectionCount: number): AtlasNodeData {
  const confidence = mapConfidence(node.provenance.confidence.band);
  const generator = node.provenance.generator;
  const description = preferLongerText(node.description, node.epistemic_payload?.proposition) ?? "";
  return {
    id: node.id,
    type: node.node_type,
    label: node.label,
    description,
    context: node.epistemic_payload?.context ?? undefined,
    time: node.temporal?.display_text ?? undefined,
    epistemic: mapEpistemic(node.provenance.epistemic_class, node.provenance.review_state),
    confidence,
    evidence: node.provenance.evidence.map(mapEvidence),
    connectionCount,
    rationale: node.provenance.rationale_summary ?? undefined,
    generator: generator?.generator_type
      ? {
          type: generator.generator_type === "model" ? "model" : generator.generator_type === "rule" ? "rule" : "user",
          provider: generator.provider ?? "Human Atlas",
          modelAlias: generator.model ?? undefined,
          promptVersion: generator.version,
        }
      : undefined,
    proposed: node.provenance.review_state === "proposed",
  };
}

function mapEvidence(evidence: CanonicalEvidenceReference): AtlasEvidence {
  return {
    id: evidence.evidence_id,
    sourceTitle: evidence.story_id,
    revision: evidence.revision_id,
    date: "Source revision",
    excerpt: evidence.excerpt ?? "",
    start: evidence.start_offset ?? 0,
    end: evidence.end_offset ?? evidence.start_offset ?? 0,
    role: mapEvidenceRole(evidence.role),
    directness: evidence.directness === "direct" ? "direct" : "indirect",
    independenceGroup: evidence.independence_group ?? "source",
  };
}

function mapEdge(edge: CanonicalEdge): AtlasGraphEdge {
  return {
    id: edge.id,
    source: edge.from_node_id,
    target: edge.to_node_id,
    label: edge.label ?? edge.edge_type.replaceAll("_", " "),
    status: edge.provenance.review_state === "proposed"
      ? "proposed"
      : edge.provenance.confidence?.band === "contested" || edge.edge_type === "contradicts_or_complicates"
        ? "contested"
        : "accepted",
  };
}

function mapEpistemic(epistemicClass: CanonicalEpistemicClass, reviewState: CanonicalReviewState): EpistemicState {
  if (reviewState === "archived" || reviewState === "rejected") return "archived";
  if (reviewState === "edited") return "edited";
  if (reviewState === "proposed") return "hypothesis";
  if (epistemicClass === "user_stated") return "stated";
  if (epistemicClass === "user_created") return "confirmed";
  if (epistemicClass === "ai_extracted" || epistemicClass === "imported") return "extracted";
  return "hypothesis";
}

function mapConfidence(band: CanonicalConfidenceBand): ConfidenceTier | undefined {
  if (band === "directly_stated" || band === "strong") return "strong";
  if (band === "contested") return "mixed";
  if (band === "moderate" || band === "tentative" || band === "unknown") return "limited";
  return undefined;
}

function mapEvidenceRole(role: CanonicalEvidenceReference["role"]): EvidenceRole {
  if (role === "supports") return "support";
  if (role === "contradicts") return "contradiction";
  if (role === "qualifies") return "qualification";
  return role;
}

function preferLongerText(...values: Array<string | null | undefined>): string | undefined {
  const candidates = values
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));
  if (candidates.length === 0) return undefined;
  return candidates.sort((a, b) => b.length - a.length)[0];
}
