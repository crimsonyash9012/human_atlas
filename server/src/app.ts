import { createHash } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import type { AppDependencies, ModelGateway } from "./application/ports.js";
import { loadConfig, type AppConfig } from "./config.js";
import { DomainError } from "./domain/errors.js";
import { registerRoutes } from "./http/routes.js";
import {
  DemoIdentityProvider,
  DemoWorkflowEngine,
  DeterministicModelGateway,
  InMemoryEphemeralStore,
  InMemoryObjectStore,
} from "./infrastructure/demo-adapters.js";
import { DemoAtlasRepository } from "./infrastructure/demo-repository.js";
import { OntologyIndex } from "./infrastructure/ontology-index.js";
import { ProviderModelGateway } from "./infrastructure/provider-model-gateway.js";
import { TemporalWorkflowEngine } from "./infrastructure/temporal-adapter.js";

export interface BuildAppOptions {
  config?: AppConfig;
  dependencies?: AppDependencies;
  logger?: boolean;
}

type CorsOriginValue = string | boolean | RegExp | CorsOriginValue[];

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const config = options.config ?? loadConfig();
  const dependencies = options.dependencies ?? await createDependencies(config);
  assertDependencyMode(config, dependencies);
  const app = Fastify({
    logger: options.logger ?? config.logLevel !== "silent"
      ? { level: config.logLevel, redact: ["req.headers.authorization", "req.headers.cookie", "req.body.source_text", "req.body.narrative"] }
      : false,
    bodyLimit: 1_048_576,
    trustProxy: config.trustedProxies.length > 0 ? config.trustedProxies : false,
    requestTimeout: 30_000,
  });

  await app.register(cors, {
    credentials: true,
    origin(origin: string | undefined, callback: (error: Error | null, allowed: CorsOriginValue) => void) {
      if (!origin || config.allowedOrigins.includes(origin)) callback(null, true);
      else callback(null, false);
    },
    allowedHeaders: [
      "authorization",
      "content-type",
      "idempotency-key",
      "last-event-id",
      ...(config.adapterMode === "demo" ? ["x-demo-user-id", "x-workspace-id"] : []),
    ],
    exposedHeaders: ["x-request-id", "x-demo-stream-complete"],
  });

  app.addHook("onRequest", async (request, reply) => {
    if (!config.rateLimit.enabled || request.method === "OPTIONS" || isHealthPath(request.url)) return;
    const key = `rate:v1:${rateLimitSubject(request)}`;
    try {
      const counter = await dependencies.cache.increment(key, config.rateLimit.windowSeconds);
      reply.header("x-ratelimit-limit", config.rateLimit.maximum);
      reply.header("x-ratelimit-remaining", Math.max(0, config.rateLimit.maximum - counter.value));
      reply.header("x-ratelimit-reset", counter.ttlSeconds);
      if (counter.value > config.rateLimit.maximum) {
        throw new DomainError({
          statusCode: 429,
          code: "RATE_LIMITED",
          message: "Too many requests. Retry after the current rate-limit window.",
          retryable: true,
          retryAfterSeconds: counter.ttlSeconds,
        });
      }
    } catch (error) {
      if (error instanceof DomainError) throw error;
      if (config.rateLimit.failOpen) {
        request.log.warn({ requestId: request.id }, "rate limiter unavailable; request allowed by configuration");
        return;
      }
      throw new DomainError({
        statusCode: 503,
        code: "RATE_LIMIT_UNAVAILABLE",
        message: "Request admission is temporarily unavailable.",
        retryable: true,
        retryAfterSeconds: 5,
      });
    }
  });

  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("x-request-id", request.id);
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header("cache-control", reply.getHeader("cache-control") ?? "no-store");
    if (config.environment === "production") reply.header("strict-transport-security", "max-age=31536000; includeSubDomains");
    return payload;
  });

  app.addHook("onClose", async () => {
    await dependencies.close?.();
  });

  app.setNotFoundHandler(async (request: FastifyRequest, reply: FastifyReply) => reply.code(404).send({
    error: {
      code: "ROUTE_NOT_FOUND",
      message: "The requested API route does not exist.",
      request_id: request.id,
      retryable: false,
      issues: [],
    },
  }));

  app.setErrorHandler(async (error, request, reply) => {
    const domain = error instanceof DomainError ? error : null;
    const validation = typeof error === "object" && error !== null && "validation" in error && Array.isArray(error.validation)
      ? error.validation as Array<{ instancePath?: string; message?: string; keyword?: string }>
      : [];
    const statusCode = domain?.statusCode ?? (validation.length > 0 ? 400 : 500);
    const code = domain?.code ?? (validation.length > 0 ? "VALIDATION_FAILED" : "INTERNAL_ERROR");
    const safeMessage = domain?.message ?? (validation.length > 0 ? "The request did not match the API contract." : "An unexpected server error occurred.");
    if (statusCode >= 500) request.log.error({ err: error, requestId: request.id }, "request failed");
    const issues = domain?.issues.length
      ? domain.issues
      : validation.map((issue: { instancePath?: string; message?: string; keyword?: string }) => ({
          path: issue.instancePath || "$",
          message: issue.message ?? "Invalid value.",
          keyword: issue.keyword,
        }));
    if (domain?.retryAfterSeconds !== undefined) reply.header("retry-after", domain.retryAfterSeconds);
    return reply.code(statusCode).send({
      error: {
        code,
        message: safeMessage,
        request_id: request.id,
        retryable: domain?.retryable ?? false,
        retry_after_seconds: domain?.retryAfterSeconds ?? null,
        current_resource_version: domain?.currentResourceVersion ?? null,
        issues,
      },
    });
  });

  await registerRoutes(app, { dependencies, config });
  return app;
}

export async function createDemoDependencies(config: AppConfig = loadConfig()): Promise<AppDependencies> {
  const atlas = new DemoAtlasRepository(config.demoWorkspaceId);
  const ontologyIndex = await loadOntologyIndex(config);
  const models = createModelGateway(config, ontologyIndex);
  return {
    runtimeMode: "demo",
    atlas,
    workflows: new DemoWorkflowEngine(atlas, models, ontologyIndex),
    cache: new InMemoryEphemeralStore(),
    objects: new InMemoryObjectStore(),
    identity: new DemoIdentityProvider(config.demoUserId, config.demoWorkspaceId),
    models,
    health: demoHealthChecks(),
  };
}

async function createDependencies(config: AppConfig): Promise<AppDependencies> {
  if (config.adapterMode === "production") {
    throw new Error(
      "Production mode requires dependencies created with createProductionDependencies(), including an injected Postgres AtlasRepository and durable workflow engine.",
    );
  }
  const atlas = new DemoAtlasRepository(config.demoWorkspaceId);
  const ontologyIndex = await loadOntologyIndex(config);
  const models = createModelGateway(config, ontologyIndex);
  if (config.demoUseTemporal && !config.temporalAddress) {
    throw new Error("DEMO_USE_TEMPORAL=true requires TEMPORAL_ADDRESS.");
  }
  const workflows = config.demoUseTemporal && config.temporalAddress
    ? await TemporalWorkflowEngine.connect({
        address: config.temporalAddress,
        namespace: config.temporalNamespace,
        taskQueue: config.temporalTaskQueue,
        workflowType: config.temporalWorkflowType,
      }, atlas, models, ontologyIndex)
    : new DemoWorkflowEngine(atlas, models, ontologyIndex);
  return {
    runtimeMode: "demo",
    atlas,
    workflows,
    cache: new InMemoryEphemeralStore(),
    objects: new InMemoryObjectStore(),
    identity: new DemoIdentityProvider(config.demoUserId, config.demoWorkspaceId),
    models,
    health: demoHealthChecks(),
  };
}

/** Prefer live ProviderModelGateway when AI_MODE=live and credentials are present. */
function createModelGateway(config: AppConfig, ontologyIndex: OntologyIndex | null): ModelGateway {
  if (config.aiMode !== "live") return new DeterministicModelGateway();
  const groqApiKey = process.env.GROQ_API_KEY?.trim() ?? "";
  const openRouterApiKey = process.env.OPENROUTER_API_KEY?.trim() ?? "";
  const googleApiKey = (process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY)?.trim() ?? "";
  const requestTimeoutMs = Number.parseInt(process.env.MODEL_REQUEST_TIMEOUT_MS ?? "30000", 10);
  if (!groqApiKey || !openRouterApiKey || !googleApiKey) {
    console.warn("[models] AI_MODE=live but provider keys are incomplete; using DeterministicModelGateway.");
    return new DeterministicModelGateway();
  }
  if (!config.modelAliases.storyCompiler || !config.fallbackModelAliases.storyCompiler) {
    console.warn("[models] AI_MODE=live but model aliases are incomplete; using DeterministicModelGateway.");
    return new DeterministicModelGateway();
  }
  return new ProviderModelGateway({
    groqApiKey,
    openRouterApiKey,
    googleApiKey,
    models: config.modelAliases,
    fallbackModels: config.fallbackModelAliases,
    requestTimeoutMs: Number.isFinite(requestTimeoutMs) ? requestTimeoutMs : 30_000,
    ontologyIndex,
  });
}

/** Loaded once at boot; a missing or malformed compiled ontology degrades gracefully to no mapping. */
async function loadOntologyIndex(config: AppConfig): Promise<OntologyIndex | null> {
  return OntologyIndex.load(config.ontologyCompiledDir).catch(() => null);
}

function demoHealthChecks(): NonNullable<AppDependencies["health"]> {
  const ready = { critical: true, check: async () => undefined };
  return {
    canonical_store: ready,
    workflow_engine: { ...ready, critical: false },
    cache: ready,
    object_store: { ...ready, critical: false },
    identity: ready,
    model_gateway: { ...ready, critical: false },
  };
}

function assertDependencyMode(config: AppConfig, dependencies: AppDependencies): void {
  if (dependencies.runtimeMode !== config.adapterMode) {
    throw new Error(`Refusing to start ${config.adapterMode} mode with ${dependencies.runtimeMode} dependencies.`);
  }
  if (config.adapterMode === "production") {
    const expected = ["canonical_store", "workflow_engine", "cache", "object_store", "identity", "model_gateway"] as const;
    const missing = expected.filter((name) => !dependencies.health?.[name]);
    if (missing.length > 0) throw new Error(`Production dependency health checks are missing: ${missing.join(", ")}.`);
  }
}

function isHealthPath(url: string): boolean {
  const path = url.split("?", 1)[0];
  return path === "/health" || path === "/v1/health" || path === "/health/live" || path === "/health/ready";
}

function rateLimitSubject(request: FastifyRequest): string {
  const authorization = firstHeader(request.headers.authorization);
  const sessionCookie = firstHeader(request.headers.cookie)?.split(";").find((part) => part.trim().startsWith("__session="));
  const identifier = authorization ?? sessionCookie ?? request.ip;
  return createHash("sha256").update(identifier).digest("hex").slice(0, 32);
}

function firstHeader(value: string | string[] | undefined): string | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}
