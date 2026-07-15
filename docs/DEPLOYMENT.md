# Production deployment

Human Atlas is deployed as three independently releasable workloads plus managed data services:

- the Vinext web application on Sites/Cloudflare with D1 and R2 bindings;
- the Fastify API built from `server/Dockerfile` behind an HTTPS load balancer;
- a Temporal worker on the same code release as its workflow/activity definitions;
- PostgreSQL, Temporal, Upstash, R2, identity, model, and telemetry providers configured through secret management.

The API must not be labeled production until every production adapter and the Temporal worker are implemented and exercised in staging. `ADAPTER_MODE=production` is the required release setting; a demo-mode process is never a production fallback.

## Release prerequisites

1. All credentials pasted into chat, tickets, logs, or source have been revoked and replaced.
2. CI passes from a clean checkout using Node `24.12.0` and both package lockfiles.
3. The container image is built once, scanned, signed, and promoted unchanged from staging to production.
4. Database migrations have been rehearsed on a recent restored backup using a direct migration URL.
5. The runtime database role is separate from the migration owner and cannot bypass RLS.
6. Real application/API origins, TLS, identity issuer/audience, rate limits, model budgets, telemetry, and alerting are configured.
7. Temporal workflows and workers use a compatible build ID and have passed replay tests.
8. Backup restore, tenant-isolation, deletion, and provider-failure tests have passed in staging.

## Build and verify

```bash
nvm use
npm run ci:install
npm run check
docker build --pull --tag human-atlas-api:release server
```

Run the image locally with non-secret demo configuration only. Production secrets must be injected by the orchestrator; never pass them as Docker build arguments or bake them into an image layer.

## Configuration classes

Store production values in the deployment secret manager, not `.env` files. Maintain separate staging and production values for:

- process/runtime: `NODE_ENV`, `HOST`, `PORT`, `LOG_LEVEL`, `ADAPTER_MODE`, `AI_MODE`;
- network: exact `CORS_ORIGINS`, public app URL, canonical API URL, and trusted-proxy settings;
- PostgreSQL: least-privileged runtime URL, direct migration URL, pool size, statement/lock/connect timeouts, and TLS policy;
- Temporal: address, namespace, task queue, workflow type, TLS/server-name or API-key material, and worker build ID;
- Upstash and R2: endpoint/bucket identifiers and narrowly scoped credentials;
- encryption: active key identifier/provider plus rotation metadata; never use a model-provider or storage credential as an encryption key;
- identity: provider, issuer/domain, audience/JWKS configuration, server secret, publishable client configuration, and webhook-signing secret where applicable;
- models: provider credentials, approved task aliases, timeouts, retry ceilings, concurrency, and spend limits;
- telemetry: service/release/environment identifiers, OTLP or error-tracker endpoint, and alert routing.

Only variables explicitly intended for the browser may use a public prefix. Provider, database, storage, encryption, and auth server secrets belong exclusively to server/worker runtimes.

## Database release

Follow [the PostgreSQL migration guide](../database/postgresql/README.md). Apply ordered migrations before starting code that requires them. Keep destructive changes in a later contract release after all readers and writers have moved.

The release job must stop on the first SQL error. Never run migrations concurrently. Record migration checksums and completion in the deployment system even though the reference SQL itself does not provide a migration ledger.

## API rollout

1. Build the image from `server/` and record its immutable digest and source revision.
2. Scan the image and generate an SBOM in the delivery platform.
3. Deploy to staging with production adapters but isolated provider projects and data.
4. Verify liveness, dependency readiness, auth, RLS isolation, mutation idempotency, graceful shutdown, and model-provider failure behavior.
5. Deploy a small canary with no automatic demo fallback.
6. Watch error rate, latency, saturation, database pool pressure, Temporal task latency, provider errors, and model cost.
7. Promote gradually; retain the prior image and workflow workers for rollback/replay compatibility.

The container listens on port 4000 by default and runs as the non-root `node` user. Termination grace must exceed the API shutdown and telemetry flush window.

## Web rollout

Deploy the checked-in D1 migration through the hosting control plane before the web worker that uses it. Bind D1 as `DB` and R2 as `ATLAS_FILES`. Configure the real canonical API URL at build/deploy time and verify browser CORS, credentials, and error handling from the deployed origin.

Preview environments must use isolated D1/R2 resources and must never receive production credentials or personal data.

## Temporal rollout

Deploy compatible workers before routing new workflow types to them. Keep old workers available while executions from earlier build IDs remain open. Use replay tests before changing deterministic workflow code. Activity code must have explicit timeouts, retry policies, heartbeats for long calls, idempotent external effects, and cancellation handling.

## Rollback

- Application rollback: restore the previous immutable API/web artifact without reversing an additive database migration.
- Workflow rollback: route compatible build IDs; do not make running histories nondeterministic.
- Database rollback: prefer a forward corrective migration. Restore from backup only for declared data-loss/corruption incidents.
- Credential rollback: never restore revoked credentials; issue another scoped credential instead.

After every rollback, preserve evidence, verify tenant isolation and data integrity, and open an incident review.
