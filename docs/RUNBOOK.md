# Production operations runbook

## Service objectives and ownership

Before launch, assign an on-call owner and define numeric objectives for availability, API latency, workflow completion time, recovery point, and recovery time. Every alert needs a dashboard, an immediate mitigation, and an escalation target. Alerts without an owner must not page.

## First response

1. Declare severity, incident lead, communications lead, and timestamp.
2. Confirm the affected environment, release digest, regions, tenants, and data classes.
3. Check API readiness, error rate/latency, database connections and locks, Temporal queue/backlog, Upstash/R2 errors, identity errors, model-provider failures, and recent deploys.
4. Stop the blast radius: pause rollout, disable the failing provider/task alias, reduce concurrency, or make the affected write path unavailable.
5. Preserve logs, traces, audit records, workflow IDs, database evidence, and deployment metadata. Never paste tokens or private narrative content into incident channels.

## API unavailable or unready

- If liveness fails, verify process/container status, memory/CPU limits, bind address, and startup configuration.
- If readiness fails, identify the dependency check responsible; do not route traffic to an instance with a failed canonical store or identity dependency.
- Check connection-pool exhaustion and database/Temporal network policy before restarting.
- Restart only after capturing evidence. Repeated restarts without diagnosis can amplify workflow retries or exhaust providers.
- Roll back the release if failures began with the deploy and migrations are backward compatible.

## PostgreSQL and RLS

- Track pool saturation, query latency, lock waits, deadlocks, replica lag, disk, autovacuum, freeze age, and partition/index growth.
- For suspected tenant leakage, immediately disable affected reads/writes, preserve query/audit evidence, and treat it as a security incident.
- Verify the API uses the non-owner, non-`BYPASSRLS` runtime role and `SET LOCAL app.workspace_id` is transaction-scoped.
- Never repair data while connected as the application role. Use an audited break-glass role with explicit workspace predicates and peer review.
- Run cross-workspace RLS checks after every migration and restored-backup rehearsal.

## Temporal backlog or stuck workflows

- Inspect task-queue pollers, schedule-to-start latency, workflow/activity failures, retry state, and worker build compatibility.
- Restore worker capacity before resetting executions.
- Do not terminate workflows in bulk without a documented reconciliation plan for external effects.
- Use signals/cancellation or a versioned repair workflow where supported; retain history for audit.

## Model-provider degradation

- Disable only the affected task alias/provider through configuration.
- Enforce timeout, retry, concurrency, and spend ceilings; avoid retry storms across providers.
- Do not silently present deterministic demo output as a successful live result.
- Preserve provider request IDs and redacted metadata, never prompts containing private narrative unless the approved incident process explicitly permits it.

## Credential exposure

1. Revoke the credential at the provider; editing `.env` is not revocation.
2. Issue a narrower replacement and update the secret manager.
3. Roll workloads and verify the old credential no longer works.
4. Review access logs from the earliest possible exposure time.
5. Scan source history, artifacts, logs, tickets, chat, and backups; purge where supported.
6. Document affected data and complete notification obligations with security/legal owners.

## Backup and restore

- Enable PostgreSQL point-in-time recovery and provider-independent periodic exports according to the data-retention policy.
- Version R2 objects where appropriate and protect backup credentials separately from runtime credentials.
- D1 and Temporal retention/backup behavior must be documented for the selected plans.
- Restore into an isolated staging account on a schedule. Validate migration state, row counts, ciphertext integrity, RLS isolation, sampled workflows, and application reads.
- A backup is not accepted until a timed restore meets the declared RPO/RTO.

## Data deletion

Deletion must cover canonical rows, encrypted state, R2 objects, D1 metadata, search/vector projections, caches, workflow-visible data, exports, and backups according to policy. Record tombstone progress without copying the deleted narrative into logs. Verify completion using stable resource identifiers and retain only the minimum legally required audit record.

## Post-incident

Within the agreed review window, produce a blameless timeline, root cause, contributing controls, data impact, customer communication, and owned corrective actions with due dates. Add a regression test or monitoring assertion for every technically preventable recurrence.
