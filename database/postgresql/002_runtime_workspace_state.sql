-- Encrypted runtime state used by the first production AtlasRepository adapter.
-- The migration owner and runtime role must be different roles in production.

BEGIN;

CREATE SCHEMA IF NOT EXISTS human_atlas_runtime;
REVOKE ALL ON SCHEMA human_atlas_runtime FROM PUBLIC;

CREATE TABLE human_atlas_runtime.workspace_state (
  workspace_id uuid PRIMARY KEY,
  state_ciphertext bytea NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

REVOKE ALL ON TABLE human_atlas_runtime.workspace_state FROM PUBLIC;

ALTER TABLE human_atlas_runtime.workspace_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE human_atlas_runtime.workspace_state FORCE ROW LEVEL SECURITY;

CREATE POLICY workspace_isolation
  ON human_atlas_runtime.workspace_state
  USING (workspace_id = app.current_workspace_id())
  WITH CHECK (workspace_id = app.current_workspace_id());

COMMENT ON TABLE human_atlas_runtime.workspace_state IS
  'Workspace-scoped, application-encrypted repository state. Runtime access requires SET LOCAL app.workspace_id.';

COMMIT;
