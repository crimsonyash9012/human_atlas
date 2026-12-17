import { createHash } from "node:crypto";
import { Client, Connection, WorkflowIdConflictPolicy } from "@temporalio/client";
import type { DurableWorkflowEngine, ModelGateway, ObjectStore } from "../application/ports.js";
import type { AtlasJob, ExpansionRequest, GraphPatch, IdentityContext, JobEvent } from "../domain/types.js";
import { DemoWorkflowEngine } from "./demo-adapters.js";
import { DemoAtlasRepository } from "./demo-repository.js";
import type { OntologyIndex } from "./ontology-index.js";

export interface TemporalWorkflowEngineOptions {
  address: string;
  namespace: string;
  taskQueue: string;
  workflowType: string;
}

interface TemporalWorkflowPayload {
  identity: IdentityContext;
  request: ExpansionRequest;
  job_id: string;
  patch_id: string;
}

export class TemporalWorkflowEngine implements DurableWorkflowEngine {
  private constructor(
    private readonly client: Client,
    private readonly options: TemporalWorkflowEngineOptions,
    private readonly demoEngine: DemoWorkflowEngine,
  ) {}

  static async connect(
    options: TemporalWorkflowEngineOptions,
    repository: DemoAtlasRepository,
    models: ModelGateway,
    ontologyIndex: OntologyIndex | null = null,
    objects: ObjectStore | null = null,
  ): Promise<TemporalWorkflowEngine> {
    const connection = await Connection.connect({ address: options.address });
    const client = new Client({ connection, namespace: options.namespace });
    return new TemporalWorkflowEngine(client, options, new DemoWorkflowEngine(repository, models, ontologyIndex, objects));
  }

  async startExpansion(identity: IdentityContext, input: ExpansionRequest): Promise<{ job: AtlasJob; patch: GraphPatch }> {
    const result = await this.demoEngine.startExpansion(identity, input);
    await this.startTemporalExecution(identity, input, result.job, result.patch);
    return result;
  }

  async getJob(identity: IdentityContext, jobId: string): Promise<AtlasJob> {
    return this.demoEngine.getJob(identity, jobId);
  }

  async getJobEvents(identity: IdentityContext, jobId: string, afterSequence: number): Promise<JobEvent[]> {
    return this.demoEngine.getJobEvents(identity, jobId, afterSequence);
  }

  private async startTemporalExecution(
    identity: IdentityContext,
    request: ExpansionRequest,
    job: AtlasJob,
    patch: GraphPatch,
  ): Promise<void> {
    const payload: TemporalWorkflowPayload = {
      identity,
      request,
      job_id: job.id,
      patch_id: patch.id,
    };
    await this.client.withDeadline(Date.now() + 10_000, async () => {
      await this.client.workflow.start(this.options.workflowType, {
        taskQueue: this.options.taskQueue,
        workflowId: temporalWorkflowId(identity, request, job.id),
        workflowIdConflictPolicy: WorkflowIdConflictPolicy.USE_EXISTING,
        args: [payload],
      });
    });
  }
}

function temporalWorkflowId(identity: IdentityContext, request: ExpansionRequest, jobId: string): string {
  const idempotencyKey = request.idempotency_key ?? `${request.graph_id}:${jobId}`;
  const digest = createHash("sha256")
    .update(`${identity.workspace_id}:${request.graph_id}:${idempotencyKey}`)
    .digest("hex")
    .slice(0, 24);
  return `human-atlas-expansion-${digest}`;
}
