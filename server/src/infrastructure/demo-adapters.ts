import { idempotencyMismatch, invalidRequest, notFound } from "../domain/errors.js";
import type {
  DurableWorkflowEngine,
  EphemeralStore,
  IdentityProvider,
  ModelGateway,
  ObjectStore,
} from "../application/ports.js";
import type {
  AtlasEdge,
  AtlasJob,
  AtlasNode,
  EdgeType,
  ExpansionRequest,
  GraphPatch,
  IdentityContext,
  JobEvent,
  NodeType,
  PatchOperation,
} from "../domain/types.js";
import { makeMetadata, makeProvenance } from "./demo-data.js";
import { DemoAtlasRepository } from "./demo-repository.js";
import type { OntologyIndex } from "./ontology-index.js";

export class DemoIdentityProvider implements IdentityProvider {
  constructor(
    private readonly defaultUserId = "user_demo",
    private readonly defaultWorkspaceId = "workspace_demo",
  ) {}

  async authenticate(headers: Record<string, string | string[] | undefined>): Promise<IdentityContext> {
    const userId = firstHeader(headers["x-demo-user-id"]) ?? this.defaultUserId;
    const workspaceId = firstHeader(headers["x-workspace-id"]) ?? this.defaultWorkspaceId;
    return {
      user_id: userId,
      workspace_id: workspaceId,
      roles: ["owner"],
      entitlements: ["graph:read", "graph:write", "ai:expand", "export:create"],
    };
  }
}

export class InMemoryEphemeralStore implements EphemeralStore {
  private readonly values = new Map<string, { value: string; expiresAt: number }>();

  async get(key: string): Promise<string | null> {
    const entry = this.values.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.values.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this.values.set(key, { value, expiresAt: Date.now() + Math.max(1, ttlSeconds) * 1000 });
  }

  async delete(key: string): Promise<void> {
    this.values.delete(key);
  }

  async increment(key: string, ttlSeconds: number): Promise<{ value: number; ttlSeconds: number }> {
    const now = Date.now();
    const existing = this.values.get(key);
    const boundedTtl = Math.max(1, Math.floor(ttlSeconds));
    if (!existing || existing.expiresAt <= now) {
      this.values.set(key, { value: "1", expiresAt: now + boundedTtl * 1000 });
      return { value: 1, ttlSeconds: boundedTtl };
    }
    const next = (Number.parseInt(existing.value, 10) || 0) + 1;
    existing.value = String(next);
    return { value: next, ttlSeconds: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)) };
  }
}

export class InMemoryObjectStore implements ObjectStore {
  private readonly objects = new Map<string, Uint8Array>();

  async put(key: string, body: Uint8Array): Promise<void> {
    this.objects.set(key, body.slice());
  }

  async get(key: string): Promise<Uint8Array | null> {
    return this.objects.get(key)?.slice() ?? null;
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
}

export class DeterministicModelGateway implements ModelGateway {
  async compile(input: { jobId: string; manifestId: string }): Promise<Record<string, unknown>> {
    return { fixture: "compiled", job_id: input.jobId, context_manifest_id: input.manifestId };
  }

  async reason(input: {
    jobId: string;
    graphId: string;
    targetIds: string[];
    context?: Record<string, unknown>;
    question?: string;
  }): Promise<Record<string, unknown>> {
    return {
      fixture: "bounded_hypothesis",
      job_id: input.jobId,
      graph_id: input.graphId,
      target_ids: input.targetIds,
      ...(input.question ? { question: input.question } : {}),
    };
  }

  async respond(input: { jobId: string; committedObjectIds: string[] }): Promise<Record<string, unknown>> {
    return { fixture: "grounded_brief", job_id: input.jobId, cited_object_ids: input.committedObjectIds };
  }

  async checkHealth(): Promise<void> {
    // Deterministic in-memory gateway has no external dependency to probe.
  }
}

export class DemoWorkflowEngine implements DurableWorkflowEngine {
  private readonly starts = new Map<string, { fingerprint: string; jobId: string }>();

  constructor(
    private readonly repository: DemoAtlasRepository,
    private readonly models: ModelGateway = new DeterministicModelGateway(),
    private readonly ontologyIndex: OntologyIndex | null = null,
  ) {}

  async startExpansion(identity: IdentityContext, input: ExpansionRequest): Promise<{ job: AtlasJob; patch: GraphPatch }> {
    const fingerprint = stableStringify(input);
    const idempotencyKey = input.idempotency_key ?? `implicit:${input.graph_id}:${fingerprint}`;
    const cacheKey = `${identity.workspace_id}:${idempotencyKey}`;
    const existing = this.starts.get(cacheKey);
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw idempotencyMismatch();
      const job = this.repository.findJob(identity, existing.jobId);
      const patch = await this.repository.getPatch(identity, job.graph_id, job.patch_id);
      return { job, patch };
    }

    const graph = this.repository.assertGraphBaseVersion(identity, input.graph_id, input.base_graph_version);
    const targets = input.target_node_ids.length > 0 ? [...new Set(input.target_node_ids)] : graph.root_node_ids.slice(0, 1);
    for (const targetId of targets) {
      if (!graph.nodes.some((node) => node.id === targetId)) throw notFound("Expansion target node");
    }
    if (input.expansion_type === "question" && (!input.question || input.question.trim().length < 3)) {
      throw invalidRequest("Questions must contain at least three characters.", [{ path: "question", message: "Enter a bounded question." }]);
    }

    const jobId = this.repository.nextDeterministicId("job");
    const patchId = this.repository.nextDeterministicId("patch");
    const manifestId = this.repository.nextDeterministicId("manifest");
    const proposedNodeId = this.repository.nextDeterministicId("node_proposal");
    const proposedEdgeId = this.repository.nextDeterministicId("edge_proposal");
    const primaryTarget = graph.nodes.find((node) => node.id === targets[0])!;
    const layer2Skipped = input.expansion_type === "node_detail" || input.expansion_type === "temporal";
    const compileResult = await this.models.compile({ jobId, manifestId });
    const reasonResult = !layer2Skipped ? await this.models.reason({ jobId, graphId: graph.id, targetIds: targets }) : null;
    const aiOutput = reasonResult || compileResult;
    const node = this.makeProposedNode(identity, input, jobId, proposedNodeId, primaryTarget, aiOutput);
    const edge = this.makeProposedEdge(identity, graph.id, jobId, proposedEdgeId, proposedNodeId, primaryTarget.id, input.expansion_type === "contrast");
    const nodeOperationId = this.repository.nextDeterministicId("operation");
    const edgeOperationId = this.repository.nextDeterministicId("operation");
    const operations: PatchOperation[] = [
      {
        operation_id: nodeOperationId,
        operation_type: "add",
        target_type: "node",
        target_id: null,
        payload: node as unknown as Record<string, unknown>,
        depends_on_operation_ids: [],
        review_requirement: node.node_type === "pattern" || node.node_type === "need_value" ? "individual_required" : "batch_allowed",
      },
      {
        operation_id: edgeOperationId,
        operation_type: "add",
        target_type: "edge",
        target_id: null,
        payload: edge as unknown as Record<string, unknown>,
        depends_on_operation_ids: [nodeOperationId],
        review_requirement: "batch_allowed",
      },
    ];
    const createdAt = this.repository.nextDeterministicTime();
    const patch: GraphPatch = {
      id: patchId,
      graph_id: graph.id,
      base_graph_version: graph.version,
      status: "proposed",
      operations,
      context_manifest_id: manifestId,
      created_at: createdAt,
      generator: {
        generator_type: "model",
        provider: "demo",
        model: "deterministic-3-layer-fixture",
        version: "demo-3-layer-v1",
        job_id: jobId,
      },
    };
    const events = this.makeEvents(layer2Skipped);
    const job: AtlasJob = {
      id: jobId,
      graph_id: graph.id,
      workspace_id: identity.workspace_id,
      job_type: input.expansion_type === "question" ? "question" : input.expansion_type === "initial_graph" ? "initial_graph" : "expansion",
      state: "ready_for_review",
      base_graph_version: graph.version,
      patch_id: patch.id,
      pipeline_version: "demo-3-layer-v1",
      layer_2_skipped: layer2Skipped,
      created_at: events[0]!.occurred_at,
      updated_at: events.at(-1)!.occurred_at,
      events,
      failure: null,
    };
    this.repository.saveProposal(patch, job);
    this.starts.set(cacheKey, { fingerprint, jobId });
    return { job: structuredClone(job), patch: structuredClone(patch) };
  }

  async getJob(identity: IdentityContext, jobId: string): Promise<AtlasJob> {
    return this.repository.findJob(identity, jobId);
  }

  async getJobEvents(identity: IdentityContext, jobId: string, afterSequence: number): Promise<JobEvent[]> {
    const job = this.repository.findJob(identity, jobId);
    return job.events.filter((event) => event.sequence > afterSequence);
  }

  private makeEvents(layer2Skipped: boolean): JobEvent[] {
    const definitions: Array<[JobEvent["stage"], string, number]> = [
      ["queued", "The durable workflow was queued.", 0.05],
      ["policy_check", "Consent, scope, and safety policy checks passed.", 0.14],
      ["compiling", "Layer 1 compiled explicit observations and evidence anchors.", 0.36],
      ...(layer2Skipped ? [] : [["reasoning", "Layer 2 produced a bounded hypothesis set.", 0.58] as [JobEvent["stage"], string, number]]),
      ["assembling", "Deterministic assembly created a proposed graph patch.", 0.74],
      ["validating", "Schema, evidence, ontology, and patch-budget checks passed.", 0.88],
      ["ready_for_review", "The proposal is ready for user review.", 0.92],
    ];
    return definitions.map(([stage, message, progress], index) => ({
      sequence: index + 1,
      stage,
      occurred_at: this.repository.nextDeterministicTime(),
      message,
      progress,
    }));
  }

  private makeProposedNode(
    identity: IdentityContext,
    input: ExpansionRequest,
    jobId: string,
    id: string,
    target: AtlasNode,
    aiOutput?: Record<string, unknown>
  ): AtlasNode {
    const proposal = proposalCopy(input, target);
    if (aiOutput && !aiOutput.fixture) {
      const aiText = extractFirstMeaningfulString(aiOutput);
      if (aiText) {
        proposal.proposition = aiText;
        // Question expansions keep the user's question as the node title;
        // the model answer belongs in the proposition/description body.
        if (input.expansion_type !== "question") {
          proposal.label = truncate(aiText, 80);
        }
      }
    }
    const evidence = target.provenance.evidence[0]?.excerpt;
    const description = truncate(proposal.proposition, 1000);
    return {
      id,
      graph_id: input.graph_id,
      node_type: proposal.nodeType,
      label: proposal.label,
      description,
      epistemic_payload: {
        subject_ref: null,
        proposition: truncate(proposal.proposition, 2000),
        polarity: input.expansion_type === "question" ? "uncertain" : "affirmed",
        context: truncate(`Expansion of ${targetMeaning(target)}`, 1000),
      },
      temporal: null,
      ontology_concept_ids: this.ontologyIndex?.mapQueryToConcepts(proposal.proposition) ?? [],
      attributes: {
        expansion_type: input.expansion_type,
        open_questions: input.expansion_type === "causal" ? ["What evidence would distinguish this from a situational explanation?"] : [],
      },
      provenance: makeProvenance({
        epistemicClass: "ai_inferred",
        reviewState: "proposed",
        band: input.expansion_type === "question" ? "unknown" : "tentative",
        score: input.expansion_type === "question" ? null : 0.52,
        jobId,
        sourceScope: [input.graph_id],
        evidenceExcerpt: evidence ?? undefined,
        rationale: "This bounded demo proposal is grounded in the selected target and requires user review.",
      }),
      metadata: makeMetadata(identity.workspace_id, {
        actor: { actor_type: "ai", actor_id: null, display_label: "Human Atlas" },
        updatedAt: this.repository.nextDeterministicTime(),
        tags: ["proposal", input.expansion_type],
      }),
    };
  }

  private makeProposedEdge(
    identity: IdentityContext,
    graphId: string,
    jobId: string,
    id: string,
    proposedNodeId: string,
    targetNodeId: string,
    contrast: boolean,
  ): AtlasEdge {
    const edgeType: EdgeType = contrast ? "contradicts_or_complicates" : "derived_from";
    return {
      id,
      graph_id: graphId,
      from_node_id: proposedNodeId,
      to_node_id: targetNodeId,
      edge_type: edgeType,
      label: contrast ? "possible counterexample" : "bounded expansion of",
      directed: true,
      weight: 0.55,
      temporal: null,
      provenance: makeProvenance({
        epistemicClass: "ai_inferred",
        reviewState: "proposed",
        band: "tentative",
        score: 0.5,
        jobId,
        sourceScope: [graphId],
        rationale: "The relation only connects the proposal to the explicitly selected target.",
      }),
      metadata: makeMetadata(identity.workspace_id, {
        actor: { actor_type: "ai", actor_id: null, display_label: "Human Atlas" },
        updatedAt: this.repository.nextDeterministicTime(),
        tags: ["proposal"],
      }),
    };
  }
}

function proposalCopy(
  input: ExpansionRequest,
  target: AtlasNode,
): { nodeType: NodeType; label: string; proposition: string } {
  if (input.expansion_type === "question") {
    const question = input.question!.trim();
    return {
      nodeType: "question",
      label: truncate(question.replace(/\?+$/, ""), 80),
      proposition: question.endsWith("?") ? question : `${question}?`,
    };
  }
  const mappings: Record<Exclude<ExpansionRequest["expansion_type"], "question">, { nodeType: NodeType; label: string; proposition: string }> = {
    initial_graph: { nodeType: "experience", label: "Initial bounded observation", proposition: `A grounded observation connected to ${targetMeaning(target)}.` },
    story_append: { nodeType: "experience", label: "Additional story context", proposition: `Additional narrative context may refine ${targetMeaning(target)}.` },
    node_detail: {
      nodeType: "experience",
      label: `Detail: ${truncate(target.label, 70)}`,
      proposition: `A more specific, reviewable detail about ${targetMeaning(target)}.`,
    },
    causal: { nodeType: "pattern", label: "Alternative contributing factor", proposition: `${targetMeaning(target)} may have multiple contributing explanations; this is one tentative alternative, not a causal conclusion.` },
    temporal: { nodeType: "event", label: "Earlier context to place", proposition: `An earlier context may help situate ${targetMeaning(target)} temporally.` },
    pattern: { nodeType: "pattern", label: "Possible recurrence to test", proposition: `${targetMeaning(target)} may recur in a bounded context, subject to counterexample search.` },
    contrast: { nodeType: "experience", label: "Possible counterexample", proposition: `A contrasting experience could narrow or complicate ${targetMeaning(target)}.` },
    need_value: { nodeType: "need_value", label: "Possible underlying value", proposition: `A possible value related to ${targetMeaning(target)} is offered for individual review.` },
    goal_blocker: { nodeType: "strategy", label: "Small next-step strategy", proposition: `A small, user-governed next step could reduce the blocker around ${targetMeaning(target)}.` },
    cross_graph: { nodeType: "concept", label: "Cross-graph link candidate", proposition: `${targetMeaning(target)} may connect to an explicitly authorized graph reference.` },
  };
  return mappings[input.expansion_type];
}

function targetMeaning(target: AtlasNode): string {
  const candidates = [target.description, target.epistemic_payload.proposition, target.label]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));
  return candidates.sort((a, b) => b.length - a.length)[0] ?? target.label;
}

function firstHeader(value: string | string[] | undefined): string | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

export function truncate(value: string, maximum: number): string {
  return value.length <= maximum ? value : `${value.slice(0, maximum - 1).trimEnd()}…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (isRecord(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}

export function extractFirstMeaningfulString(obj: unknown): string | null {
  if (isRecord(obj)) {
    for (const key of ["proposition", "text", "hypothesis", "observation", "summary", "content", "label", "description", "answer", "response", "result"]) {
      if (typeof obj[key] === "string" && (obj[key] as string).length > 5) {
        return obj[key] as string;
      }
    }
    for (const key of Object.keys(obj)) {
      if (key.endsWith("_id") || key === "id" || key === "fixture") continue;
      const res = extractFirstMeaningfulString(obj[key]);
      if (res) return res;
    }
  } else if (Array.isArray(obj)) {
    for (const item of obj) {
      const res = extractFirstMeaningfulString(item);
      if (res) return res;
    }
  }
  return null;
}
