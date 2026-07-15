# Security policy

Human Atlas handles highly sensitive personal narrative and inferred relationship/psychology data. Treat source text, graph content, embeddings, exports, identity mappings, prompts, and model responses as confidential even when a development fixture is fictional.

## Reporting a vulnerability

Report vulnerabilities privately through the repository host's Security/Advisories interface. Do not open a public issue and do not include real user narratives, access tokens, private keys, or production database extracts in a report. If private advisories are unavailable, contact the maintainers through an established private channel and request a secure intake method before sending details.

Include the affected revision/environment, impact, minimal reproduction using synthetic data, and any evidence of active exploitation. Maintainers should acknowledge receipt within two business days, provide a triage update within five business days, and coordinate disclosure after a fix is available.

## Supported versions

Until the first stable release, only the latest deployed production revision receives security fixes. Production launch is blocked until an accountable security contact, incident owner, data-retention policy, and breach-notification process are recorded outside this repository.

## Mandatory controls

- Never commit `.env` files, credentials, private keys, production exports, or personal narrative fixtures.
- Revoke any secret exposed in source, logs, chat, screenshots, tickets, or build artifacts. Rotation without revocation is insufficient.
- Use separate provider projects and credentials per environment, scoped to the minimum resources and operations.
- Keep migration-owner, runtime, worker, support, and break-glass identities separate. The runtime database role must not own tables or bypass RLS.
- Verify identity cryptographically, map the provider subject to internal membership, and authorize every workspace operation server-side.
- Encrypt sensitive content in transit and at rest; use application-level authenticated encryption and managed key rotation where the threat model requires provider separation.
- Do not log request bodies, prompts, narrative excerpts, ciphertext keys, authorization headers, cookies, provider payloads, or model reasoning traces.
- Apply rate limits, size limits, timeouts, idempotency, provider budgets, and abuse monitoring before enabling live AI calls.
- Run secret scanning, locked dependency installation, typechecking, linting, tests, migration validation, builds, dependency auditing, image scanning, and an SBOM in the release pipeline.
- Test cross-workspace denial at both repository and database/RLS boundaries.

## Dependency and supply-chain policy

Lockfiles are mandatory. CI uses `npm ci`; dependency changes must be reviewed with their transitive and runtime impact. Automated update pull requests do not bypass review or tests. Production images must be built from a clean revision, run as non-root, contain no build credentials, and be promoted by immutable digest.

GitHub Actions should be restricted to approved publishers and pinned to reviewed revisions according to the repository governance policy. Treat changes to workflows, lockfiles, migrations, auth, encryption, logging/redaction, and deployment configuration as security-sensitive review areas.

## Data handling

Use synthetic content in development and CI. Production data must not enter local developer environments. Support access requires explicit user/incident authorization, least privilege, time bounds, and an audit trail. Deletion, export, backup, and restore behavior must be tested against the full set of canonical and derived stores.
