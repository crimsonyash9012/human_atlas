# Human Atlas web application

The React client for Human Atlas: a calm, evidence-aware graph workspace for personal reflection.

## Run locally

```bash
npm install
npm run dev
```

No credentials are required. Without `NEXT_PUBLIC_HUMAN_ATLAS_API_URL`, the app uses a deterministic fictional atlas and local workflow simulation. Copy `.env.example` to `.env.local` and set the API URL to connect the optional Fastify service in `../server`.

To inspect the local API without Clerk, run the API with `ADAPTER_MODE=demo` and `AI_MODE=mock`, then start this web app with `NEXT_PUBLIC_DEMO_AUTH_BYPASS=true`, `NEXT_PUBLIC_HUMAN_ATLAS_API_URL=http://127.0.0.1:4000`, and empty Clerk keys. The bypass only works in development and only opens the UI pages; private draft and export endpoints still require authentication.

## Validation

```bash
npm run build
npx tsc --noEmit
npm run lint
node --test tests/rendered-html.test.mjs
```

## Hosted storage

`.openai/hosting.json` declares the logical D1 `DB` binding and R2 `ATLAS_FILES` binding. D1 stores only owner-scoped draft/export metadata; private bytes are written to R2. Anonymous story capture remains session-only instead of writing sensitive text into a shared store.

The external Fastify API remains the production canonical-service boundary for PostgreSQL, Temporal, Upstash, R2/S3, identity, and model providers.
