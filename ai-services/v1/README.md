# Human Atlas AI Service Schemas v1

- `bundle.schema.json` contains shared contracts plus request and response definitions for ten AI services.
- Twenty entrypoint files expose one request and response schema per service.
- External `$ref` values point to `https://schemas.humanatlas.ai/v1/bundle.schema.json` for canonical Human Atlas resources.
- AI output is untrusted until schema, authorization, evidence, graph, and safety validation passes.

The service design and evaluation requirements are documented in `HUMAN_ATLAS_AI_SERVICES.md` at the workspace root.

