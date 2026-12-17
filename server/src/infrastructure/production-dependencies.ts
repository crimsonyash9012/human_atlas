import type {
  AppDependencies,
  AtlasRepository,
  DurableWorkflowEngine,
  ModelGateway,
} from "../application/ports.js";
import type { AppConfig } from "../config.js";
import { ClerkIdentityProvider, type ClerkIdentityResolver } from "./clerk-identity-provider.js";
import { EncryptedObjectStore } from "./encrypted-object-store.js";
import { ApplicationCipher } from "./encryption.js";
import { R2ObjectStore } from "./r2-object-store.js";
import { UpstashEphemeralStore } from "./upstash-ephemeral-store.js";

export interface ProductionCoreDependencies {
  /** Canonical Postgres/Drizzle implementation supplied by the composition root. */
  atlas: AtlasRepository;
  /** Durable workflow implementation supplied by the Temporal worker/client composition root. */
  workflows: DurableWorkflowEngine;
  /** Model gateway implementation supplied by the composition root. */
  models: ModelGateway;
  /** Maps verified Clerk subjects/organizations to internal UUID-backed identities. */
  resolveClerkIdentity: ClerkIdentityResolver;
  checkCanonicalStore: () => Promise<void>;
  checkWorkflowEngine: () => Promise<void>;
  /** Optional pre-built object store, shared with the workflow engine so it can read stories. */
  objects?: EncryptedObjectStore;
  close?: () => Promise<void>;
}

/** The encrypted R2 object store used by production; exposed so the workflow engine can share it. */
export function createProductionObjectStore(config: AppConfig): EncryptedObjectStore {
  if (!config.production) throw new Error("createProductionObjectStore requires validated production configuration.");
  return new EncryptedObjectStore(new R2ObjectStore(config.production.r2), new ApplicationCipher(config.production.encryption));
}

/**
 * Builds provider infrastructure only after canonical and workflow dependencies are
 * explicitly supplied. It never substitutes in-memory state in production mode.
 */
export function createProductionDependencies(config: AppConfig, core: ProductionCoreDependencies): AppDependencies {
  if (config.adapterMode !== "production" || !config.production) {
    throw new Error("createProductionDependencies requires validated production configuration.");
  }
  const production = config.production;
  const cache = new UpstashEphemeralStore(production.upstash);
  const objects = core.objects ?? createProductionObjectStore(config);
  const identity = new ClerkIdentityProvider({
    ...production.clerk,
    resolveIdentity: core.resolveClerkIdentity,
  });

  return {
    runtimeMode: "production",
    atlas: core.atlas,
    workflows: core.workflows,
    cache,
    objects,
    identity,
    models: core.models,
    health: {
      canonical_store: { critical: true, check: core.checkCanonicalStore },
      workflow_engine: { critical: false, check: core.checkWorkflowEngine },
      cache: { critical: true, check: async () => { await cache.get("health:human-atlas-api"); } },
      object_store: { critical: false, check: () => objects.checkHealth() },
      identity: { critical: true, check: () => identity.checkHealth() },
      model_gateway: { critical: false, check: () => core.models.checkHealth() },
    },
    close: core.close,
  };
}
