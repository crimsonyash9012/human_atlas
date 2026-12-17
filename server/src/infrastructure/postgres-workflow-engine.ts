import type { DurableWorkflowEngine, ModelGateway, ObjectStore } from "../application/ports.js";
import { idempotencyMismatch } from "../domain/errors.js";
import type { AtlasJob, ExpansionRequest, GraphPatch, IdentityContext, JobEvent } from "../domain/types.js";
import { DemoWorkflowEngine } from "./demo-adapters.js";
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
    private readonly objects: ObjectStore | null = null,
  ) {}

  /**
   * Every expansion, questions included, runs the shared grounded analysis against a snapshot of
   * the workspace: the model sees the story, the selected node and its neighbours, and the result
   * is persisted atomically with a base-version recheck.
   */
  async startExpansion(identity: IdentityContext, input: ExpansionRequest): Promise<{ job: AtlasJob; patch: GraphPatch }> {
    const fingerprint = stableStringify(input);
    const idempotencyKey = input.idempotency_key;
    if (!idempotencyKey) throw idempotencyMismatch();
    const key = `${identity.workspace_id}:${idempotencyKey}`;
    const existing = await this.repository.findWorkflowStart(identity, key, fingerprint);
    if (existing) return existing;

    const snapshot = await this.repository.workflowSnapshot(identity);
    const generated = await new DemoWorkflowEngine(snapshot, this.models, this.ontologyIndex, this.objects).startExpansion(identity, input);
    generated.job.pipeline_version = `production-${generated.patch.generator.version}`;
    return this.repository.saveWorkflowProposal(identity, generated.patch, generated.job, { key, fingerprint });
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
