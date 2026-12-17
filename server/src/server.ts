import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { ApplicationCipher } from "./infrastructure/encryption.js";
import { OntologyIndex } from "./infrastructure/ontology-index.js";
import { PostgresAtlasRepository } from "./infrastructure/postgres-atlas-repository.js";
import { PostgresIdentityDirectory } from "./infrastructure/postgres-identity-directory.js";
import { PostgresWorkflowEngine } from "./infrastructure/postgres-workflow-engine.js";
import { createProductionDependencies, createProductionObjectStore } from "./infrastructure/production-dependencies.js";
import { ProviderModelGateway } from "./infrastructure/provider-model-gateway.js";

const config = loadConfig();

async function buildProductionApp() {
  if (!config.production) {
    throw new Error("buildProductionApp called without validated production config.");
  }

  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString: config.production.databaseUrl,
    max: config.production.databasePoolMax,
    ssl: { rejectUnauthorized: true },
    statement_timeout: 15_000,
    query_timeout: 20_000,
  });

  pool.on("error", (err) => {
    console.error("Unexpected error on idle pg client", err);
  });

  const cipher = new ApplicationCipher(config.production.encryption);
  const atlas = new PostgresAtlasRepository({ pool, cipher });
  const ontologyIndex = await OntologyIndex.load(config.ontologyCompiledDir).catch((error) => {
    console.warn(`[ontology] compiled artifacts not loaded from ${config.ontologyCompiledDir}; ontology_concept_ids will be empty (${error instanceof Error ? error.message : "unknown error"})`);
    return null;
  });
  if (ontologyIndex) {
    console.log(`[ontology] Loaded ${ontologyIndex.conceptCount} concepts, ${ontologyIndex.tier1ConceptCount} Tier-1 embeddings`);
  }
  const models = new ProviderModelGateway({
    ...config.production.models,
    models: config.modelAliases,
    fallbackModels: config.fallbackModelAliases,
    ontologyIndex,
  });
  const objects = createProductionObjectStore(config);
  const workflows = new PostgresWorkflowEngine(atlas, models, ontologyIndex, objects);
  const directory = new PostgresIdentityDirectory(pool);

  const dependencies = createProductionDependencies(config, {
    atlas,
    workflows,
    models,
    objects,
    resolveClerkIdentity: (subject) => directory.resolveClerkIdentity(subject),
    checkCanonicalStore: () => atlas.healthCheck(),
    checkWorkflowEngine: () => workflows.checkHealth(),
    close: async () => {
      await atlas.close();
    },
  });

  return buildApp({ config, dependencies });
}

const app = config.adapterMode === "production"
  ? await buildProductionApp()
  : await buildApp({ config });

const close = async (signal: string): Promise<void> => {
  app.log.info({ signal }, "shutting down");
  await app.close();
  process.exit(0);
};

process.once("SIGINT", () => void close("SIGINT"));
process.once("SIGTERM", () => void close("SIGTERM"));

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error(error, "failed to start Human Atlas API");
  process.exit(1);
}
