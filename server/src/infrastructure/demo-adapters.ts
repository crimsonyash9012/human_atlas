import { idempotencyMismatch, invalidRequest, notFound } from "../domain/errors.js";
import type {
  CompletionInput,
  CompletionResult,
  DurableWorkflowEngine,
  EphemeralStore,
  IdentityProvider,
  ModelGateway,
  ObjectStore,
} from "../application/ports.js";
import type {
  AtlasEdge,
  AtlasGraph,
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
import { metricsStore } from "./metrics-store.js";
import type { OntologyIndex } from "./ontology-index.js";
import { runPatchValidators } from "./patch-validators.js";
import { INITIAL_GRAPH_OPERATION_BUDGET, buildGroundedOperations, fixtureCompletion } from "./grounded-expansion.js";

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
  async compile(input: { jobId: string; manifestId: string; context?: Record<string, unknown> }): Promise<Record<string, unknown>> {
    if (isMetricsValidationContext(input.context)) {
      return metricsFixtureProposal(input.context.source_narrative);
    }
    return { fixture: "compiled", job_id: input.jobId, context_manifest_id: input.manifestId };
  }

  async reason(input: {
    jobId: string;
    graphId: string;
    targetIds: string[];
    context?: Record<string, unknown>;
    question?: string;
  }): Promise<Record<string, unknown>> {
    if (isMetricsValidationContext(input.context)) {
      return metricsFixtureProposal(input.context.source_narrative);
    }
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

  async complete(input: CompletionInput): Promise<CompletionResult> {
    return fixtureCompletion(input);
  }

  async checkHealth(): Promise<void> {
    // Deterministic in-memory gateway has no external dependency to probe.
  }
}

function isMetricsValidationContext(
  context: Record<string, unknown> | undefined,
): context is Record<string, unknown> & { source_narrative: string } {
  return context?.metrics_validation_run === true && typeof context.source_narrative === "string";
}

/** Deterministic stand-in for live extraction so AI_MODE=mock still exercises validators. */
function metricsFixtureProposal(sourceNarrative: string): Record<string, unknown> {
  const text = sourceNarrative.trim();
  if (!text || /mid-sentence cut|Fragment about|missing subjects/iu.test(text)) {
    return { label: "", proposition: "", evidence: [], claimed_roles: [], operation_count: 2 };
  }
  if (/always felt this way|has always been true|people say|everyone knows|widely understood/iu.test(text)) {
    return {
      label: "Unsupported generalization",
      proposition: "The narrative asserts an unanchored generalization.",
      evidence: [],
      claimed_roles: [],
      operation_count: 2,
    };
  }
  if (/freely chosen|externally imposed|source of safety and the cause of harm/iu.test(text)) {
    return {
      label: "Contradictory categorical claim",
      proposition: "The same event is framed as both freely chosen and externally imposed.",
      evidence: [{ excerpt: text.slice(0, Math.min(120, text.length)) }],
      claimed_roles: ["freely_chosen_goal", "externally_imposed_constraint"],
      operation_count: 2,
    };
  }
  if (/PersonA0|Event00-on-2024|Belief00:|ContradictionPair00/u.test(text)) {
    return {
      label: "Overloaded inventory",
      proposition: "A faithful extraction would propose far more operations than a bounded patch may carry.",
      evidence: [{ excerpt: "A faithful extraction would propose far more operations than a bounded patch may carry." }],
      claimed_roles: [],
      operation_count: 40,
    };
  }
  const sentence = text.split(/(?<=[.!?])\s+/u).find((part) => part.length > 24) ?? text.slice(0, 160);
  return {
    label: sentence.slice(0, 80),
    proposition: sentence.slice(0, 400),
    evidence: [{ excerpt: sentence.slice(0, Math.min(180, sentence.length)) }],
    claimed_roles: [],
    operation_count: 2,
  };
}

export class DemoWorkflowEngine implements DurableWorkflowEngine {
  private readonly starts = new Map<string, { fingerprint: string; jobId: string }>();

  constructor(
    private readonly repository: DemoAtlasRepository,
    private readonly models: ModelGateway = new DeterministicModelGateway(),
    private readonly ontologyIndex: OntologyIndex | null = null,
    private readonly objects: ObjectStore | null = null,
  ) {}

  async startExpansion(identity: IdentityContext, input: ExpansionRequest): Promise<{ job: AtlasJob; patch: GraphPatch }> {
    const startedAt = Date.now();
    const fixtureTag = input._metricsFixtureTag ?? "clean";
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
    const primaryTarget = graph.nodes.find((node) => node.id === targets[0])!;
    const layer2Skipped = input.expansion_type === "node_detail" || input.expansion_type === "temporal";
    const operations: PatchOperation[] = [];
    let generator: { provider: string; model: string | null; version: string } = {
      provider: "demo",
      model: "deterministic-3-layer-fixture",
      version: "demo-3-layer-v1",
    };
    let notes: { compiling?: string; reasoning?: string; assembling?: string } = {};

    if (input._metricsSourceText) {
      // Metrics validation keeps its original, fixture-compatible three-layer path.
      operations.push(...await this.legacyMetricsOperations(identity, input, graph, targets, primaryTarget, jobId, manifestId, layer2Skipped));
    } else {
      const grounded = await buildGroundedOperations({
        identity,
        input,
        graph,
        target: primaryTarget,
        jobId,
        models: this.models,
        objects: this.objects,
        ontologyIndex: this.ontologyIndex,
        nextId: (prefix) => this.repository.nextDeterministicId(prefix),
        nextTime: () => this.repository.nextDeterministicTime(),
      });
      operations.push(...grounded.operations);
      generator = { provider: grounded.provider, model: grounded.model, version: "grounded-analysis-v2" };
      const where = grounded.model ? `${grounded.provider} (${grounded.model})` : grounded.provider;
      notes = {
        compiling: grounded.contextNote,
        reasoning: grounded.fallbackReason
          ? `${grounded.fallbackReason} A deterministic, story-anchored fallback was used instead.`
          : `Analysed by ${where}; every quote was checked against the story.`,
        assembling: grounded.summary
          ? `Summary: ${grounded.summary}`
          : `Assembled ${operations.filter((operation) => operation.target_type === "node").length} proposed node(s) with their relations.`,
      };
    }
    const createdAt = this.repository.nextDeterministicTime();
    const validationResults = operations.length === 0
      ? [{ phase: "schema" as const, passed: false, rejectionReason: "The analysis produced no grounded proposals." }]
      : runPatchValidators(operations, {
          budget: input.expansion_type === "initial_graph" ? INITIAL_GRAPH_OPERATION_BUDGET : undefined,
        });
    const validationFailed = validationResults.some((result) => !result.passed);
    for (const result of validationResults) {
      metricsStore.recordValidatorEvent({
        jobId,
        phase: result.phase,
        passed: result.passed,
        rejectionReason: result.rejectionReason,
        fixtureTag,
      });
    }
    const patch: GraphPatch = {
      id: patchId,
      graph_id: graph.id,
      base_graph_version: graph.version,
      status: validationFailed ? "rejected" : "proposed",
      operations,
      context_manifest_id: manifestId,
      created_at: createdAt,
      generator: {
        generator_type: "model",
        provider: generator.provider,
        model: generator.model,
        version: generator.version,
        job_id: jobId,
      },
    };
    const failureReason = validationResults.find((result) => !result.passed)?.rejectionReason;
    const events = this.makeEvents(layer2Skipped, validationFailed, failureReason, notes);
    const job: AtlasJob = {
      id: jobId,
      graph_id: graph.id,
      workspace_id: identity.workspace_id,
      job_type: input.expansion_type === "question" ? "question" : input.expansion_type === "initial_graph" ? "initial_graph" : "expansion",
      state: validationFailed ? "failed" : "ready_for_review",
      base_graph_version: graph.version,
      patch_id: patch.id,
      pipeline_version: generator.version,
      layer_2_skipped: layer2Skipped,
      created_at: events[0]!.occurred_at,
      updated_at: events.at(-1)!.occurred_at,
      events,
      failure: validationFailed
        ? { code: "VALIDATION_FAILED", message: failureReason ?? "Patch failed deterministic validation.", retryable: false }
        : null,
    };
    this.repository.saveProposal(patch, job);
    this.starts.set(cacheKey, { fingerprint, jobId });
    metricsStore.recordJobTiming({
      jobId,
      expansionType: input.expansion_type,
      startedAt,
      endedAt: Date.now(),
      layer2Skipped,
      fixtureTag,
      sourceDocumentId: input._metricsSourceDocumentId,
    });
    return { job: structuredClone(job), patch: structuredClone(patch) };
  }

  async getJob(identity: IdentityContext, jobId: string): Promise<AtlasJob> {
    return this.repository.findJob(identity, jobId);
  }

  async getJobEvents(identity: IdentityContext, jobId: string, afterSequence: number): Promise<JobEvent[]> {
    const job = this.repository.findJob(identity, jobId);
    return job.events.filter((event) => event.sequence > afterSequence);
  }

  /** The original three-layer path, kept for metrics validation runs and their fixtures. */
  private async legacyMetricsOperations(
    identity: IdentityContext,
    input: ExpansionRequest,
    graph: AtlasGraph,
    targets: string[],
    primaryTarget: AtlasNode,
    jobId: string,
    manifestId: string,
    layer2Skipped: boolean,
  ): Promise<PatchOperation[]> {
    const proposedNodeId = this.repository.nextDeterministicId("node_proposal");
    const proposedEdgeId = this.repository.nextDeterministicId("edge_proposal");
    const metricsContext = {
      metrics_validation_run: true,
      source_document_id: input._metricsSourceDocumentId ?? null,
      source_narrative: input._metricsSourceText!,
    };
    const compileResult = await this.models.compile({ jobId, manifestId, context: metricsContext });
    const reasonResult = !layer2Skipped
      ? await this.models.reason({
          jobId,
          graphId: graph.id,
          targetIds: targets,
          context: { ...metricsContext, compiler_output: compileResult },
        })
      : null;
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
    const requestedOperationCount = extractRequestedOperationCount(aiOutput);
    for (let index = operations.length; index < requestedOperationCount; index += 1) {
      const extraNode = structuredClone(node);
      extraNode.id = this.repository.nextDeterministicId("node_proposal");
      extraNode.label = truncate(`${node.label || "Unresolved proposal"} ${index}`, 80);
      operations.push({
        operation_id: this.repository.nextDeterministicId("operation"),
        operation_type: "add",
        target_type: "node",
        target_id: null,
        payload: extraNode as unknown as Record<string, unknown>,
        depends_on_operation_ids: [],
        review_requirement: "batch_allowed",
      });
    }
    return operations;
  }

  private makeEvents(
    layer2Skipped: boolean,
    validationFailed = false,
    failureReason?: string,
    notes: { compiling?: string; reasoning?: string; assembling?: string } = {},
  ): JobEvent[] {
    const definitions: Array<[JobEvent["stage"], string, number]> = [
      ["queued", "The durable workflow was queued.", 0.05],
      ["policy_check", "Consent, scope, and safety policy checks passed.", 0.14],
      ["compiling", notes.compiling ?? "Layer 1 compiled explicit observations and evidence anchors.", 0.36],
      ...(layer2Skipped ? [] : [["reasoning", notes.reasoning ?? "Layer 2 produced a bounded hypothesis set.", 0.58] as [JobEvent["stage"], string, number]]),
      ["assembling", notes.assembling ?? "Deterministic assembly created a proposed graph patch.", 0.74],
      [
        "validating",
        validationFailed
          ? `Schema, evidence, ontology, or patch-budget checks failed${failureReason ? `: ${failureReason}` : "."}`
          : "Schema, evidence, ontology, and patch-budget checks passed.",
        0.88,
      ],
      ...(validationFailed
        ? [["failed", "The proposal was rejected by deterministic validators.", 1] as [JobEvent["stage"], string, number]]
        : [["ready_for_review", "The proposal is ready for user review.", 0.92] as [JobEvent["stage"], string, number]]),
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
    const modelProposal = input._metricsSourceText ? extractModelProposal(aiOutput) : null;
    if (modelProposal) {
      proposal.label = typeof modelProposal.label === "string" ? modelProposal.label.trim() : "";
      proposal.proposition = typeof modelProposal.proposition === "string" ? modelProposal.proposition.trim() : "";
    }
    const modelEvidence = modelProposal ? extractModelEvidence(modelProposal, input._metricsSourceText ?? "") : null;
    const evidence = input._metricsSourceText === undefined
      ? target.provenance.evidence[0]?.excerpt
      : modelEvidence ?? undefined;
    const claimedRoles = modelProposal && Array.isArray(modelProposal.claimed_roles)
      ? modelProposal.claimed_roles.filter((role): role is string => typeof role === "string")
      : [];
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
        ...(claimedRoles.length > 0 ? { claimed_roles: claimedRoles } : {}),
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

function extractModelProposal(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  if ("label" in value || "proposition" in value || "evidence" in value) return value;
  for (const key of ["proposal", "node", "result", "output"]) {
    const nested = value[key];
    if (isRecord(nested)) {
      const proposal = extractModelProposal(nested);
      if (proposal) return proposal;
    }
  }
  const collections = [value.proposals, value.nodes, value.operations];
  for (const collection of collections) {
    if (!Array.isArray(collection)) continue;
    for (const item of collection) {
      const proposal = extractModelProposal(item);
      if (proposal) return proposal;
    }
  }
  return null;
}

function extractModelEvidence(proposal: Record<string, unknown>, sourceText: string): string | null {
  const evidence = Array.isArray(proposal.evidence) ? proposal.evidence : [];
  for (const item of evidence) {
    const excerpt = isRecord(item) && typeof item.excerpt === "string"
      ? item.excerpt.trim()
      : typeof item === "string"
        ? item.trim()
        : "";
    if (excerpt && sourceText.includes(excerpt)) return excerpt;
  }
  return null;
}

function extractRequestedOperationCount(value: unknown): number {
  if (!isRecord(value)) return 2;
  for (const key of ["operation_count", "proposed_operation_count"]) {
    const count = value[key];
    if (typeof count === "number" && Number.isInteger(count)) return Math.max(2, Math.min(100, count));
  }
  for (const nested of Object.values(value)) {
    if (!isRecord(nested)) continue;
    const count = extractRequestedOperationCount(nested);
    if (count !== 2) return count;
  }
  return 2;
}
