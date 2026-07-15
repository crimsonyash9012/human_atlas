-- Provision the co-partitioned tenant tables declared by 001_core_schema.sql.
-- Human Atlas starts with 64 hash partitions per parent. Changing the modulus
-- later is an explicit online data-migration project, not a configuration edit.

BEGIN;

CREATE OR REPLACE FUNCTION app.provision_core_hash_partitions(p_modulus integer)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, app
AS $$
DECLARE
  parent_table regclass;
  parent_schema name;
  parent_name name;
  parent_qualified text;
  child_name name;
  child_qualified text;
  child_oid oid;
  child_count integer;
  secured_child_count integer;
  remainder_index integer;
  suffix_width integer;
BEGIN
  IF p_modulus < 2 OR p_modulus > 256 THEN
    RAISE EXCEPTION 'Hash partition modulus must be between 2 and 256 (received %).', p_modulus;
  END IF;

  -- Prevent two release jobs from provisioning the same parents concurrently.
  PERFORM pg_advisory_xact_lock(hashtextextended('human-atlas-core-hash-partitions', 0));
  suffix_width := greatest(2, length((p_modulus - 1)::text));

  FOREACH parent_table IN ARRAY ARRAY[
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
    'memory.knowledge_current'::regclass,
    'memory.knowledge_dependency'::regclass,
    'memory.knowledge_revision'::regclass,
    'graph.saved_graph'::regclass,
    'graph.saved_reference'::regclass,
    'reasoning.chat_session'::regclass,
    'reasoning.chat_turn'::regclass,
    'search.document'::regclass,
    'search.embedding'::regclass,
    'ops.outbox_event'::regclass,
    'ops.idempotency_key'::regclass,
    'audit.event'::regclass,
    'ops.deletion_tombstone'::regclass
  ]
  LOOP
    SELECT namespace.nspname, relation.relname
      INTO STRICT parent_schema, parent_name
      FROM pg_class AS relation
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
     WHERE relation.oid = parent_table
       AND relation.relkind = 'p';

    parent_qualified := format('%I.%I', parent_schema, parent_name);

    FOR remainder_index IN 0..(p_modulus - 1)
    LOOP
      child_name := parent_name || '_p' || lpad(remainder_index::text, suffix_width, '0');
      child_qualified := format('%I.%I', parent_schema, child_name);
      child_oid := to_regclass(child_qualified);

      IF child_oid IS NULL THEN
        EXECUTE format(
          'CREATE TABLE %s PARTITION OF %s FOR VALUES WITH (MODULUS %s, REMAINDER %s)',
          child_qualified,
          parent_qualified,
          p_modulus,
          remainder_index
        );
        child_oid := to_regclass(child_qualified);
      ELSIF NOT EXISTS (
        SELECT 1
          FROM pg_inherits
         WHERE inhparent = parent_table
           AND inhrelid = child_oid
      ) THEN
        RAISE EXCEPTION 'Expected partition name % is already used by an unrelated relation.', child_qualified;
      END IF;

      -- Parent policies protect normal parent access. Child policies preserve
      -- isolation even if an operational role queries a child directly.
      EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', child_qualified);
      EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', child_qualified);

      IF NOT EXISTS (
        SELECT 1
          FROM pg_policy
         WHERE polrelid = child_oid
           AND polname = 'workspace_isolation'
      ) THEN
        EXECUTE format(
          'CREATE POLICY workspace_isolation ON %s USING (workspace_id = app.current_workspace_id()) WITH CHECK (workspace_id = app.current_workspace_id())',
          child_qualified
        );
      END IF;
    END LOOP;

    SELECT count(*)::integer
      INTO child_count
      FROM pg_inherits
     WHERE inhparent = parent_table;

    IF child_count <> p_modulus THEN
      RAISE EXCEPTION 'Parent % has % partitions; expected exactly %.', parent_qualified, child_count, p_modulus;
    END IF;

    SELECT count(*)::integer
      INTO secured_child_count
      FROM pg_inherits AS inheritance
      JOIN pg_class AS child ON child.oid = inheritance.inhrelid
     WHERE inheritance.inhparent = parent_table
       AND child.relrowsecurity
       AND child.relforcerowsecurity
       AND EXISTS (
         SELECT 1
           FROM pg_policy AS policy
          WHERE policy.polrelid = child.oid
            AND policy.polname = 'workspace_isolation'
       );

    IF secured_child_count <> p_modulus THEN
      RAISE EXCEPTION 'Parent % has % secured partitions; expected %.', parent_qualified, secured_child_count, p_modulus;
    END IF;
  END LOOP;
END
$$;

COMMENT ON FUNCTION app.provision_core_hash_partitions(integer) IS
  'Migration-only provisioner for co-partitioned, workspace-scoped core tables.';

SELECT app.provision_core_hash_partitions(64);

REVOKE ALL ON FUNCTION app.provision_core_hash_partitions(integer) FROM PUBLIC;

COMMIT;
