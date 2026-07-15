# PostgreSQL migrations

These migrations are ordered and must be applied with a direct, non-pooled connection owned by a dedicated migration role:

1. `001_core_schema.sql` creates extensions, schemas, canonical parents, indexes, and parent RLS policies.
2. `002_runtime_workspace_state.sql` creates the encrypted state table used by the first production repository adapter and applies forced workspace RLS.
3. `003_provision_core_hash_partitions.sql` creates 64 hash children for every partitioned parent, applies direct-child RLS, and verifies the result before committing.

Run a static completeness check before connecting to a database:

```bash
npm run db:validate
```

Apply migrations in staging first, with `ON_ERROR_STOP` enabled:

```bash
psql "$DATABASE_MIGRATION_URL" -X -v ON_ERROR_STOP=1 -f database/postgresql/001_core_schema.sql
psql "$DATABASE_MIGRATION_URL" -X -v ON_ERROR_STOP=1 -f database/postgresql/002_runtime_workspace_state.sql
psql "$DATABASE_MIGRATION_URL" -X -v ON_ERROR_STOP=1 -f database/postgresql/003_provision_core_hash_partitions.sql
```

The selected service must support PostgreSQL 16+, `pgcrypto`, `vector`, row-level security, declarative hash partitioning, and the relation/index count created by 35 parents × 64 children. Qualify those limits and migration duration before production.

## Runtime role

Do not run the API with the migration owner. Create a login role without `SUPERUSER` or `BYPASSRLS`, grant only the required schema/table/sequence privileges, and configure the API with that runtime URL. The repository must begin a transaction and set `app.workspace_id` locally before touching tenant data. Never use a session-level workspace setting.

At minimum, the current repository requires:

```sql
GRANT USAGE ON SCHEMA app, human_atlas_runtime TO human_atlas_app;
GRANT SELECT, INSERT, UPDATE ON human_atlas_runtime.workspace_state TO human_atlas_app;
```

Use the actual runtime role name provisioned by infrastructure; do not create or grant it from an application migration.

## Post-migration verification

Verify every declared parent has exactly 64 children and that all children force RLS:

```sql
SELECT parent_namespace.nspname AS parent_schema,
       parent.relname AS parent_table,
       count(*) AS child_count,
       count(*) FILTER (WHERE child.relrowsecurity AND child.relforcerowsecurity) AS forced_rls_count
  FROM pg_inherits AS inheritance
  JOIN pg_class AS parent ON parent.oid = inheritance.inhparent
  JOIN pg_namespace AS parent_namespace ON parent_namespace.oid = parent.relnamespace
  JOIN pg_class AS child ON child.oid = inheritance.inhrelid
 WHERE parent.relkind = 'p'
 GROUP BY parent_namespace.nspname, parent.relname
 ORDER BY parent_namespace.nspname, parent.relname;
```

Test with the runtime role that a transaction with no `app.workspace_id` sees no tenant rows, the matching workspace can read/write its row, and a different workspace cannot. Rehearse backup restoration and rerun these checks against the restored staging database before launch.
