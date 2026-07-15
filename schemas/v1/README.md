# Human Atlas JSON Schemas v1

This directory contains the production contract baseline for Human Atlas.

- `bundle.schema.json` is the canonical compound schema document.
- The other 15 files are public entry points referencing definitions in the bundle.
- Dialect: JSON Schema Draft 2020-12.
- Canonical schema ID base: `https://schemas.humanatlas.ai/v1/`.

## Validation status

- 16 JSON documents parse successfully.
- 15 requested public entry points are present.
- The bundle contains 38 shared and resource definitions.
- Every local `$ref` resolves to a bundled definition.

## Integration rule

Use the resource-specific entry point at API and event boundaries. Use the bundle when a validator supports compound schema documents. Domain services must also enforce referential integrity, authorization, version conflicts, evidence validity, and safety rules described in `HUMAN_ATLAS_JSON_SCHEMA_SPEC.md`.

