-- Drop saved views and saved references (feature removed).
-- Safe for databases that already applied 001_core_schema.sql.

DROP TABLE IF EXISTS graph.saved_reference CASCADE;
DROP TABLE IF EXISTS graph.saved_graph CASCADE;
