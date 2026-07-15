import { readFile } from "node:fs/promises";

const directory = new URL("./", import.meta.url);
const [core, runtimeState, partitions] = await Promise.all([
  readFile(new URL("001_core_schema.sql", directory), "utf8"),
  readFile(new URL("002_runtime_workspace_state.sql", directory), "utf8"),
  readFile(new URL("003_provision_core_hash_partitions.sql", directory), "utf8"),
]);

function fail(message) {
  throw new Error(`PostgreSQL migration validation failed: ${message}`);
}

function partitionedParents(sql) {
  const parents = [];
  let currentTable = null;
  for (const line of sql.split(/\r?\n/u)) {
    const create = line.match(/^CREATE TABLE ([a-z_]+\.[a-z_]+) \(/u);
    if (create) currentTable = create[1];
    if (/\) PARTITION BY HASH \(workspace_id\);$/u.test(line)) {
      if (!currentTable) fail("found a hash partition declaration without a CREATE TABLE");
      parents.push(currentTable);
      currentTable = null;
    }
  }
  return parents;
}

const parents = partitionedParents(core);
const provisionedParents = [...partitions.matchAll(/'([a-z_]+\.[a-z_]+)'::regclass/gu)].map((match) => match[1]);

const missing = parents.filter((parent) => !provisionedParents.includes(parent));
const unexpected = provisionedParents.filter((parent) => !parents.includes(parent));
const duplicates = provisionedParents.filter((parent, index) => provisionedParents.indexOf(parent) !== index);

if (parents.length === 0) fail("001_core_schema.sql declares no hash-partitioned parents");
if (missing.length > 0) fail(`partition provisioner is missing: ${missing.join(", ")}`);
if (unexpected.length > 0) fail(`partition provisioner contains unknown parents: ${unexpected.join(", ")}`);
if (duplicates.length > 0) fail(`partition provisioner repeats: ${[...new Set(duplicates)].join(", ")}`);
if (!/SELECT app\.provision_core_hash_partitions\(64\);/u.test(partitions)) fail("the production modulus is not explicitly 64");
if (!/ENABLE ROW LEVEL SECURITY/u.test(partitions) || !/FORCE ROW LEVEL SECURITY/u.test(partitions)) {
  fail("child partition RLS enforcement is missing");
}
if (!/REVOKE ALL ON FUNCTION app\.provision_core_hash_partitions\(integer\) FROM PUBLIC;/u.test(partitions)) {
  fail("the migration-only provisioner remains executable by PUBLIC");
}

for (const required of [
  /CREATE TABLE human_atlas_runtime\.workspace_state/u,
  /workspace_id uuid PRIMARY KEY/u,
  /state_ciphertext bytea NOT NULL/u,
  /revision bigint NOT NULL/u,
  /updated_at timestamptz NOT NULL/u,
  /ALTER TABLE human_atlas_runtime\.workspace_state ENABLE ROW LEVEL SECURITY;/u,
  /ALTER TABLE human_atlas_runtime\.workspace_state FORCE ROW LEVEL SECURITY;/u,
  /workspace_id = app\.current_workspace_id\(\)/u,
]) {
  if (!required.test(runtimeState)) fail(`runtime workspace-state migration is missing ${required}`);
}

for (const [name, sql] of [
  ["001_core_schema.sql", core],
  ["002_runtime_workspace_state.sql", runtimeState],
  ["003_provision_core_hash_partitions.sql", partitions],
]) {
  if (!/^BEGIN;/mu.test(sql) || !/^COMMIT;/mu.test(sql)) fail(`${name} is not transaction-wrapped`);
}

console.log(`Validated ${parents.length} hash-partitioned parents at modulus 64 and the encrypted runtime state table.`);
