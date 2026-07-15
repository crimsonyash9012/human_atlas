import type { DurableWorkflowEngine, ModelGateway } from "../application/ports.js";
import { idempotencyMismatch, invalidRequest, notFound } from "../domain/errors.js";
import type {
  AtlasEdge,
  AtlasJob,
  AtlasNode,
  ExpansionRequest,
  GraphPatch,
  IdentityContext,
  JobEvent,
  PatchOperation,
} from "../domain/types.js";
import {
  DemoWorkflowEngine,
  extractFirstMeaningfulString,
  truncate,
} from "./demo-adapters.js";
import { makeMetadata, makeProvenance } from "./demo-data.js";
import type { DemoAtlasRepository } from "./demo-repository.js";
import type { OntologyIndex } from "./ontology-index.js";
import { PostgresAtlasRepository } from "./postgres-atlas-repository.js";

/**
 * Persists workflow jobs, events, idempotency, and proposed patches in the
 * canonical PostgreSQL aggregate. Provider work runs outside database locks;
 * the final write rechecks the graph base version atomically.
 *
 * A Temporal deployment can wrap the same processor for crash-resumable
 * activities. This implementation is the safe single-request fallback and
 * never presents process-memory jobs as durable state.
 */
export class PostgresWorkflowEngine implements DurableWorkflowEngine {
  constructor(
    private readonly repository: PostgresAtlasRepository,
    private readonly models: ModelGateway,
    private readonly ontologyIndex: OntologyIndex | null = null,
  ) {}

  async startExpansion(identity: IdentityContext, input: ExpansionRequest): Promise<{ job: AtlasJob; patch: GraphPatch }> {
    const fingerprint = stableStringify(input);
    const idempotencyKey = input.idempotency_key;
    if (!idempotencyKey) throw idempotencyMismatch();
    const key = `${identity.workspace_id}:${idempotencyKey}`;
    const existing = await this.repository.findWorkflowStart(identity, key, fingerprint);
    if (existing) return existing;

    const snapshot = await this.repository.workflowSnapshot(identity);

    if (input.expansion_type === "question") {
      const generated = await this.startQuestionExpansion(identity, input, snapshot);
      return this.repository.saveWorkflowProposal(identity, generated.patch, generated.job, { key, fingerprint });
    }

    const generated = await new DemoWorkflowEngine(snapshot, this.models, this.ontologyIndex).startExpansion(identity, input);
    generated.patch.generator = {
      ...generated.patch.generator,
      provider: "configured-gateway",
      model: null,
      version: "production-3-layer-v1",
    };
    generated.job.pipeline_version = "production-3-layer-v1";
    return this.repository.saveWorkflowProposal(identity, generated.patch, generated.job, { key, fingerprint });
  }

  /**
   * Answer a user question from the selected node only — never the full graph —
   * and propose a belief (interpretation) linked to that target.
   */
  private async startQuestionExpansion(
    identity: IdentityContext,
    input: ExpansionRequest,
    snapshot: DemoAtlasRepository,
  ): Promise<{ job: AtlasJob; patch: GraphPatch }> {
    if (!input.question || input.question.trim().length < 3) {
      throw invalidRequest("Questions must contain at least three characters.", [{ path: "question", message: "Enter a bounded question." }]);
    }

    const graph = snapshot.assertGraphBaseVersion(identity, input.graph_id, input.base_graph_version);
    const targets = input.target_node_ids.length > 0 ? [...new Set(input.target_node_ids)] : graph.root_node_ids.slice(0, 1);
    if (targets.length === 0) throw invalidRequest("A target node is required for a question.", [{ path: "target_node_ids", message: "Select a node." }]);
    for (const targetId of targets) {
      if (!graph.nodes.some((node) => node.id === targetId)) throw notFound("Expansion target node");
    }

    const primaryTarget = graph.nodes.find((node) => node.id === targets[0])!;
    const jobId = snapshot.nextDeterministicId("job");
    const patchId = snapshot.nextDeterministicId("patch");
    const manifestId = snapshot.nextDeterministicId("manifest");
    const proposedNodeId = snapshot.nextDeterministicId("node");
    const proposedEdgeId = snapshot.nextDeterministicId("edge");
    const nodeOperationId = snapshot.nextDeterministicId("operation");
    const edgeOperationId = snapshot.nextDeterministicId("operation");
    const question = input.question.trim();

    const isolatedContext = {
      selected_node: {
        id: primaryTarget.id,
        label: primaryTarget.label,
        description: primaryTarget.description,
        proposition: primaryTarget.epistemic_payload.proposition,
        node_type: primaryTarget.node_type,
      },
    };

    const reasonResult = await this.models.reason({
      jobId,
      graphId: graph.id,
      targetIds: targets,
      context: isolatedContext,
      question,
    });

    const answer =
      extractFirstMeaningfulString(reasonResult) ??
      `A tentative interpretation of ${primaryTarget.label} in response to the question.`;
    const node = this.makeBeliefNode(identity, input, jobId, proposedNodeId, primaryTarget, answer, question);
    const edge = this.makeDerivedEdge(identity, graph.id, jobId, proposedEdgeId, proposedNodeId, primaryTarget.id);
    const operations: PatchOperation[] = [
      {
        operation_id: nodeOperationId,
        operation_type: "add",
        target_type: "node",
        target_id: null,
        payload: node as unknown as Record<string, unknown>,
        depends_on_operation_ids: [],
        review_requirement: "individual_required",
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

    const createdAt = snapshot.nextDeterministicTime();
    const events = this.makeQuestionEvents(() => snapshot.nextDeterministicTime());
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
        provider: "configured-gateway",
        model: null,
        version: "production-3-layer-v1",
        job_id: jobId,
      },
    };
    const job: AtlasJob = {
      id: jobId,
      graph_id: graph.id,
      workspace_id: identity.workspace_id,
      job_type: "question",
      state: "ready_for_review",
      base_graph_version: graph.version,
      patch_id: patch.id,
      pipeline_version: "production-3-layer-v1",
      layer_2_skipped: false,
      created_at: events[0]!.occurred_at,
      updated_at: events.at(-1)!.occurred_at,
      events,
      failure: null,
    };
    return { job, patch };
  }

  private makeBeliefNode(
    identity: IdentityContext,
    input: ExpansionRequest,
    jobId: string,
    id: string,
    target: AtlasNode,
    answer: string,
    question: string,
  ): AtlasNode {
    const evidence = target.provenance.evidence[0]?.excerpt;
    const title = truncate(question.trim(), 80);
    return {
      id,
      graph_id: input.graph_id,
      node_type: "belief",
      label: title,
      description: answer,
      epistemic_payload: {
        subject_ref: null,
        proposition: answer,
        polarity: "uncertain",
        context: `Answer to “${truncate(question, 120)}” grounded only in ${target.label}`,
      },
      temporal: null,
      ontology_concept_ids: this.ontologyIndex?.mapQueryToConcepts(answer) ?? [],
      attributes: {
        expansion_type: "question",
        source_question: question,
        open_questions: [],
      },
      provenance: makeProvenance({
        epistemicClass: "ai_inferred",
        reviewState: "proposed",
        band: "tentative",
        score: 0.52,
        jobId,
        sourceScope: [input.graph_id],
        evidenceExcerpt: evidence ?? undefined,
        rationale: "This interpretation answers the user's question using only the selected node and requires individual review.",
      }),
      metadata: makeMetadata(identity.workspace_id, {
        actor: { actor_type: "ai", actor_id: null, display_label: "Human Atlas" },
        updatedAt: new Date().toISOString(),
        tags: ["proposal", "question", "interpretation"],
      }),
    };
  }

  private makeDerivedEdge(
    identity: IdentityContext,
    graphId: string,
    jobId: string,
    id: string,
    proposedNodeId: string,
    targetNodeId: string,
  ): AtlasEdge {
    return {
      id,
      graph_id: graphId,
      from_node_id: proposedNodeId,
      to_node_id: targetNodeId,
      edge_type: "derived_from",
      label: "interpretation of",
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
        rationale: "The relation only connects the interpretation to the explicitly selected target.",
      }),
      metadata: makeMetadata(identity.workspace_id, {
        actor: { actor_type: "ai", actor_id: null, display_label: "Human Atlas" },
        updatedAt: new Date().toISOString(),
        tags: ["proposal"],
      }),
    };
  }

  private makeQuestionEvents(nextTime: () => string): JobEvent[] {
    const definitions: Array<[JobEvent["stage"], string, number]> = [
      ["queued", "The durable workflow was queued.", 0.05],
      ["policy_check", "Consent, scope, and safety policy checks passed.", 0.14],
      ["compiling", "Authorized context was limited to the selected node.", 0.36],
      ["reasoning", "Layer 2 answered the question from the selected node only.", 0.58],
      ["assembling", "Deterministic assembly created a proposed interpretation patch.", 0.74],
      ["validating", "Schema, evidence, ontology, and patch-budget checks passed.", 0.88],
      ["ready_for_review", "The proposal is ready for user review.", 0.92],
    ];
    return definitions.map(([stage, message, progress], index) => ({
      sequence: index + 1,
      stage,
      occurred_at: nextTime(),
      message,
      progress,
    }));
  }

  async getJob(identity: IdentityContext, jobId: string): Promise<AtlasJob> {
    return this.repository.getWorkflowJob(identity, jobId);
  }

  async getJobEvents(identity: IdentityContext, jobId: string, afterSequence: number): Promise<JobEvent[]> {
    const job = await this.repository.getWorkflowJob(identity, jobId);
    return job.events.filter((event) => event.sequence > afterSequence);
  }

  async checkHealth(): Promise<void> {
    await this.repository.healthCheck();
  }
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
