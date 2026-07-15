import type {
  AtlasRepository,
} from "../application/ports.js";
import type {
  CommandResult,
  CreateGraphInput,
  AtlasJob,
  GraphCommand,
  GraphListItem,
  GraphMetadataView,
  GraphPatch,
  IdentityContext,
  InspectorProjection,
  Neighborhood,
  NeighborhoodQuery,
  OutlineProjection,
  Page,
  PatchReviewRequest,
  PatchReviewResult,
  SavedGraph,
  SavedReference,
  SearchResult,
  TimelinePage,
  VersionRecord,
} from "../domain/types.js";
import { ApplicationCipher } from "./encryption.js";
import { DemoAtlasRepository, type AtlasRepositoryState } from "./demo-repository.js";

export interface SqlQueryResult<Row = Record<string, unknown>> {
  rows: Row[];
  rowCount: number | null;
}

export interface SqlClient {
  query<Row = Record<string, unknown>>(text: string, values?: unknown[]): Promise<SqlQueryResult<Row>>;
  release(): void;
}

export interface SqlPool {
  connect(): Promise<SqlClient>;
  query<Row = Record<string, unknown>>(text: string, values?: unknown[]): Promise<SqlQueryResult<Row>>;
  end(): Promise<void>;
}

interface StoredStateRow {
  state_ciphertext: Uint8Array;
  revision: string | number;
}

export interface PostgresAtlasRepositoryOptions {
  pool: SqlPool;
  cipher: ApplicationCipher;
  statementTimeoutMs?: number;
  lockTimeoutMs?: number;
}

/**
 * Durable PostgreSQL implementation of the canonical repository port.
 *
 * The domain state machine is shared with deterministic mode, while each
 * production operation is loaded and (for mutations) persisted under a
 * workspace-row lock. The encrypted state is opaque to database operators,
 * PostgreSQL RLS supplies a second tenant boundary, and a revision predicate
 * prevents lost updates across API replicas.
 *
 * This runtime table is intentionally an MVP aggregate store. Typed operation
 * deltas and search projections can be dual-written from its outbox without
 * changing the HTTP/domain contracts.
 */
export class PostgresAtlasRepository implements AtlasRepository {
  private readonly pool: SqlPool;
  private readonly cipher: ApplicationCipher;
  private readonly statementTimeoutMs: number;
  private readonly lockTimeoutMs: number;

  constructor(options: PostgresAtlasRepositoryOptions) {
    this.pool = options.pool;
    this.cipher = options.cipher;
    this.statementTimeoutMs = boundedTimeout(options.statementTimeoutMs, 15_000);
    this.lockTimeoutMs = boundedTimeout(options.lockTimeoutMs, 5_000);
  }

  async createGraph(
    identity: IdentityContext,
    input: CreateGraphInput,
    idempotencyKey: string,
  ): Promise<GraphMetadataView> {
    return this.write(identity, (repository) => repository.createGraph(identity, input, idempotencyKey));
  }

  async listGraphs(identity: IdentityContext, options: { limit: number; cursor?: string }): Promise<Page<GraphListItem>> {
    return this.read(identity, (repository) => repository.listGraphs(identity, options));
  }

  async getGraphMetadata(identity: IdentityContext, graphId: string): Promise<GraphMetadataView> {
    return this.read(identity, (repository) => repository.getGraphMetadata(identity, graphId));
  }

  async getNeighborhood(identity: IdentityContext, graphId: string, query: NeighborhoodQuery): Promise<Neighborhood> {
    return this.read(identity, (repository) => repository.getNeighborhood(identity, graphId, query));
  }

  async getTimeline(
    identity: IdentityContext,
    graphId: string,
    options: { limit: number; cursor?: string },
  ): Promise<TimelinePage> {
    return this.read(identity, (repository) => repository.getTimeline(identity, graphId, options));
  }

  async getOutline(
    identity: IdentityContext,
    graphId: string,
    options: { limit: number; cursor?: string },
  ): Promise<OutlineProjection> {
    return this.read(identity, (repository) => repository.getOutline(identity, graphId, options));
  }

  async getInspector(identity: IdentityContext, graphId: string, objectId: string): Promise<InspectorProjection> {
    return this.read(identity, (repository) => repository.getInspector(identity, graphId, objectId));
  }

  async executeCommand(
    identity: IdentityContext,
    graphId: string,
    command: GraphCommand,
    idempotencyKey: string,
  ): Promise<CommandResult> {
    return this.write(identity, (repository) => repository.executeCommand(identity, graphId, command, idempotencyKey));
  }

  async getPatch(identity: IdentityContext, graphId: string, patchId: string): Promise<GraphPatch> {
    return this.read(identity, (repository) => repository.getPatch(identity, graphId, patchId));
  }

  async reviewPatch(
    identity: IdentityContext,
    graphId: string,
    patchId: string,
    review: PatchReviewRequest,
    idempotencyKey: string,
  ): Promise<PatchReviewResult> {
    return this.write(identity, (repository) =>
      repository.reviewPatch(identity, graphId, patchId, review, idempotencyKey));
  }

  async listVersions(
    identity: IdentityContext,
    graphId: string,
    options: { limit: number; cursor?: string },
  ): Promise<Page<VersionRecord>> {
    return this.read(identity, (repository) => repository.listVersions(identity, graphId, options));
  }

  async restoreVersion(
    identity: IdentityContext,
    graphId: string,
    input: { restore_id: string; base_graph_version: number; target_version: number },
    idempotencyKey: string,
  ): Promise<CommandResult> {
    return this.write(identity, (repository) =>
      repository.restoreVersion(identity, graphId, input, idempotencyKey));
  }

  async listSavedGraphs(identity: IdentityContext, options: { limit: number; cursor?: string }): Promise<Page<SavedGraph>> {
    return this.read(identity, (repository) => repository.listSavedGraphs(identity, options));
  }

  async createSavedGraph(
    identity: IdentityContext,
    input: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SavedGraph> {
    return this.write(identity, (repository) => repository.createSavedGraph(identity, input, idempotencyKey));
  }

  async deleteSavedGraph(identity: IdentityContext, savedGraphId: string): Promise<void> {
    return this.write(identity, (repository) => repository.deleteSavedGraph(identity, savedGraphId));
  }

  async listSavedReferences(
    identity: IdentityContext,
    options: { limit: number; cursor?: string },
  ): Promise<Page<SavedReference>> {
    return this.read(identity, (repository) => repository.listSavedReferences(identity, options));
  }

  async createSavedReference(
    identity: IdentityContext,
    input: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SavedReference> {
    return this.write(identity, (repository) => repository.createSavedReference(identity, input, idempotencyKey));
  }

  async deleteSavedReference(identity: IdentityContext, savedReferenceId: string): Promise<void> {
    return this.write(identity, (repository) => repository.deleteSavedReference(identity, savedReferenceId));
  }

  async search(
    identity: IdentityContext,
    options: { query: string; graphId?: string; resourceTypes?: string[]; limit: number; cursor?: string },
  ): Promise<Page<SearchResult>> {
    return this.read(identity, (repository) => repository.search(identity, options));
  }

  /** Execute a workflow-specific read against the same workspace snapshot. */
  async withWorkflowRead<T>(
    identity: IdentityContext,
    operation: (repository: DemoAtlasRepository) => Promise<T> | T,
  ): Promise<T> {
    return this.read(identity, operation);
  }

  async workflowSnapshot(identity: IdentityContext): Promise<DemoAtlasRepository> {
    return this.read(identity, (repository) => new DemoAtlasRepository(identity.workspace_id, {
      state: repository.exportState(),
      runtime: "production",
    }));
  }

  async findWorkflowStart(
    identity: IdentityContext,
    key: string,
    fingerprint: string,
  ): Promise<{ job: AtlasJob; patch: GraphPatch } | null> {
    return this.read(identity, (repository) => repository.findWorkflowStart(identity, key, fingerprint));
  }

  /** Persist a workflow proposal/job atomically with a base-version recheck. */
  async saveWorkflowProposal(
    identity: IdentityContext,
    patch: GraphPatch,
    job: AtlasJob,
    workflowStart: { key: string; fingerprint: string },
  ): Promise<{ job: AtlasJob; patch: GraphPatch }> {
    return this.write(identity, async (repository) => {
      const existing = repository.findWorkflowStart(identity, workflowStart.key, workflowStart.fingerprint);
      if (existing) return existing;
      repository.assertGraphBaseVersion(identity, patch.graph_id, patch.base_graph_version);
      repository.saveProposal(patch, job, workflowStart);
      return { job, patch };
    });
  }

  async getWorkflowJob(identity: IdentityContext, jobId: string): Promise<AtlasJob> {
    return this.read(identity, (repository) => repository.findJob(identity, jobId));
  }

  async healthCheck(): Promise<void> {
    await this.pool.query("SELECT 1 AS ready");
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async read<T>(
    identity: IdentityContext,
    operation: (repository: DemoAtlasRepository) => Promise<T> | T,
  ): Promise<T> {
    return this.withState(identity, false, operation);
  }

  private async write<T>(
    identity: IdentityContext,
    operation: (repository: DemoAtlasRepository) => Promise<T> | T,
  ): Promise<T> {
    return this.withState(identity, true, operation);
  }

  private async withState<T>(
    identity: IdentityContext,
    write: boolean,
    operation: (repository: DemoAtlasRepository) => Promise<T> | T,
  ): Promise<T> {
    assertUuid(identity.workspace_id);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('statement_timeout', $1, true)", [`${this.statementTimeoutMs}ms`]);
      await client.query("SELECT set_config('lock_timeout', $1, true)", [`${this.lockTimeoutMs}ms`]);
      await client.query("SELECT set_config('app.workspace_id', $1, true)", [identity.workspace_id]);
      const lockClause = write ? " FOR UPDATE" : "";
      const stored = await client.query<StoredStateRow>(
        `SELECT state_ciphertext, revision
           FROM human_atlas_runtime.workspace_state
          WHERE workspace_id = $1${lockClause}`,
        [identity.workspace_id],
      );
      const row = stored.rows[0];
      const repository = row
        ? new DemoAtlasRepository(identity.workspace_id, {
            state: this.decryptState(identity.workspace_id, row.state_ciphertext),
            runtime: "production",
          })
        : new DemoAtlasRepository(identity.workspace_id, { seed: false, runtime: "production" });
      const result = await operation(repository);
      if (write) await this.persist(client, identity.workspace_id, row, repository.exportState());
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Preserve the original error; a broken connection is discarded by pg.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  private async persist(
    client: SqlClient,
    workspaceId: string,
    previous: StoredStateRow | undefined,
    state: AtlasRepositoryState,
  ): Promise<void> {
    const ciphertext = this.cipher.encrypt(
      Buffer.from(JSON.stringify(state), "utf8"),
      stateContext(workspaceId),
    );
    if (!previous) {
      const inserted = await client.query(
        `INSERT INTO human_atlas_runtime.workspace_state
          (workspace_id, state_ciphertext, revision, updated_at)
         VALUES ($1, $2, 1, clock_timestamp())
         ON CONFLICT (workspace_id) DO NOTHING`,
        [workspaceId, Buffer.from(ciphertext)],
      );
      if (inserted.rowCount !== 1) throw new Error("Concurrent workspace initialization detected; retry the request.");
      return;
    }
    const revision = Number(previous.revision);
    const updated = await client.query(
      `UPDATE human_atlas_runtime.workspace_state
          SET state_ciphertext = $2,
              revision = revision + 1,
              updated_at = clock_timestamp()
        WHERE workspace_id = $1 AND revision = $3`,
      [workspaceId, Buffer.from(ciphertext), revision],
    );
    if (updated.rowCount !== 1) throw new Error("Concurrent workspace update detected; retry the request.");
  }

  private decryptState(workspaceId: string, ciphertext: Uint8Array): AtlasRepositoryState {
    const plaintext = this.cipher.decrypt(ciphertext, stateContext(workspaceId));
    const parsed = JSON.parse(Buffer.from(plaintext).toString("utf8")) as AtlasRepositoryState;
    if (!parsed || parsed.schema_version !== 1 || parsed.workspace_id !== workspaceId) {
      throw new Error("The stored workspace state failed its integrity contract.");
    }
    return parsed;
  }
}

function boundedTimeout(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 100 || value > 120_000) throw new Error("Database timeouts must be 100-120000ms.");
  return value;
}

function assertUuid(value: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)) {
    throw new Error("Production workspace IDs must be UUIDs.");
  }
}

function stateContext(workspaceId: string): string {
  return `human-atlas:workspace-state:${workspaceId}:v1`;
}
