# Human Atlas

Human Atlas is a graph-first reflection application built from the specifications in this repository. It turns a personal story into a bounded, evidence-aware map while preserving a visible distinction between direct writing, faithful extraction, AI possibilities, and user-confirmed meaning.

The implementation is deliberately runnable without credentials. Its default data and AI workflow are deterministic fictional fixtures; production infrastructure is isolated behind explicit adapters and never silently impersonated.

## Repository checks

Use the pinned Node version and locked installs for a clean verification run:

```bash
nvm use
npm run ci:install
npm run check
```

The root commands typecheck both packages, lint the web app, test the API, validate PostgreSQL migration coverage, build both deployables, and verify the built web artifact. CI also scans Git history for secrets and audits dependency lockfiles. Production deployment and incident procedures live in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md), [`docs/RUNBOOK.md`](docs/RUNBOOK.md), [`SECURITY.md`](SECURITY.md), and [`database/postgresql/README.md`](database/postgresql/README.md).

## Project layout

- `webapp/` — React 19 + Vinext/Vite client, React Flow canvas, Zustand UI state, TanStack Query synchronization, D1 metadata projection, and R2 draft/export storage.
- `server/` — Node.js + TypeScript + Fastify transactional API with bounded projections, versioned commands, idempotency, patch review, SSE job progress, and deterministic local adapters.
- `schemas/v1/` — canonical graph resource schemas.
- `ai-services/v1/` — legacy AI service schemas retained for compatibility and schema generation.
- `ontology/` — ontology manifest, concept shards, and bibliography.
- `database/postgresql/` — reference PostgreSQL DDL from the architecture package.

## Run the web application

```bash
cd webapp
npm install
npm run dev
```

Open the local URL printed by the development server. No environment variables are required. The browser uses the fictional “Setting boundaries at work” atlas and simulates truthful durable workflow stages.

Useful checks:

```bash
npm run build
npx tsc --noEmit
```

## Run the canonical API

In a second terminal:

```bash
cd server
npm install
npm run dev
```

Then opt the web client into the API:

```bash
cd webapp
cp .env.example .env.local
# Set NEXT_PUBLIC_HUMAN_ATLAS_API_URL=http://127.0.0.1:4000
npm run dev
```

The API runs at `http://127.0.0.1:4000` and defaults to a workspace-scoped in-memory repository. See `server/README.md` for every `/v1` route, optimistic version commands, idempotency requirements, SSE replay, and patch review examples.

## Implemented product surfaces

- Public landing page with an interactive fictional atlas and explicit intended-use boundary.
- Versioned consent and privacy onboarding.
- Atlas dashboard with active, processing, retryable, sparse, and archived states.
- Secure story-capture contract with immutable-source language and truthful session-only fallback when no identity is present.
- Overview and Focus graph canvases, Timeline, and a semantically equivalent Outline.
- Evidence/provenance Inspector, alternatives, contradictions, connections, and object history.
- Scoped graph-command workflow with explicit processing stages and cancellable, reviewable output.
- Partial patch acceptance, dependency invalidation, atomic commit language, and compensating version restore.
- Search, source viewer, saved references, export/redaction preview, accessibility preferences, keyboard shortcuts, dark mode, high contrast, and reduced motion.
- Responsive desktop, tablet, and mobile projections.
- A Fastify service with bounded graph reads, workspace isolation, safe error envelopes, jobs, versions, saved resources, and lexical search.

## Production adapter boundaries

`server/src/application/ports.ts` defines the production seams:

- PostgreSQL + Drizzle for canonical graph state, RLS, commits, outbox events, and search projections.
- Temporal for durable initial-generation, expansion, review, export, and deletion workflows.
- Cloudflare R2 through the S3 API for private narratives, snapshots, and exports.
- Redis for rate limits, brief locks, and replay/cache support only.
- Clerk or Auth0 for external identity mapped to internal user/workspace IDs.
- Groq, OpenRouter, and Google Gen AI behind task-level aliases and a provider-neutral gateway.

Production mode fails fast until every adapter is explicitly registered. It never falls back to demo memory under a production label.

## Specification reconciliation

The newer v2 architecture and reasoning documents define the implemented three-layer workflow: Story Compiler, optional Bounded Reasoner, deterministic assembly/validation, and grounded Response Generator. The repository's `ai-services/v1` files still describe an older ten-service pipeline, and several documented v2 schema files do not yet exist.

For that reason the application:

- reuses stable v1 node, edge, evidence, and metadata shapes;
- uses bounded v2 API projection and job-progress DTOs;
- uses `strong | mixed | limited` support language in the product UI;
- treats Layer 2 as optional and visibly omits it when skipped;
- never upgrades evidence strength merely because a user accepts an interpretation;
- keeps model IDs in environment configuration because provider models deprecate independently of the app;
- caps graph reads and never returns the full canonical graph as a routine projection.

The deterministic mode is intentional: missing AI keys disable live providers without breaking startup, and fixture output still passes through the same review/state boundaries.
