import "dotenv/config";

export type AdapterMode = "demo" | "production";
export type AiMode = "auto" | "mock" | "live";

export interface RateLimitConfig {
  enabled: boolean;
  maximum: number;
  windowSeconds: number;
  failOpen: boolean;
}

export interface ProductionConfig {
  databaseUrl: string;
  databasePoolMax: number;
  upstash: {
    url: string;
    token: string;
  };
  r2: {
    accountId: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    keyPrefix: string;
  };
  encryption: {
    currentKeyId: string;
    currentKey: Uint8Array;
    previousKeys: Record<string, Uint8Array>;
  };
  clerk: {
    secretKey: string;
    jwtKey: string | null;
    issuer: string;
    audience: string[];
    authorizedParties: string[];
  };
  temporal: {
    address: string;
    namespace: string;
    taskQueue: string;
    workflowType: string;
    tls: boolean;
    apiKey: string | null;
  };
  models: {
    groqApiKey: string;
    openRouterApiKey: string;
    googleApiKey: string;
    requestTimeoutMs: number;
  };
}

export interface AppConfig {
  environment: "development" | "test" | "production";
  host: string;
  port: number;
  logLevel: string;
  trustedProxies: string[];
  adapterMode: AdapterMode;
  allowedOrigins: string[];
  demoUserId: string;
  demoWorkspaceId: string;
  demoUseTemporal: boolean;
  temporalAddress: string | null;
  temporalNamespace: string;
  temporalTaskQueue: string;
  temporalWorkflowType: string;
  aiMode: AiMode;
  modelAliases: {
    storyCompiler: string;
    boundedReasoner: string;
    responseGenerator: string;
    nodeExpansion: string;
  };
  fallbackModelAliases: {
    storyCompiler: string;
    boundedReasoner: string;
    responseGenerator: string;
    nodeExpansion: string;
  };
  rateLimit: RateLimitConfig;
  ontologyCompiledDir: string;
  production: ProductionConfig | null;
}

export class ConfigurationError extends Error {
  readonly variables: string[];

  constructor(message: string, variables: string[] = []) {
    super(message);
    this.name = "ConfigurationError";
    this.variables = [...new Set(variables)].sort();
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const environment = enumFromEnv(env.NODE_ENV, ["development", "test", "production"] as const, "development", "NODE_ENV");
  const adapterMode = enumFromEnv(env.ADAPTER_MODE, ["demo", "production"] as const, "demo", "ADAPTER_MODE");
  const aiMode = enumFromEnv(env.AI_MODE, ["auto", "mock", "live"] as const, "auto", "AI_MODE");
  const allowedOrigins = parseOrigins(
    env.CORS_ORIGINS ?? "http://localhost:5173,http://localhost:3000",
    adapterMode === "production",
  );
  const temporalAddress = optional(env.TEMPORAL_ADDRESS) ?? null;
  const temporalNamespace = optional(env.TEMPORAL_NAMESPACE) ?? "human-atlas";
  const temporalTaskQueue = optional(env.TEMPORAL_TASK_QUEUE) ?? "human-atlas-ai";
  const temporalWorkflowType = optional(env.TEMPORAL_WORKFLOW_TYPE) ?? "humanAtlasExpansionWorkflow";
  const defaultGeminiModel = optional(env.GEMINI_MODEL) ?? "";
  const modelAliases = {
    storyCompiler: optional(env.STORY_COMPILER_MODEL) ?? defaultGeminiModel,
    boundedReasoner: optional(env.BOUNDED_REASONER_MODEL) ?? defaultGeminiModel,
    responseGenerator: optional(env.RESPONSE_GENERATOR_MODEL) ?? defaultGeminiModel,
    nodeExpansion: optional(env.NODE_EXPANSION_MODEL) ?? defaultGeminiModel,
  };
  const fallbackModelAliases = {
    storyCompiler: optional(env.FALLBACK_STORY_COMPILER) ?? "",
    boundedReasoner: optional(env.FALLBACK_BOUNDED_REASONER) ?? "",
    responseGenerator: optional(env.FALLBACK_RESPONSE_GENERATOR) ?? "",
    nodeExpansion: optional(env.FALLBACK_NODE_EXPANSION) ?? "",
  };

  const config: AppConfig = {
    environment,
    host: optional(env.HOST) ?? "127.0.0.1",
    port: integerFromEnv(env.PORT, 4000, 1, 65_535, "PORT"),
    logLevel: optional(env.LOG_LEVEL) ?? "info",
    trustedProxies: csv(env.TRUST_PROXY_CIDRS),
    adapterMode,
    allowedOrigins,
    demoUserId: optional(env.DEMO_USER_ID) ?? "user_demo",
    demoWorkspaceId: optional(env.DEMO_WORKSPACE_ID) ?? "workspace_demo",
    demoUseTemporal: booleanFromEnv(env.DEMO_USE_TEMPORAL, false, "DEMO_USE_TEMPORAL"),
    temporalAddress,
    temporalNamespace,
    temporalTaskQueue,
    temporalWorkflowType,
    aiMode,
    modelAliases,
    fallbackModelAliases,
    rateLimit: {
      enabled: booleanFromEnv(env.RATE_LIMIT_ENABLED, true, "RATE_LIMIT_ENABLED"),
      maximum: integerFromEnv(env.RATE_LIMIT_MAX, 300, 1, 1_000_000, "RATE_LIMIT_MAX"),
      windowSeconds: integerFromEnv(env.RATE_LIMIT_WINDOW_SECONDS, 60, 1, 86_400, "RATE_LIMIT_WINDOW_SECONDS"),
      failOpen: booleanFromEnv(env.RATE_LIMIT_FAIL_OPEN, adapterMode === "demo", "RATE_LIMIT_FAIL_OPEN"),
    },
    ontologyCompiledDir: optional(env.ONTOLOGY_COMPILED_DIR) ?? "./ontology/compiled",
    production: null,
  };

  if (adapterMode === "production") {
    config.production = loadProductionConfig(env, config);
  }
  return config;
}

function loadProductionConfig(env: NodeJS.ProcessEnv, config: AppConfig): ProductionConfig {
  const missing: string[] = [];
  const required = (name: string): string => {
    const value = optional(env[name]);
    if (!value) missing.push(name);
    return value ?? "";
  };

  if (config.environment !== "production") {
    throw new ConfigurationError("ADAPTER_MODE=production requires NODE_ENV=production.", ["ADAPTER_MODE", "NODE_ENV"]);
  }
  if (config.allowedOrigins.length === 0) missing.push("CORS_ORIGINS");
  if (config.trustedProxies.length === 0) missing.push("TRUST_PROXY_CIDRS");
  if (config.aiMode !== "live") missing.push("AI_MODE=live");
  if (config.rateLimit.failOpen) {
    throw new ConfigurationError("Production rate limiting must fail closed.", ["RATE_LIMIT_FAIL_OPEN"]);
  }

  const authProvider = required("AUTH_PROVIDER");
  if (authProvider && authProvider !== "clerk") {
    throw new ConfigurationError("Only AUTH_PROVIDER=clerk is implemented for production.", ["AUTH_PROVIDER"]);
  }

  const clerkAuthorizedPartiesRaw = required("CLERK_AUTHORIZED_PARTIES");
  const clerkAuthorizedParties = clerkAuthorizedPartiesRaw
    ? parseOrigins(clerkAuthorizedPartiesRaw, true)
    : [];
  const clerkAudience = csv(env.CLERK_AUDIENCE);
  const temporalTls = booleanFromEnv(env.TEMPORAL_TLS, false, "TEMPORAL_TLS");
  if (!temporalTls) missing.push("TEMPORAL_TLS=true");

  const storyCompiler = config.modelAliases.storyCompiler || required("STORY_COMPILER_MODEL");
  const boundedReasoner = config.modelAliases.boundedReasoner || required("BOUNDED_REASONER_MODEL");
  const responseGenerator = config.modelAliases.responseGenerator || required("RESPONSE_GENERATOR_MODEL");
  const nodeExpansion = config.modelAliases.nodeExpansion || required("NODE_EXPANSION_MODEL");
  config.modelAliases = { storyCompiler, boundedReasoner, responseGenerator, nodeExpansion };

  const fallbackStoryCompiler = config.fallbackModelAliases.storyCompiler || required("FALLBACK_STORY_COMPILER");
  const fallbackBoundedReasoner = config.fallbackModelAliases.boundedReasoner || required("FALLBACK_BOUNDED_REASONER");
  const fallbackResponseGenerator = config.fallbackModelAliases.responseGenerator || required("FALLBACK_RESPONSE_GENERATOR");
  const fallbackNodeExpansion = config.fallbackModelAliases.nodeExpansion || required("FALLBACK_NODE_EXPANSION");
  config.fallbackModelAliases = { storyCompiler: fallbackStoryCompiler, boundedReasoner: fallbackBoundedReasoner, responseGenerator: fallbackResponseGenerator, nodeExpansion: fallbackNodeExpansion };

  const production: ProductionConfig = {
    databaseUrl: required("DATABASE_URL"),
    databasePoolMax: integerFromEnv(env.DATABASE_POOL_MAX, 20, 1, 100, "DATABASE_POOL_MAX"),
    upstash: {
      url: required("UPSTASH_REDIS_REST_URL"),
      token: required("UPSTASH_REDIS_REST_TOKEN"),
    },
    r2: {
      accountId: required("R2_ACCOUNT_ID"),
      bucket: required("R2_BUCKET"),
      accessKeyId: required("R2_ACCESS_KEY_ID"),
      secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
      keyPrefix: required("R2_KEY_PREFIX"),
    },
    encryption: encryptionFromEnv(required("DATA_ENCRYPTION_KEY_ID"), required("DATA_ENCRYPTION_KEY"), env.DATA_ENCRYPTION_PREVIOUS_KEYS),
    clerk: {
      secretKey: required("CLERK_SECRET_KEY"),
      jwtKey: optional(env.CLERK_JWT_KEY)?.replaceAll("\\n", "\n") ?? null,
      issuer: exactHttpsUrl(required("CLERK_ISSUER"), "CLERK_ISSUER"),
      audience: clerkAudience,
      authorizedParties: clerkAuthorizedParties,
    },
    temporal: {
      address: required("TEMPORAL_ADDRESS"),
      namespace: required("TEMPORAL_NAMESPACE"),
      taskQueue: required("TEMPORAL_TASK_QUEUE"),
      workflowType: required("TEMPORAL_WORKFLOW_TYPE"),
      tls: temporalTls,
      apiKey: optional(env.TEMPORAL_API_KEY) ?? null,
    },
    models: {
      groqApiKey: required("GROQ_API_KEY"),
      openRouterApiKey: required("OPENROUTER_API_KEY"),
      googleApiKey: optional(env.GEMINI_API_KEY) ?? required("GOOGLE_GENERATIVE_AI_API_KEY"),
      requestTimeoutMs: integerFromEnv(env.MODEL_REQUEST_TIMEOUT_MS, 30_000, 1_000, 120_000, "MODEL_REQUEST_TIMEOUT_MS"),
    },
  };

  if (missing.length > 0) {
    throw new ConfigurationError(
      `Production configuration is incomplete. Missing or unsafe settings: ${[...new Set(missing)].sort().join(", ")}.`,
      missing,
    );
  }
  return production;
}

function encryptionFromEnv(keyId: string, encodedKey: string, encodedPrevious: string | undefined): ProductionConfig["encryption"] {
  if (keyId && !/^[A-Za-z0-9._-]{1,80}$/u.test(keyId)) {
    throw new ConfigurationError("DATA_ENCRYPTION_KEY_ID must be URL-safe.", ["DATA_ENCRYPTION_KEY_ID"]);
  }
  const previousKeys: Record<string, Uint8Array> = {};
  for (const entry of csv(encodedPrevious)) {
    const separator = entry.indexOf(":");
    if (separator <= 0) throw new ConfigurationError("Previous encryption keys must use key-id:base64 entries.", ["DATA_ENCRYPTION_PREVIOUS_KEYS"]);
    const previousId = entry.slice(0, separator);
    if (!/^[A-Za-z0-9._-]{1,80}$/u.test(previousId)) throw new ConfigurationError("A previous encryption key ID is invalid.", ["DATA_ENCRYPTION_PREVIOUS_KEYS"]);
    previousKeys[previousId] = decodeEncryptionKey(entry.slice(separator + 1), "DATA_ENCRYPTION_PREVIOUS_KEYS");
  }
  return { currentKeyId: keyId, currentKey: decodeEncryptionKey(encodedKey, "DATA_ENCRYPTION_KEY"), previousKeys };
}

function decodeEncryptionKey(value: string, name: string): Uint8Array {
  if (!value) return new Uint8Array();
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(value)) throw new ConfigurationError(`${name} must use standard base64.`, [name]);
  const decoded = Buffer.from(value, "base64");
  if (decoded.length !== 32) throw new ConfigurationError(`${name} must decode to exactly 32 bytes.`, [name]);
  return decoded;
}

function optional(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function csv(value: string | undefined): string[] {
  return [...new Set((value ?? "").split(",").map((item) => item.trim()).filter(Boolean))];
}

function parseOrigins(value: string, requireHttps: boolean): string[] {
  const origins = csv(value);
  return origins.map((candidate) => {
    if (candidate.includes("*")) {
      throw new ConfigurationError("CORS and Clerk origins must be explicit; wildcards are not allowed.", ["CORS_ORIGINS", "CLERK_AUTHORIZED_PARTIES"]);
    }
    let url: URL;
    try {
      url = new URL(candidate);
    } catch {
      throw new ConfigurationError("An origin setting is not a valid absolute URL.", ["CORS_ORIGINS", "CLERK_AUTHORIZED_PARTIES"]);
    }
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.origin === "null") {
      throw new ConfigurationError("Origins must contain only scheme, hostname, and optional port.", ["CORS_ORIGINS", "CLERK_AUTHORIZED_PARTIES"]);
    }
    const isLocalhost = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (!(["http:", "https:"] as string[]).includes(url.protocol) || (requireHttps && url.protocol !== "https:" && !isLocalhost)) {
      throw new ConfigurationError("Production origins must use HTTPS (except localhost).", ["CORS_ORIGINS", "CLERK_AUTHORIZED_PARTIES"]);
    }
    return url.origin;
  });
}

function exactHttpsUrl(value: string, name: string): string {
  if (!value) return value;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigurationError(`${name} must be a valid HTTPS URL.`, [name]);
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new ConfigurationError(`${name} must be a valid HTTPS URL.`, [name]);
  }
  return url.toString().replace(/\/$/u, "");
}

function integerFromEnv(value: string | undefined, fallback: number, minimum: number, maximum: number, name: string): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new ConfigurationError(`${name} must be an integer from ${minimum} to ${maximum}.`, [name]);
  }
  return parsed;
}

function booleanFromEnv(value: string | undefined, fallback: boolean, name: string): boolean {
  if (value === undefined || value.trim() === "") return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new ConfigurationError(`${name} must be true or false.`, [name]);
}

function enumFromEnv<const T extends readonly string[]>(
  value: string | undefined,
  allowed: T,
  fallback: T[number],
  name: string,
): T[number] {
  const normalized = optional(value) ?? fallback;
  if (!allowed.includes(normalized as T[number])) {
    throw new ConfigurationError(`${name} must be one of: ${allowed.join(", ")}.`, [name]);
  }
  return normalized as T[number];
}
