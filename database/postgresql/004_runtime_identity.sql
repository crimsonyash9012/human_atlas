BEGIN;

CREATE TABLE IF NOT EXISTS human_atlas_runtime.user_identity (
    provider text NOT NULL,
    provider_subject text NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (provider, provider_subject)
);

CREATE TABLE IF NOT EXISTS human_atlas_runtime.workspace_identity (
    provider text NOT NULL,
    provider_workspace_id text NOT NULL,
    workspace_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (provider, provider_workspace_id)
);

CREATE TABLE IF NOT EXISTS human_atlas_runtime.workspace_membership (
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text NOT NULL,
    status text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (workspace_id, user_id)
);

COMMIT;
