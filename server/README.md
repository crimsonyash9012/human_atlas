# Human Atlas API

Fastify + TypeScript API for the Human Atlas graph client. It follows the repository's PRD, software architecture, database architecture, schema specification, AI-service contract, and reasoning-engine invariants.

The default adapter is an in-memory, deterministic demo. It needs no database, Upstash, R2, Temporal, identity-provider, or model credentials. Its data resets whenever the process restarts.

`AI_MODE=auto` uses the deterministic gateway in demo mode. Production is fail-closed and requires `AI_MODE=live`, complete provider credentials, and explicit task aliases. Live model IDs remain runtime configuration rather than application constants.

## Run locally

Node.js 20 or newer is required.

```bash
cd server
npm install
npm run dev
```

The API listens on `http://127.0.0.1:4000`. Copy `.env.example` to `.env` only when overriding defaults; `dotenv` loads it automatically.

`TEMPORAL_ADDRESS` alone does not change demo startup. Set `DEMO_USE_TEMPORAL=true` explicitly when testing the Temporal client locally.

Useful checks after dependencies are installed:

```bash
npm run check
npm run build
npm start
```

The production container is built from the server directory so the build context cannot include repository-level credentials or artifacts:

```bash
docker build --pull --tag human-atlas-api:local .
```

The image uses the repository-pinned Node release, contains production dependencies plus compiled output only, runs as a non-root user, and exposes port 4000. Inject runtime configuration through the deployment secret manager; never use build arguments for credentials. See `../docs/DEPLOYMENT.md` before promoting an image.

### Ontology mapping

`ontology_concept_ids` is populated by a deterministic dictionary + pre-computed embedding-distance lookup (`src/infrastructure/ontology-index.ts`), never a model call. It reads two JSON artifacts produced offline by [`ontology/scripts/build_embeddings.py`](../ontology/scripts/build_embeddings.py) from `ONTOLOGY_COMPILED_DIR` (default `./ontology/compiled`). If those artifacts are absent, the server starts normally and `ontology_concept_ids` stays `[]`.

Because the Docker build context is intentionally scoped to `server/` (see above), the compiled artifacts must be staged at `server/ontology/compiled/` before running `docker build`; [`deploy.sh`](./deploy.sh) does this automatically. `server/ontology/compiled/` is gitignored except for a `.gitkeep` placeholder, so a plain `docker build` always succeeds even without the artifacts.

## Demo identity and data

Demo requests default to `user_demo` in `workspace_demo`. The optional `X-Demo-User-Id` and `X-Workspace-Id` headers let local clients exercise identity/workspace mapping. Cross-workspace reads are rejected.

Seed graph IDs:

- `graph_reflection` — the larger evidence-linked graph, currently at version 3
- `graph_transition` — a smaller career-transition graph, currently at version 1

Start with:

```bash
curl http://127.0.0.1:4000/v1/graphs
curl 'http://127.0.0.1:4000/v1/graphs/graph_reflection/neighborhood?seed_node_ids=node_criticism_pattern&max_hops=1'
curl http://127.0.0.1:4000/v1/graphs/graph_reflection/inspector/node_criticism_pattern
```

Every externally retried mutation requires `Idempotency-Key`. A semantic edit also requires the current `base_graph_version`:

```bash
curl -X POST http://127.0.0.1:4000/v1/graphs/graph_reflection/commands \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: rename-demo-1' \
  -d '{
    "command_id":"command_rename_1",
    "base_graph_version":3,
    "operation_type":"rename_graph",
    "payload":{"title":"Feedback and curiosity"}
  }'
```

A stale base version returns HTTP 409 with `VERSION_CONFLICT` and `current_resource_version`. Reusing an idempotency key with different content returns `IDEMPOTENCY_MISMATCH`.

## Deterministic AI workflow

Expansion and question routes create a durable-job-shaped record plus an immutable proposed patch. Canonical graph state is unchanged until the patch is reviewed.

```bash
curl -X POST http://127.0.0.1:4000/v1/graphs/graph_reflection/expansions \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: expansion-demo-1' \
  -d '{
    "base_graph_version":3,
    "expansion_type":"contrast",
    "target_node_ids":["node_criticism_pattern"]
  }'
```

The response links to the job, progress stream, and patch. The demo workflow emits completed semantic stages immediately: `queued`, `policy_check`, `compiling`, optional `reasoning`, `assembling`, `validating`, and `ready_for_review`. `node_detail` and `temporal` demonstrate a valid Layer 2 skip, so no fabricated `reasoning` stage is emitted.

Progress is SSE by default:

```bash
curl -N http://127.0.0.1:4000/v1/jobs/JOB_ID/events
```

For tests or clients that cannot consume SSE, request JSON:

```bash
curl 'http://127.0.0.1:4000/v1/jobs/JOB_ID/events?format=json'
```

Patch review accepts per-operation decisions: `accept`, `edit_and_accept`, `reject`, `defer`, or `request_more_evidence`. Accepting operations commits one new graph version; rejecting/defering does not silently mutate canonical graph state.

## Implemented `/v1` surface

- `GET /health/live`, `GET /health/ready`, `GET /health`, `GET /v1/health`, `GET /v1/workspace`
- `GET /v1/graphs`, `POST /v1/graphs`, `GET /v1/graphs/:graphId`
- `GET /v1/graphs/:graphId/neighborhood` (hard maximum two hops and 100 nodes)
- `GET /v1/graphs/:graphId/inspector/:objectId`
- `POST /v1/graphs/:graphId/commands`
- `POST /v1/graphs/:graphId/expansions`, `POST /v1/graphs/:graphId/questions`
- `GET /v1/jobs/:jobId`, `GET /v1/jobs/:jobId/events`
- `GET /v1/graphs/:graphId/patches/:patchId`
- `POST /v1/graphs/:graphId/patches/:patchId/reviews`
- `GET /v1/graphs/:graphId/versions`, `POST /v1/graphs/:graphId/restore`
- `GET /v1/search?q=...`

List and projection routes use opaque cursor pagination. Errors use one safe envelope with a stable code, request ID, retryability, field issues, and current version on conflicts. Source text, prompts, provider details, secrets, and stack traces are never returned.

## Adapter boundaries

`src/application/ports.ts` keeps the API/domain layer independent of infrastructure:

- `AtlasRepository` → PostgreSQL + Drizzle, using workspace RLS, branch/version predicates, typed operation deltas, revision history, and a relational outbox
- `DurableWorkflowEngine` → Temporal workflows/activities for the three-layer AI pipeline
- `EphemeralStore` → Upstash Redis through `@upstash/redis` for rate limits, brief locks, and idempotency response caching
- `ObjectStore` → Cloudflare R2 through `@aws-sdk/client-s3`
- `IdentityProvider` → Clerk or Auth0, mapped to internal user/workspace IDs
- `ModelGateway` → Groq compiler, OpenRouter/DeepSeek reasoner, and Google Gen AI responder

`src/infrastructure/upstash-ephemeral-store.ts` implements distributed TTL storage and an atomic rate-limit counter. `r2-object-store.ts` signs private R2 S3 requests, `clerk-identity-provider.ts` verifies Clerk JWT signatures and claims before resolving provider IDs to internal UUID identities, and `provider-model-gateway.ts` routes compiler/reasoner/response tasks to Groq, OpenRouter, and Google respectively.

Production composition uses `createProductionDependencies(config, core)` from `src/infrastructure/production-dependencies.ts`. The `core` argument deliberately requires a canonical Postgres `AtlasRepository`, durable workflow engine, Clerk-to-internal identity resolver, and health probes. `buildApp` rejects demo dependencies under a production label and rejects production dependencies without health checks.

## Production configuration

Production startup requires `NODE_ENV=production`, `ADAPTER_MODE=production`, `AI_MODE=live`, exact HTTPS `CORS_ORIGINS`/`CLERK_AUTHORIZED_PARTIES`, trusted proxy CIDRs, fail-closed rate limiting, Postgres, Upstash, R2, Clerk, TLS-enabled Temporal, all three model-provider keys, and every task model alias. See `.env.example` for the complete key list. Validation errors name missing variables but never include their values.

Use separate least-privilege runtime and migration database roles. Rotate credentials through the provider consoles and inject them through the deployment secret manager; do not paste production values into source control, issue trackers, logs, or chat. `CLERK_JWT_KEY` enables networkless token verification and is recommended; otherwise the adapter refreshes Clerk JWKS using the backend API. Production composition wraps R2 in AES-256-GCM application encryption using `DATA_ENCRYPTION_KEY` and a rotation-aware key ID; the key must decode to exactly 32 bytes.

The liveness endpoint only confirms that the process can respond. Readiness probes every registered dependency, returns HTTP 503 for failed critical dependencies, and reports optional provider/workflow failures as degraded without returning private error details. API requests are rate-limited through the configured `EphemeralStore`; production refuses `RATE_LIMIT_FAIL_OPEN=true`.

Production commits should persist typed deltas atomically, advance the graph head/version under an optimistic predicate, and append an outbox row. R2 snapshots remain asynchronous rebuildable projections rather than hot-path canonical writes.

## JSON Schema types

The hand-written domain types mirror the public v1 vocabulary while keeping API projection types explicit. To regenerate a baseline from the canonical bundle:

```bash
npm run generate:types
```

This resolves each public entry against its local bundle and writes core contracts under `src/generated/core/` plus AI-service contracts under `src/generated/ai-services/`. Generated output should be reviewed and wrapped at the domain boundary; do not edit the canonical root schemas from this package.
