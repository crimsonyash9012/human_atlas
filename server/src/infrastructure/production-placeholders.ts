import type {
  AtlasRepository,
  DurableWorkflowEngine,
  EphemeralStore,
  IdentityProvider,
  ModelGateway,
  ObjectStore,
} from "../application/ports.js";

/**
 * Production adapter registration intentionally lives outside the demo executable.
 * Implement these ports with:
 *
 * - AtlasRepository: Drizzle + PostgreSQL transactions/RLS/typed delta tables
 * - DurableWorkflowEngine: Temporal workflows and activities
 * - EphemeralStore: Upstash Redis through its REST SDK
 * - ObjectStore: @aws-sdk/client-s3 configured with the Cloudflare R2 endpoint
 * - IdentityProvider: Clerk or Auth0 server SDK, mapped to internal workspace IDs
 * - ModelGateway: Groq, OpenRouter (DeepSeek), and Google Gen AI SDKs
 *
 * Keeping provider SDKs behind these interfaces prevents credentials, prompt bodies,
 * or reasoning traces from leaking into the HTTP/domain layer.
 */
export interface ProductionAdapters {
  atlas: AtlasRepository;
  workflows: DurableWorkflowEngine;
  cache: EphemeralStore;
  objects: ObjectStore;
  identity: IdentityProvider;
  models: ModelGateway;
}

export function productionAdaptersNotConfigured(): never {
  throw new Error(
    "ADAPTER_MODE=production requires explicit Postgres, Temporal, Upstash, R2, identity, and model adapter registration. See server/README.md.",
  );
}
