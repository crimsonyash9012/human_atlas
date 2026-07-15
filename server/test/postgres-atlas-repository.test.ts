import assert from "node:assert/strict";
import test from "node:test";
import type { IdentityContext } from "../src/domain/types.js";
import { DemoAtlasRepository } from "../src/infrastructure/demo-repository.js";
import { ApplicationCipher } from "../src/infrastructure/encryption.js";
import {
  PostgresAtlasRepository,
  type SqlClient,
  type SqlPool,
  type SqlQueryResult,
} from "../src/infrastructure/postgres-atlas-repository.js";

const workspaceId = "11111111-1111-4111-8111-111111111111";
const identity: IdentityContext = {
  user_id: "22222222-2222-4222-8222-222222222222",
  workspace_id: workspaceId,
  roles: ["owner"],
  entitlements: ["graph:read", "graph:write"],
};

test("PostgresAtlasRepository encrypts and durably commits domain mutations", async () => {
  const cipher = new ApplicationCipher({ currentKeyId: "test", currentKey: Buffer.alloc(32, 4) });
  const initial = new DemoAtlasRepository(workspaceId).exportState();
  const pool = new FakePool({
    ciphertext: cipher.encrypt(
      Buffer.from(JSON.stringify(initial)),
      `human-atlas:workspace-state:${workspaceId}:v1`,
    ),
    revision: 1,
  });
  const repository = new PostgresAtlasRepository({ pool, cipher });

  const result = await repository.executeCommand(identity, "graph_reflection", {
    command_id: "rename-production-test",
    base_graph_version: 3,
    operation_type: "rename_graph",
    payload: { title: "Durably renamed" },
  }, "rename-production-test");

  assert.equal(result.committed_graph_version, 4);
  assert.equal(pool.state?.revision, 2);
  assert.doesNotMatch(Buffer.from(pool.state!.ciphertext).toString("utf8"), /Durably renamed/u);
  const reloaded = new PostgresAtlasRepository({ pool, cipher });
  const metadata = await reloaded.getGraphMetadata(identity, "graph_reflection");
  assert.equal(metadata.title, "Durably renamed");
  assert.equal(metadata.version, 4);
});

test("PostgresAtlasRepository rolls back failed mutations", async () => {
  const cipher = new ApplicationCipher({ currentKeyId: "test", currentKey: Buffer.alloc(32, 8) });
  const initial = new DemoAtlasRepository(workspaceId).exportState();
  const pool = new FakePool({
    ciphertext: cipher.encrypt(
      Buffer.from(JSON.stringify(initial)),
      `human-atlas:workspace-state:${workspaceId}:v1`,
    ),
    revision: 9,
  });
  const repository = new PostgresAtlasRepository({ pool, cipher });

  await assert.rejects(() => repository.executeCommand(identity, "graph_reflection", {
    command_id: "stale",
    base_graph_version: 2,
    operation_type: "rename_graph",
    payload: { title: "Must not persist" },
  }, "stale"));

  assert.equal(pool.state?.revision, 9);
  assert.equal(pool.rollbacks, 1);
});

class FakePool implements SqlPool, SqlClient {
  state: { ciphertext: Uint8Array; revision: number } | null;
  rollbacks = 0;

  constructor(state: { ciphertext: Uint8Array; revision: number } | null) {
    this.state = state;
  }

  async connect(): Promise<SqlClient> {
    return this;
  }

  async query<Row = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<SqlQueryResult<Row>> {
    const normalized = text.replace(/\s+/gu, " ").trim().toUpperCase();
    if (normalized === "ROLLBACK") this.rollbacks += 1;
    if (normalized.startsWith("SELECT STATE_CIPHERTEXT")) {
      const rows = this.state
        ? [{ state_ciphertext: this.state.ciphertext, revision: this.state.revision } as Row]
        : [];
      return { rows, rowCount: rows.length };
    }
    if (normalized.startsWith("UPDATE HUMAN_ATLAS_RUNTIME.WORKSPACE_STATE")) {
      const expected = Number(values[2]);
      if (!this.state || this.state.revision !== expected) return { rows: [], rowCount: 0 };
      this.state = { ciphertext: values[1] as Uint8Array, revision: expected + 1 };
      return { rows: [], rowCount: 1 };
    }
    if (normalized.startsWith("INSERT INTO HUMAN_ATLAS_RUNTIME.WORKSPACE_STATE")) {
      if (this.state) return { rows: [], rowCount: 0 };
      this.state = { ciphertext: values[1] as Uint8Array, revision: 1 };
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: normalized.startsWith("SELECT 1") ? 1 : null };
  }

  release(): void {}

  async end(): Promise<void> {}
}
