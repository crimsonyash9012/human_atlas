-- Human Atlas canonical PostgreSQL schema
-- Contract version: 1.0.0
-- Target: PostgreSQL 16+; production qualification required for the selected release.
-- Canonical data is relational. Search, vectors, snapshots, and summaries are rebuildable projections.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE SCHEMA IF NOT EXISTS app;
CREATE SCHEMA IF NOT EXISTS catalog;
CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS source;
CREATE SCHEMA IF NOT EXISTS graph;
CREATE SCHEMA IF NOT EXISTS collaboration;
CREATE SCHEMA IF NOT EXISTS reasoning;
CREATE SCHEMA IF NOT EXISTS memory;
CREATE SCHEMA IF NOT EXISTS search;
CREATE SCHEMA IF NOT EXISTS audit;
CREATE SCHEMA IF NOT EXISTS ops;

-- Application sets SET LOCAL app.workspace_id = '<uuid>' per transaction.
CREATE OR REPLACE FUNCTION app.current_workspace_id()
RETURNS uuid
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$
  SELECT NULLIF(current_setting('app.workspace_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = clock_timestamp();
  RETURN NEW;
END
$$;

-- Small catalogs keep hot billion-row tables compact while allowing controlled evolution.
CREATE TABLE catalog.node_type (
  code smallint PRIMARY KEY,
  name text NOT NULL UNIQUE,
  is_active boolean NOT NULL DEFAULT true
);

INSERT INTO catalog.node_type (code, name) VALUES
  (1,'source'),(2,'person'),(3,'event'),(4,'experience'),(5,'emotion'),
  (6,'belief'),(7,'need_value'),(8,'goal'),(9,'behavior'),(10,'question'),
  (11,'pattern'),(12,'strategy'),(13,'concept');

CREATE TABLE catalog.edge_type (
  code smallint PRIMARY KEY,
  name text NOT NULL UNIQUE,
  is_directed boolean NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);

INSERT INTO catalog.edge_type (code, name, is_directed) VALUES
  (1,'mentions',true),(2,'involves',true),(3,'precedes',true),
  (4,'associated_with',false),(5,'contributes_to',true),(6,'supports',true),
  (7,'contradicts_or_complicates',true),(8,'expresses',true),
  (9,'motivated_by',true),(10,'blocks',true),(11,'part_of',true),
  (12,'similar_to',false),(13,'answers',true),(14,'derived_from',true);

CREATE TABLE catalog.review_state (
  code smallint PRIMARY KEY,
  name text NOT NULL UNIQUE
);

INSERT INTO catalog.review_state (code, name) VALUES
  (1,'proposed'),(2,'accepted'),(3,'edited'),(4,'rejected'),(5,'archived');

CREATE TABLE catalog.epistemic_class (
  code smallint PRIMARY KEY,
  name text NOT NULL UNIQUE
);

INSERT INTO catalog.epistemic_class (code, name) VALUES
  (1,'user_stated'),(2,'ai_extracted'),(3,'ai_inferred'),
  (4,'user_created'),(5,'imported');

CREATE TABLE catalog.confidence_band (
  code smallint PRIMARY KEY,
  name text NOT NULL UNIQUE
);

INSERT INTO catalog.confidence_band (code, name) VALUES
  (1,'directly_stated'),(2,'strong'),(3,'moderate'),
  (4,'tentative'),(5,'contested'),(6,'unknown');

CREATE TABLE catalog.sensitivity_class (
  code smallint PRIMARY KEY,
  name text NOT NULL UNIQUE
);

INSERT INTO catalog.sensitivity_class (code, name) VALUES
  (1,'standard'),(2,'sensitive'),(3,'highly_sensitive');

-- Global identity and workspace directory. Workspace is the unit of routing, sharding, export, and deletion.
CREATE TABLE identity.user_account (
  user_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_subject text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('active','locked','deleting','deleted')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz
);

CREATE TABLE identity.workspace_directory (
  workspace_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  home_region text NOT NULL,
  shard_id integer NOT NULL,
  status text NOT NULL CHECK (status IN ('active','suspended','deleting','deleted')),
  schema_epoch integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz
);

CREATE INDEX workspace_directory_shard_idx
  ON identity.workspace_directory (home_region, shard_id, workspace_id)
  WHERE status = 'active';

CREATE TABLE identity.workspace_membership (
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES identity.user_account(user_id),
  role text NOT NULL CHECK (role IN ('owner','editor','commenter','viewer')),
  status text NOT NULL CHECK (status IN ('invited','active','revoked')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE INDEX workspace_membership_user_idx
  ON identity.workspace_membership (user_id, status, workspace_id);

CREATE TABLE identity.consent_receipt (
  workspace_id uuid NOT NULL,
  consent_id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES identity.user_account(user_id),
  purpose text NOT NULL,
  policy_version text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('granted','denied','withdrawn')),
  locale text NOT NULL,
  evidence_hash bytea NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, consent_id)
);

-- Stories contain metadata only. Narrative bodies are encrypted application-side and stored in object storage.
CREATE TABLE source.story (
  workspace_id uuid NOT NULL,
  story_id uuid NOT NULL DEFAULT gen_random_uuid(),
  title_ciphertext bytea NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','submitted','processing','processed','failed','archived')),
  current_revision_id uuid,
  consent_id uuid,
  sensitivity_code smallint NOT NULL REFERENCES catalog.sensitivity_class(code),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  archived_at timestamptz,
  PRIMARY KEY (workspace_id, story_id)
) PARTITION BY HASH (workspace_id);

CREATE TABLE source.story_revision (
  workspace_id uuid NOT NULL,
  story_id uuid NOT NULL,
  revision_id uuid NOT NULL DEFAULT gen_random_uuid(),
  revision_number integer NOT NULL CHECK (revision_number > 0),
  storage_key text NOT NULL,
  encryption_key_ref text NOT NULL,
  content_hash bytea NOT NULL,
  language_tag text NOT NULL,
  offset_encoding smallint NOT NULL CHECK (offset_encoding IN (1,2)), -- 1=Unicode code point, 2=UTF-8 byte
  character_count integer NOT NULL CHECK (character_count >= 0),
  word_count integer NOT NULL CHECK (word_count >= 0),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, story_id, revision_id),
  UNIQUE (workspace_id, story_id, revision_number),
  FOREIGN KEY (workspace_id, story_id)
    REFERENCES source.story(workspace_id, story_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX story_revision_current_lookup_idx
  ON source.story_revision (workspace_id, story_id, revision_number DESC);

-- Segments are evidence anchors. Text is encrypted; offsets and hashes remain queryable.
CREATE TABLE source.segment (
  workspace_id uuid NOT NULL,
  story_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  segment_id uuid NOT NULL DEFAULT gen_random_uuid(),
  parent_segment_id uuid,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  segment_type smallint NOT NULL CHECK (segment_type BETWEEN 1 AND 4),
  start_offset integer NOT NULL CHECK (start_offset >= 0),
  end_offset integer NOT NULL,
  text_ciphertext bytea,
  text_hash bytea NOT NULL,
  speaker_node_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, revision_id, segment_id),
  UNIQUE (workspace_id, revision_id, ordinal),
  CHECK (end_offset > start_offset),
  FOREIGN KEY (workspace_id, story_id, revision_id)
    REFERENCES source.story_revision(workspace_id, story_id, revision_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX segment_revision_offset_idx
  ON source.segment (workspace_id, revision_id, start_offset, end_offset)
  INCLUDE (segment_id, ordinal, segment_type);

-- Graph aggregate and branches. Main is a branch, not a special storage path.
CREATE TABLE graph.graph (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL DEFAULT gen_random_uuid(),
  title_ciphertext bytea NOT NULL,
  summary_ciphertext bytea,
  status text NOT NULL CHECK (status IN ('empty','generating','review_required','active','archived','deleting','failed')),
  default_branch_id uuid,
  ontology_version text NOT NULL,
  source_count integer NOT NULL DEFAULT 0 CHECK (source_count >= 0),
  node_count bigint NOT NULL DEFAULT 0 CHECK (node_count >= 0),
  edge_count bigint NOT NULL DEFAULT 0 CHECK (edge_count >= 0),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  archived_at timestamptz,
  PRIMARY KEY (workspace_id, graph_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX graph_dashboard_idx
  ON graph.graph (workspace_id, updated_at DESC, graph_id)
  WHERE status IN ('active','review_required','generating');

CREATE TABLE graph.graph_story (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  story_id uuid NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  linked_by uuid NOT NULL,
  PRIMARY KEY (workspace_id, graph_id, story_id),
  FOREIGN KEY (workspace_id, graph_id) REFERENCES graph.graph(workspace_id, graph_id),
  FOREIGN KEY (workspace_id, story_id) REFERENCES source.story(workspace_id, story_id)
) PARTITION BY HASH (workspace_id);

CREATE TABLE graph.branch (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  branch_id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  status text NOT NULL CHECK (status IN ('active','merged','archived')),
  base_commit_id uuid,
  head_commit_id uuid,
  head_sequence bigint NOT NULL DEFAULT 0 CHECK (head_sequence >= 0),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, branch_id),
  UNIQUE (workspace_id, graph_id, name),
  FOREIGN KEY (workspace_id, graph_id) REFERENCES graph.graph(workspace_id, graph_id)
) PARTITION BY HASH (workspace_id);

CREATE TABLE graph.commit (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  commit_id uuid NOT NULL DEFAULT gen_random_uuid(),
  sequence bigint NOT NULL CHECK (sequence > 0),
  commit_kind text NOT NULL CHECK (commit_kind IN ('user_edit','ai_review','merge','restore','migration','import')),
  actor_type smallint NOT NULL CHECK (actor_type BETWEEN 1 AND 5),
  actor_id uuid,
  message_ciphertext bytea,
  schema_version text NOT NULL,
  ontology_version text NOT NULL,
  request_id uuid,
  committed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, commit_id),
  UNIQUE (workspace_id, graph_id, branch_id, sequence),
  FOREIGN KEY (workspace_id, graph_id, branch_id)
    REFERENCES graph.branch(workspace_id, graph_id, branch_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX graph_commit_history_idx
  ON graph.commit (workspace_id, graph_id, branch_id, sequence DESC)
  INCLUDE (commit_id, commit_kind, actor_type, actor_id, committed_at);

CREATE TABLE graph.commit_parent (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  commit_id uuid NOT NULL,
  parent_commit_id uuid NOT NULL,
  parent_ordinal smallint NOT NULL CHECK (parent_ordinal IN (1,2)),
  PRIMARY KEY (workspace_id, graph_id, commit_id, parent_ordinal),
  UNIQUE (workspace_id, graph_id, commit_id, parent_commit_id),
  FOREIGN KEY (workspace_id, graph_id, commit_id)
    REFERENCES graph.commit(workspace_id, graph_id, commit_id),
  FOREIGN KEY (workspace_id, graph_id, parent_commit_id)
    REFERENCES graph.commit(workspace_id, graph_id, commit_id),
  CHECK (commit_id <> parent_commit_id)
) PARTITION BY HASH (workspace_id);

-- Patch set is the immutable review envelope; operations are append-only facts.
CREATE TABLE graph.patch_set (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  patch_id uuid NOT NULL DEFAULT gen_random_uuid(),
  base_commit_id uuid,
  base_sequence bigint NOT NULL CHECK (base_sequence >= 0),
  status text NOT NULL CHECK (status IN ('proposed','partially_reviewed','committed','rejected','invalidated')),
  context_manifest_id uuid,
  generator_type smallint NOT NULL,
  generator_version text NOT NULL,
  operation_count integer NOT NULL CHECK (operation_count > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reviewed_at timestamptz,
  committed_as_commit_id uuid,
  PRIMARY KEY (workspace_id, graph_id, patch_id),
  FOREIGN KEY (workspace_id, graph_id, branch_id)
    REFERENCES graph.branch(workspace_id, graph_id, branch_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX patch_review_queue_idx
  ON graph.patch_set (workspace_id, graph_id, branch_id, created_at, patch_id)
  WHERE status IN ('proposed','partially_reviewed');

CREATE TABLE graph.patch_operation (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  patch_id uuid NOT NULL,
  operation_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  operation_type smallint NOT NULL CHECK (operation_type BETWEEN 1 AND 9),
  target_type smallint NOT NULL CHECK (target_type BETWEEN 1 AND 6),
  target_id uuid,
  expected_object_version integer,
  payload jsonb NOT NULL,
  payload_hash bytea NOT NULL,
  review_requirement smallint NOT NULL CHECK (review_requirement BETWEEN 1 AND 3),
  review_decision smallint CHECK (review_decision BETWEEN 1 AND 5),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, patch_id, operation_id),
  UNIQUE (workspace_id, graph_id, patch_id, ordinal),
  FOREIGN KEY (workspace_id, graph_id, patch_id)
    REFERENCES graph.patch_set(workspace_id, graph_id, patch_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX patch_operation_target_idx
  ON graph.patch_operation (workspace_id, graph_id, target_id, created_at DESC)
  WHERE target_id IS NOT NULL;

-- Branch-specific materialized current state: the fast expansion/read path.
CREATE TABLE graph.node_current (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  node_id uuid NOT NULL DEFAULT gen_random_uuid(),
  node_type_code smallint NOT NULL REFERENCES catalog.node_type(code),
  review_state_code smallint NOT NULL REFERENCES catalog.review_state(code),
  epistemic_class_code smallint NOT NULL REFERENCES catalog.epistemic_class(code),
  sensitivity_code smallint NOT NULL REFERENCES catalog.sensitivity_class(code),
  confidence_band_code smallint NOT NULL REFERENCES catalog.confidence_band(code),
  raw_confidence real CHECK (raw_confidence IS NULL OR raw_confidence BETWEEN 0 AND 1),
  subject_node_id uuid,
  label_ciphertext bytea NOT NULL,
  description_ciphertext bytea,
  proposition_ciphertext bytea NOT NULL,
  context_ciphertext bytea,
  polarity smallint NOT NULL CHECK (polarity BETWEEN 1 AND 4),
  temporal_start timestamptz,
  temporal_end timestamptz,
  temporal_precision smallint NOT NULL DEFAULT 7 CHECK (temporal_precision BETWEEN 1 AND 7),
  content_hash bytea NOT NULL,
  object_version integer NOT NULL CHECK (object_version > 0),
  valid_from_commit_id uuid NOT NULL,
  supersedes_node_id uuid,
  extensions jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, branch_id, node_id),
  FOREIGN KEY (workspace_id, graph_id, branch_id)
    REFERENCES graph.branch(workspace_id, graph_id, branch_id),
  FOREIGN KEY (workspace_id, graph_id, valid_from_commit_id)
    REFERENCES graph.commit(workspace_id, graph_id, commit_id),
  CHECK (temporal_end IS NULL OR temporal_start IS NULL OR temporal_end >= temporal_start),
  CHECK (jsonb_typeof(extensions) = 'object')
) PARTITION BY HASH (workspace_id);

CREATE INDEX node_graph_type_state_idx
  ON graph.node_current
  (workspace_id, graph_id, branch_id, node_type_code, review_state_code, updated_at DESC)
  INCLUDE (node_id, confidence_band_code, temporal_start, temporal_end);

CREATE INDEX node_subject_idx
  ON graph.node_current (workspace_id, graph_id, branch_id, subject_node_id, node_type_code)
  WHERE subject_node_id IS NOT NULL;

CREATE INDEX node_timeline_idx
  ON graph.node_current (workspace_id, graph_id, branch_id, temporal_start, node_id)
  WHERE temporal_start IS NOT NULL AND review_state_code IN (2,3);

CREATE INDEX node_extensions_gin_idx
  ON graph.node_current USING gin (extensions jsonb_path_ops)
  WHERE extensions <> '{}'::jsonb;

CREATE TABLE graph.edge_current (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  edge_id uuid NOT NULL DEFAULT gen_random_uuid(),
  edge_type_code smallint NOT NULL REFERENCES catalog.edge_type(code),
  from_node_id uuid NOT NULL,
  to_node_id uuid NOT NULL,
  directed boolean NOT NULL,
  review_state_code smallint NOT NULL REFERENCES catalog.review_state(code),
  epistemic_class_code smallint NOT NULL REFERENCES catalog.epistemic_class(code),
  sensitivity_code smallint NOT NULL REFERENCES catalog.sensitivity_class(code),
  confidence_band_code smallint NOT NULL REFERENCES catalog.confidence_band(code),
  raw_confidence real CHECK (raw_confidence IS NULL OR raw_confidence BETWEEN 0 AND 1),
  label_ciphertext bytea,
  weight real CHECK (weight IS NULL OR weight BETWEEN 0 AND 1),
  temporal_start timestamptz,
  temporal_end timestamptz,
  content_hash bytea NOT NULL,
  object_version integer NOT NULL CHECK (object_version > 0),
  valid_from_commit_id uuid NOT NULL,
  supersedes_edge_id uuid,
  extensions jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, branch_id, edge_id),
  FOREIGN KEY (workspace_id, graph_id, branch_id, from_node_id)
    REFERENCES graph.node_current(workspace_id, graph_id, branch_id, node_id),
  FOREIGN KEY (workspace_id, graph_id, branch_id, to_node_id)
    REFERENCES graph.node_current(workspace_id, graph_id, branch_id, node_id),
  FOREIGN KEY (workspace_id, graph_id, valid_from_commit_id)
    REFERENCES graph.commit(workspace_id, graph_id, commit_id),
  CHECK (from_node_id <> to_node_id),
  CHECK (temporal_end IS NULL OR temporal_start IS NULL OR temporal_end >= temporal_start),
  CHECK (jsonb_typeof(extensions) = 'object')
) PARTITION BY HASH (workspace_id);

-- Two adjacency indexes make one-hop expansion fast in either direction.
CREATE INDEX edge_outgoing_idx
  ON graph.edge_current
  (workspace_id, graph_id, branch_id, from_node_id, review_state_code, edge_type_code, to_node_id)
  INCLUDE (edge_id, confidence_band_code, weight, updated_at);

CREATE INDEX edge_incoming_idx
  ON graph.edge_current
  (workspace_id, graph_id, branch_id, to_node_id, review_state_code, edge_type_code, from_node_id)
  INCLUDE (edge_id, confidence_band_code, weight, updated_at);

CREATE UNIQUE INDEX edge_semantic_dedupe_idx
  ON graph.edge_current
  (workspace_id, graph_id, branch_id, edge_type_code, from_node_id, to_node_id, content_hash)
  WHERE review_state_code <> 5;

-- Append-only object revision history. Payload is encrypted canonical JSON for the object version.
CREATE TABLE graph.node_revision (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  node_id uuid NOT NULL,
  object_version integer NOT NULL CHECK (object_version > 0),
  commit_id uuid NOT NULL,
  action smallint NOT NULL CHECK (action BETWEEN 1 AND 6),
  state_ciphertext bytea NOT NULL,
  state_hash bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, node_id, object_version),
  FOREIGN KEY (workspace_id, graph_id, commit_id)
    REFERENCES graph.commit(workspace_id, graph_id, commit_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX node_revision_commit_idx
  ON graph.node_revision (workspace_id, graph_id, commit_id, node_id);

CREATE TABLE graph.edge_revision (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  edge_id uuid NOT NULL,
  object_version integer NOT NULL CHECK (object_version > 0),
  commit_id uuid NOT NULL,
  action smallint NOT NULL CHECK (action BETWEEN 1 AND 6),
  state_ciphertext bytea NOT NULL,
  state_hash bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, edge_id, object_version),
  FOREIGN KEY (workspace_id, graph_id, commit_id)
    REFERENCES graph.commit(workspace_id, graph_id, commit_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX edge_revision_commit_idx
  ON graph.edge_revision (workspace_id, graph_id, commit_id, edge_id);

-- Exact source provenance.
CREATE TABLE graph.evidence_link (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  evidence_link_id uuid NOT NULL DEFAULT gen_random_uuid(),
  target_kind smallint NOT NULL CHECK (target_kind IN (1,2)), -- 1=node, 2=edge
  target_id uuid NOT NULL,
  story_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  segment_id uuid,
  start_offset integer,
  end_offset integer,
  excerpt_hash bytea,
  evidence_role smallint NOT NULL CHECK (evidence_role BETWEEN 1 AND 5),
  directness smallint NOT NULL CHECK (directness BETWEEN 1 AND 3),
  independence_group text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, evidence_link_id),
  FOREIGN KEY (workspace_id, story_id, revision_id)
    REFERENCES source.story_revision(workspace_id, story_id, revision_id),
  CHECK ((start_offset IS NULL AND end_offset IS NULL) OR
         (start_offset >= 0 AND end_offset > start_offset))
) PARTITION BY HASH (workspace_id);

CREATE INDEX evidence_target_idx
  ON graph.evidence_link (workspace_id, graph_id, target_kind, target_id, evidence_role)
  INCLUDE (revision_id, segment_id, start_offset, end_offset, directness);

CREATE INDEX evidence_source_idx
  ON graph.evidence_link (workspace_id, revision_id, segment_id, target_kind, target_id);

CREATE TABLE graph.node_ontology_link (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  node_id uuid NOT NULL,
  concept_id text NOT NULL,
  ontology_version text NOT NULL,
  mapping_type smallint NOT NULL CHECK (mapping_type BETWEEN 1 AND 5),
  review_state_code smallint NOT NULL REFERENCES catalog.review_state(code),
  confidence_band_code smallint NOT NULL REFERENCES catalog.confidence_band(code),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, branch_id, node_id, concept_id, ontology_version),
  FOREIGN KEY (workspace_id, graph_id, branch_id, node_id)
    REFERENCES graph.node_current(workspace_id, graph_id, branch_id, node_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX ontology_nodes_idx
  ON graph.node_ontology_link
  (workspace_id, concept_id, review_state_code, graph_id, branch_id, node_id);

-- Periodic snapshots bound replay cost; snapshots remain rebuildable from commits/revisions.
CREATE TABLE graph.snapshot (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  snapshot_id uuid NOT NULL DEFAULT gen_random_uuid(),
  commit_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence > 0),
  storage_key text NOT NULL,
  encryption_key_ref text NOT NULL,
  content_hash bytea NOT NULL,
  node_count bigint NOT NULL,
  edge_count bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, snapshot_id),
  UNIQUE (workspace_id, graph_id, branch_id, sequence),
  FOREIGN KEY (workspace_id, graph_id, commit_id)
    REFERENCES graph.commit(workspace_id, graph_id, commit_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX snapshot_restore_idx
  ON graph.snapshot (workspace_id, graph_id, branch_id, sequence DESC);

-- Collaboration: durable ACL, comments, and review. Presence/cursors belong in ephemeral storage.
CREATE TABLE collaboration.graph_acl (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  principal_type smallint NOT NULL CHECK (principal_type IN (1,2)), -- user or share-package
  principal_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('owner','editor','commenter','viewer')),
  granted_by uuid NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz,
  revoked_at timestamptz,
  PRIMARY KEY (workspace_id, graph_id, principal_type, principal_id),
  FOREIGN KEY (workspace_id, graph_id) REFERENCES graph.graph(workspace_id, graph_id)
) PARTITION BY HASH (workspace_id);

CREATE TABLE collaboration.comment (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  comment_id uuid NOT NULL DEFAULT gen_random_uuid(),
  target_kind smallint NOT NULL CHECK (target_kind BETWEEN 1 AND 4),
  target_id uuid NOT NULL,
  parent_comment_id uuid,
  body_ciphertext bytea NOT NULL,
  status text NOT NULL CHECK (status IN ('open','resolved','deleted')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_by uuid,
  resolved_at timestamptz,
  PRIMARY KEY (workspace_id, graph_id, comment_id),
  FOREIGN KEY (workspace_id, graph_id) REFERENCES graph.graph(workspace_id, graph_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX comment_target_idx
  ON collaboration.comment (workspace_id, graph_id, target_kind, target_id, status, created_at);

-- Durable AI orchestration state and exact content-free retrieval manifests.
CREATE TABLE reasoning.ai_job (
  workspace_id uuid NOT NULL,
  job_id uuid NOT NULL DEFAULT gen_random_uuid(),
  graph_id uuid,
  branch_id uuid,
  service_name text NOT NULL,
  contract_version text NOT NULL,
  status text NOT NULL CHECK (status IN ('queued','running','waiting_review','succeeded','partial','abstained','failed','cancelled')),
  safety_directive smallint NOT NULL,
  base_sequence bigint,
  idempotency_key text NOT NULL,
  attempt_count integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  error_code text,
  retryable boolean,
  input_token_count integer,
  output_token_count integer,
  cost_microunits bigint,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  started_at timestamptz,
  completed_at timestamptz,
  PRIMARY KEY (workspace_id, job_id),
  UNIQUE (workspace_id, service_name, idempotency_key)
) PARTITION BY HASH (workspace_id);

CREATE INDEX ai_job_scheduler_idx
  ON reasoning.ai_job (status, next_attempt_at, created_at)
  WHERE status IN ('queued','failed');

CREATE INDEX ai_job_graph_idx
  ON reasoning.ai_job (workspace_id, graph_id, created_at DESC)
  WHERE graph_id IS NOT NULL;

CREATE TABLE reasoning.context_manifest (
  workspace_id uuid NOT NULL,
  manifest_id uuid NOT NULL DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL,
  scope_type smallint NOT NULL,
  manifest_hash bytea NOT NULL,
  estimated_tokens integer NOT NULL CHECK (estimated_tokens >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, manifest_id),
  FOREIGN KEY (workspace_id, job_id) REFERENCES reasoning.ai_job(workspace_id, job_id)
) PARTITION BY HASH (workspace_id);

CREATE TABLE reasoning.context_manifest_item (
  workspace_id uuid NOT NULL,
  manifest_id uuid NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  resource_type smallint NOT NULL,
  resource_id uuid NOT NULL,
  resource_version bigint,
  selection_reason smallint NOT NULL,
  sensitivity_code smallint NOT NULL REFERENCES catalog.sensitivity_class(code),
  token_estimate integer NOT NULL CHECK (token_estimate >= 0),
  PRIMARY KEY (workspace_id, manifest_id, ordinal),
  FOREIGN KEY (workspace_id, manifest_id)
    REFERENCES reasoning.context_manifest(workspace_id, manifest_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX manifest_resource_idx
  ON reasoning.context_manifest_item (workspace_id, resource_type, resource_id, manifest_id);

-- Explicit long-term memory. Current rows are a projection over append-only revisions.
CREATE TABLE memory.knowledge_current (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  knowledge_id uuid NOT NULL DEFAULT gen_random_uuid(),
  knowledge_type smallint NOT NULL CHECK (knowledge_type BETWEEN 1 AND 7),
  status text NOT NULL CHECK (status IN ('active','stale','superseded','rejected')),
  content_ciphertext bytea NOT NULL,
  content_hash bytea NOT NULL,
  valid_for_sequence bigint,
  confidence_band_code smallint NOT NULL REFERENCES catalog.confidence_band(code),
  review_state_code smallint NOT NULL REFERENCES catalog.review_state(code),
  object_version integer NOT NULL CHECK (object_version > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, knowledge_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX knowledge_graph_type_idx
  ON memory.knowledge_current
  (workspace_id, graph_id, status, knowledge_type, updated_at DESC);

CREATE TABLE memory.knowledge_dependency (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  knowledge_id uuid NOT NULL,
  resource_type smallint NOT NULL,
  resource_id uuid NOT NULL,
  dependency_role smallint NOT NULL CHECK (dependency_role BETWEEN 1 AND 4),
  PRIMARY KEY (workspace_id, graph_id, knowledge_id, resource_type, resource_id),
  FOREIGN KEY (workspace_id, graph_id, knowledge_id)
    REFERENCES memory.knowledge_current(workspace_id, graph_id, knowledge_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX knowledge_invalidation_idx
  ON memory.knowledge_dependency (workspace_id, resource_type, resource_id, graph_id, knowledge_id);

CREATE TABLE memory.knowledge_revision (
  workspace_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  knowledge_id uuid NOT NULL,
  object_version integer NOT NULL,
  commit_id uuid NOT NULL,
  state_ciphertext bytea NOT NULL,
  state_hash bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, graph_id, knowledge_id, object_version)
) PARTITION BY HASH (workspace_id);

-- Saved views and references are user-owned projections.
CREATE TABLE graph.saved_graph (
  workspace_id uuid NOT NULL,
  saved_graph_id uuid NOT NULL DEFAULT gen_random_uuid(),
  graph_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  sequence bigint NOT NULL,
  save_mode smallint NOT NULL CHECK (save_mode IN (1,2)),
  title_ciphertext bytea NOT NULL,
  description_ciphertext bytea,
  snapshot_id uuid,
  view_state jsonb NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, saved_graph_id),
  FOREIGN KEY (workspace_id, graph_id, branch_id)
    REFERENCES graph.branch(workspace_id, graph_id, branch_id),
  CHECK (jsonb_typeof(view_state) = 'object')
) PARTITION BY HASH (workspace_id);

CREATE INDEX saved_graph_user_idx
  ON graph.saved_graph (workspace_id, created_by, updated_at DESC);

CREATE TABLE graph.saved_reference (
  workspace_id uuid NOT NULL,
  saved_reference_id uuid NOT NULL DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL,
  graph_id uuid,
  target_type smallint NOT NULL,
  target_id uuid NOT NULL,
  reference_type smallint NOT NULL,
  label_ciphertext bytea NOT NULL,
  note_ciphertext bytea,
  external_url_ciphertext bytea,
  access_scope smallint NOT NULL CHECK (access_scope IN (1,2)),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, saved_reference_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX saved_reference_owner_idx
  ON graph.saved_reference (workspace_id, owner_user_id, updated_at DESC);

-- Natural-language graph-command history. Not canonical psychological memory.
CREATE TABLE reasoning.chat_session (
  workspace_id uuid NOT NULL,
  chat_id uuid NOT NULL DEFAULT gen_random_uuid(),
  graph_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('active','closed','archived')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, chat_id),
  FOREIGN KEY (workspace_id, graph_id, branch_id)
    REFERENCES graph.branch(workspace_id, graph_id, branch_id)
) PARTITION BY HASH (workspace_id);

CREATE TABLE reasoning.chat_turn (
  workspace_id uuid NOT NULL,
  chat_id uuid NOT NULL,
  turn_id uuid NOT NULL DEFAULT gen_random_uuid(),
  sequence integer NOT NULL CHECK (sequence > 0),
  actor_type smallint NOT NULL,
  turn_type smallint NOT NULL,
  text_ciphertext bytea,
  question_node_id uuid,
  job_id uuid,
  graph_sequence bigint,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, chat_id, turn_id),
  UNIQUE (workspace_id, chat_id, sequence),
  FOREIGN KEY (workspace_id, chat_id)
    REFERENCES reasoning.chat_session(workspace_id, chat_id)
) PARTITION BY HASH (workspace_id);

-- Rebuildable lexical search projection. A worker decrypts authorized content into this protected plane.
CREATE TABLE search.document (
  workspace_id uuid NOT NULL,
  document_id uuid NOT NULL DEFAULT gen_random_uuid(),
  graph_id uuid,
  branch_id uuid,
  resource_type smallint NOT NULL,
  resource_id uuid NOT NULL,
  resource_version bigint NOT NULL,
  language_config regconfig NOT NULL DEFAULT 'simple'::regconfig,
  title text,
  body text,
  search_vector tsvector NOT NULL,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  sensitivity_code smallint NOT NULL REFERENCES catalog.sensitivity_class(code),
  indexed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, document_id),
  UNIQUE (workspace_id, resource_type, resource_id, resource_version),
  CHECK (jsonb_typeof(filters) = 'object')
) PARTITION BY HASH (workspace_id);

CREATE INDEX search_document_fts_idx
  ON search.document USING gin (search_vector);

CREATE INDEX search_document_scope_idx
  ON search.document (workspace_id, graph_id, branch_id, resource_type, indexed_at DESC);

CREATE INDEX search_document_filters_idx
  ON search.document USING gin (filters jsonb_path_ops);

-- Multiple embedding models/dimensions can coexist. Production creates one partial HNSW index per active model.
CREATE TABLE search.embedding (
  workspace_id uuid NOT NULL,
  embedding_id uuid NOT NULL DEFAULT gen_random_uuid(),
  graph_id uuid,
  resource_type smallint NOT NULL,
  resource_id uuid NOT NULL,
  resource_version bigint NOT NULL,
  model_id text NOT NULL,
  dimensions integer NOT NULL CHECK (dimensions > 0 AND dimensions <= 4000),
  embedding halfvec NOT NULL,
  sensitivity_code smallint NOT NULL REFERENCES catalog.sensitivity_class(code),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, embedding_id),
  UNIQUE (workspace_id, resource_type, resource_id, resource_version, model_id),
  CHECK (vector_dims(embedding) = dimensions)
) PARTITION BY HASH (workspace_id);

CREATE INDEX embedding_scope_idx
  ON search.embedding (workspace_id, graph_id, model_id, resource_type);

-- Example for an active 1536-dimensional model; deploy concurrently per physical partition.
-- CREATE INDEX CONCURRENTLY embedding_model_v1_hnsw_idx
--   ON search.embedding USING hnsw ((embedding::halfvec(1536)) halfvec_cosine_ops)
--   WHERE model_id = 'embedding-model-v1' AND dimensions = 1536;

-- Transactional outbox: canonical writes and event publication intent commit atomically.
CREATE TABLE ops.outbox_event (
  workspace_id uuid NOT NULL,
  event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  aggregate_version bigint,
  event_type text NOT NULL,
  schema_version text NOT NULL,
  payload jsonb NOT NULL,
  trace_id text,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  published_at timestamptz,
  attempt_count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, event_id),
  CHECK (jsonb_typeof(payload) = 'object')
) PARTITION BY HASH (workspace_id);

CREATE INDEX outbox_unpublished_idx
  ON ops.outbox_event (available_at, occurred_at, event_id)
  WHERE published_at IS NULL;

CREATE TABLE ops.idempotency_key (
  workspace_id uuid NOT NULL,
  actor_id uuid,
  scope text NOT NULL,
  idempotency_key text NOT NULL,
  request_hash bytea NOT NULL,
  response_status integer,
  response_ref uuid,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id, scope, idempotency_key)
) PARTITION BY HASH (workspace_id);

CREATE INDEX idempotency_expiry_idx ON ops.idempotency_key (expires_at);

-- Security/lifecycle audit is append-only and content-minimized.
CREATE TABLE audit.event (
  workspace_id uuid NOT NULL,
  audit_event_id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  actor_type smallint NOT NULL,
  actor_id uuid,
  target_type text,
  target_id uuid,
  reason_code text,
  trace_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, audit_event_id),
  CHECK (jsonb_typeof(metadata) = 'object')
) PARTITION BY HASH (workspace_id);

CREATE INDEX audit_workspace_time_idx
  ON audit.event (workspace_id, occurred_at DESC, audit_event_id);

CREATE TABLE ops.deletion_tombstone (
  workspace_id uuid NOT NULL,
  tombstone_id uuid NOT NULL DEFAULT gen_random_uuid(),
  resource_type text NOT NULL,
  resource_id uuid NOT NULL,
  requested_by uuid,
  status text NOT NULL CHECK (status IN ('requested','blocked','purging','completed')),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  primary_purged_at timestamptz,
  derivatives_purged_at timestamptz,
  completed_at timestamptz,
  PRIMARY KEY (workspace_id, tombstone_id),
  UNIQUE (workspace_id, resource_type, resource_id)
) PARTITION BY HASH (workspace_id);

CREATE INDEX deletion_work_queue_idx
  ON ops.deletion_tombstone (status, requested_at)
  WHERE status <> 'completed';

-- Tenant isolation defense in depth. Provisioning applies equivalent policy to every tenant partition.
-- The application role must not have BYPASSRLS and must use SET LOCAL app.workspace_id per transaction.
DO $$
DECLARE
  rel regclass;
BEGIN
  FOREACH rel IN ARRAY ARRAY[
    'identity.workspace_membership'::regclass,
    'identity.consent_receipt'::regclass,
    'source.story'::regclass,
    'source.story_revision'::regclass,
    'source.segment'::regclass,
    'graph.graph'::regclass,
    'graph.graph_story'::regclass,
    'graph.branch'::regclass,
    'graph.commit'::regclass,
    'graph.commit_parent'::regclass,
    'graph.patch_set'::regclass,
    'graph.patch_operation'::regclass,
    'graph.node_current'::regclass,
    'graph.edge_current'::regclass,
    'graph.node_revision'::regclass,
    'graph.edge_revision'::regclass,
    'graph.evidence_link'::regclass,
    'graph.node_ontology_link'::regclass,
    'graph.snapshot'::regclass,
    'collaboration.graph_acl'::regclass,
    'collaboration.comment'::regclass,
    'reasoning.ai_job'::regclass,
    'reasoning.context_manifest'::regclass,
    'reasoning.context_manifest_item'::regclass,
    'reasoning.chat_session'::regclass,
    'reasoning.chat_turn'::regclass,
    'memory.knowledge_current'::regclass,
    'memory.knowledge_dependency'::regclass,
    'memory.knowledge_revision'::regclass,
    'graph.saved_graph'::regclass,
    'graph.saved_reference'::regclass,
    'search.document'::regclass,
    'search.embedding'::regclass,
    'ops.outbox_event'::regclass,
    'ops.idempotency_key'::regclass,
    'audit.event'::regclass,
    'ops.deletion_tombstone'::regclass
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', rel);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', rel);
    EXECUTE format(
      'CREATE POLICY workspace_isolation ON %s USING (workspace_id = app.current_workspace_id()) WITH CHECK (workspace_id = app.current_workspace_id())',
      rel
    );
  END LOOP;
END
$$;

-- Representative partition pattern. The ordered
-- 003_provision_core_hash_partitions.sql migration creates and verifies 64
-- co-partitioned children for every parent before application writes begin.
-- CREATE TABLE graph.node_current_p00 PARTITION OF graph.node_current
--   FOR VALUES WITH (MODULUS 64, REMAINDER 0);

COMMIT;
