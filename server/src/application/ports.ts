import type {
  AtlasJob,
  CommandResult,
  ExpansionRequest,
  GraphCommand,
  CreateGraphInput,
  GraphListItem,
  GraphMetadataView,
  GraphPatch,
  IdentityContext,
  InspectorProjection,
  JobEvent,
  Neighborhood,
  NeighborhoodQuery,
  Page,
  PatchReviewRequest,
  PatchReviewResult,
  SearchResult,
  VersionRecord,
} from "../domain/types.js";

/** Postgres/Drizzle boundary. Every implementation must enforce workspace scope. */
export interface AtlasRepository {
  createGraph(identity: IdentityContext, input: CreateGraphInput, idempotencyKey: string): Promise<GraphMetadataView>;
  listGraphs(identity: IdentityContext, options: { limit: number; cursor?: string }): Promise<Page<GraphListItem>>;
  getGraphMetadata(identity: IdentityContext, graphId: string): Promise<GraphMetadataView>;
  getNeighborhood(identity: IdentityContext, graphId: string, query: NeighborhoodQuery): Promise<Neighborhood>;
  getInspector(identity: IdentityContext, graphId: string, objectId: string): Promise<InspectorProjection>;
  executeCommand(
    identity: IdentityContext,
    graphId: string,
    command: GraphCommand,
    idempotencyKey: string,
  ): Promise<CommandResult>;
  getPatch(identity: IdentityContext, graphId: string, patchId: string): Promise<GraphPatch>;
  reviewPatch(
    identity: IdentityContext,
    graphId: string,
    patchId: string,
    review: PatchReviewRequest,
    idempotencyKey: string,
  ): Promise<PatchReviewResult>;
  listVersions(
    identity: IdentityContext,
    graphId: string,
    options: { limit: number; cursor?: string },
  ): Promise<Page<VersionRecord>>;
  restoreVersion(
    identity: IdentityContext,
    graphId: string,
    input: { restore_id: string; base_graph_version: number; target_version: number },
    idempotencyKey: string,
  ): Promise<CommandResult>;
  search(
    identity: IdentityContext,
    options: { query: string; graphId?: string; resourceTypes?: string[]; limit: number; cursor?: string },
  ): Promise<Page<SearchResult>>;
}

/** Temporal boundary. Workflow state is durable in production and deterministic in demo mode. */
export interface DurableWorkflowEngine {
  startExpansion(identity: IdentityContext, input: ExpansionRequest): Promise<{ job: AtlasJob; patch: GraphPatch }>;
  getJob(identity: IdentityContext, jobId: string): Promise<AtlasJob>;
  getJobEvents(identity: IdentityContext, jobId: string, afterSequence: number): Promise<JobEvent[]>;
}

/** Upstash boundary for rate limits, brief locks, and idempotency response caching. */
export interface EphemeralStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
  /** Atomic fixed-window counter used by distributed rate limits. */
  increment(key: string, ttlSeconds: number): Promise<{ value: number; ttlSeconds: number }>;
}

/** Cloudflare R2/S3 boundary. Canonical graph state never depends on this projection. */
export interface ObjectStore {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

/** Clerk/Auth0 boundary. Provider subject IDs are mapped to internal identities here. */
export interface IdentityProvider {
  authenticate(headers: Record<string, string | string[] | undefined>): Promise<IdentityContext>;
}

/** Provider-neutral Groq/OpenRouter/Gemini gateway. No reasoning traces cross this port. */
export interface ModelGateway {
  compile(input: { jobId: string; manifestId: string; context?: Record<string, unknown> }): Promise<Record<string, unknown>>;
  reason(input: {
    jobId: string;
    graphId: string;
    targetIds: string[];
    context?: Record<string, unknown>;
    question?: string;
  }): Promise<Record<string, unknown>>;
  respond(input: { jobId: string; committedObjectIds: string[]; context?: Record<string, unknown> }): Promise<Record<string, unknown>>;
  expand?(input: { jobId: string; graphId: string; targetIds: string[]; context?: Record<string, unknown> }): Promise<Record<string, unknown>>;
  /**
   * One grounded analysis call with a task-specific system prompt (story → graph, node question,
   * node expansion). Returns the parsed JSON object plus which provider/model produced it.
   */
  complete?(input: CompletionInput): Promise<CompletionResult>;
  checkHealth(): Promise<void>;
}

export interface CompletionInput {
  jobId: string;
  task: "initial_graph" | "question" | "expansion";
  system: string;
  payload: Record<string, unknown>;
  maxOutputTokens?: number;
}
export interface CompletionResult { output: Record<string, unknown>; provider: string; model: string | null }

export type DependencyName = "canonical_store" | "workflow_engine" | "cache" | "object_store" | "identity" | "model_gateway";

export interface DependencyHealthCheck {
  /** A failed critical dependency makes readiness return HTTP 503. */
  critical: boolean;
  check(): Promise<void>;
}

export interface AppDependencies {
  runtimeMode: "demo" | "production";
  atlas: AtlasRepository;
  workflows: DurableWorkflowEngine;
  cache: EphemeralStore;
  objects: ObjectStore;
  identity: IdentityProvider;
  models: ModelGateway;
  health?: Partial<Record<DependencyName, DependencyHealthCheck>>;
  close?: () => Promise<void>;
}
