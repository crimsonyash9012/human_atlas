import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppConfig } from "../config.js";
import type { AppDependencies } from "../application/ports.js";
import { DomainError, invalidRequest } from "../domain/errors.js";
import {
  COMMAND_TYPES,
  type CreateGraphInput,
  EDGE_TYPES,
  NODE_TYPES,
  type CommandType,
  type ExpansionRequest,
  type ExpansionType,
  type GraphCommand,
  type IdentityContext,
  type PatchDecision,
  type PatchReviewRequest,
} from "../domain/types.js";
import { metricsStore } from "../infrastructure/metrics-store.js";
import { ProviderModelGateway } from "../infrastructure/provider-model-gateway.js";
import {
  csvStrings,
  isRecord,
  optionalString,
  queryBoolean,
  queryInteger,
  queryString,
  recordBody,
  recordValue,
  requiredInteger,
  requiredString,
  stringArray,
} from "./parsing.js";

interface RouteContext {
  dependencies: AppDependencies;
  config: AppConfig;
}

const objectBodySchema = { type: "object", additionalProperties: true } as const;
const createGraphBodySchema = {
  type: "object",
  required: ["source_text"],
  properties: {
    graph_id: { type: "string", minLength: 1, maxLength: 128 },
    story_id: { type: "string", minLength: 1, maxLength: 128 },
    draft_id: { type: "string", minLength: 1, maxLength: 128 },
    title: { type: "string", maxLength: 200 },
    source_text: { type: "string", minLength: 1, maxLength: 60_000 },
    language_tag: { type: "string", minLength: 1, maxLength: 35 },
    start_initial_expansion: { type: "boolean" },
  },
  additionalProperties: false,
} as const;
const idParamSchema = {
  type: "object",
  required: ["graphId"],
  properties: { graphId: { type: "string", minLength: 1, maxLength: 128 } },
  additionalProperties: false,
} as const;

export async function registerRoutes(app: FastifyInstance, context: RouteContext): Promise<void> {
  const { dependencies, config } = context;

  const liveness = async () => ({
    status: "ok",
    service: "human-atlas-api",
    version: "0.1.0",
    adapter_mode: config.adapterMode,
    ai_mode: config.aiMode,
    timestamp: new Date().toISOString(),
  });
  const readiness = async (_request: FastifyRequest, reply: import("fastify").FastifyReply) => {
    const result = await checkDependencies(dependencies);
    return reply.code(result.ready ? 200 : 503).send({
      status: result.ready ? (result.degraded ? "degraded" : "ok") : "not_ready",
      service: "human-atlas-api",
      version: "0.1.0",
      adapter_mode: config.adapterMode,
      ai_mode: config.aiMode,
      checks: {
        ...result.checks,
      live_model_aliases: Object.fromEntries(
        Object.entries(config.modelAliases).map(([task, model]) => [task, model ? "configured" : "disabled"]),
      ),
      },
      timestamp: new Date().toISOString(),
    });
  };
  app.get("/health/live", liveness);
  app.get("/health/ready", readiness);
  app.get("/health", readiness);
  app.get("/v1/health", readiness);

  app.get("/v1", async () => ({
    name: "Human Atlas API",
    api_version: "v1",
    schema_version: "1.0.0",
    mode: config.adapterMode,
  }));

  app.get("/v1/workspace", async (request) => {
    const identity = await authenticate(request, dependencies, "authenticated");
    return {
      workspace: {
        id: identity.workspace_id,
        name: "My Human Atlas",
        role: identity.roles[0] ?? "owner",
        home_region: "demo-local",
        status: "active",
      },
      user: { id: identity.user_id },
      entitlements: identity.entitlements,
      adapter_mode: config.adapterMode,
    };
  });

  app.get<{ Querystring: Record<string, unknown> }>("/v1/graphs", async (request) => {
    const identity = await authenticate(request, dependencies, "read");
    return dependencies.atlas.listGraphs(identity, {
      limit: queryInteger(request.query.limit, 20, 1, 100, "limit"),
      cursor: queryString(request.query.cursor),
    });
  });

  app.post<{ Body: unknown }>("/v1/graphs", { schema: { body: createGraphBodySchema } }, async (request, reply) => {
    const identity = await authenticate(request, dependencies, "write");
    const idempotencyKey = requireIdempotencyKey(request);
    const body = recordBody(request.body);
    const sourceText = requiredString(body, "source_text");
    if (sourceText.length > 60_000) {
      throw invalidRequest("Source text is required and must be at most 60,000 characters.", [
        { path: "source_text", message: "Provide between 1 and 60,000 characters." },
      ]);
    }
    const languageTag = optionalString(body.language_tag) ?? "en";
    const storyId = optionalString(body.story_id) ?? deterministicStoryId(identity, idempotencyKey);
    const sourceStorageKey = sourceObjectKey(identity.workspace_id, storyId);
    await dependencies.objects.put(sourceStorageKey, new TextEncoder().encode(sourceText), "text/plain; charset=utf-8");

    const input: CreateGraphInput = {
      graph_id: optionalString(body.graph_id),
      story_id: storyId,
      title: optionalString(body.title) ?? "Untitled atlas",
      source_text: sourceText,
      source_storage_key: sourceStorageKey,
      language_tag: languageTag,
    };
    const graph = await dependencies.atlas.createGraph(identity, input, idempotencyKey);
    const startInitialExpansion = body.start_initial_expansion === true;
    if (body.start_initial_expansion !== undefined && typeof body.start_initial_expansion !== "boolean") {
      throw invalidRequest("start_initial_expansion must be a boolean.", [
        { path: "start_initial_expansion", message: "Expected true or false." },
      ]);
    }
    if (!startInitialExpansion) {
      return reply.code(201).send(createGraphResponse(graph));
    }

    const expansion = await dependencies.workflows.startExpansion(identity, {
      graph_id: graph.id,
      base_graph_version: graph.version,
      expansion_type: "initial_graph",
      target_node_ids: graph.root_node_ids,
      question: null,
      idempotency_key: `${idempotencyKey}:initial_graph`,
    });
    // The first analysis builds the map itself: its nodes and relations are applied straight away
    // (the person can still edit, archive or extend any of them). Later expansions and answers
    // keep the review step.
    let applied = { job: expansion.job, patch: expansion.patch, graph };
    if (expansion.patch.status === "proposed" && expansion.patch.operations.length > 0) {
      const review = await dependencies.atlas.reviewPatch(identity, graph.id, expansion.patch.id, {
        review_id: `${expansion.patch.id}:auto_apply`,
        base_graph_version: expansion.patch.base_graph_version,
        decisions: expansion.patch.operations.map((operation) => ({ operation_id: operation.operation_id, decision: "accept" as const })),
      }, `${idempotencyKey}:initial_graph:apply`);
      // Keep the analysis summary as the atlas summary shown on the dashboard.
      const summary = expansion.job.events
        .find((event) => event.stage === "assembling" && event.message.startsWith("Summary: "))
        ?.message.slice("Summary: ".length);
      if (summary) {
        await dependencies.atlas.executeCommand(identity, graph.id, {
          command_id: `${expansion.patch.id}:summary`,
          base_graph_version: review.committed_graph_version,
          operation_type: "rename_graph",
          payload: { title: graph.title, summary },
        }, `${idempotencyKey}:initial_graph:summary`);
      }
      applied = {
        job: await dependencies.workflows.getJob(identity, expansion.job.id),
        patch: review.patch,
        graph: await dependencies.atlas.getGraphMetadata(identity, graph.id),
      };
    }
    return reply.code(201).send({
      ...createGraphResponse(applied.graph),
      initial_expansion: workflowStartResponse(applied.job, applied.patch),
    });
  });

  app.get<{ Params: { graphId: string } }>(
    "/v1/graphs/:graphId",
    { schema: { params: idParamSchema } },
    async (request) => dependencies.atlas.getGraphMetadata(await authenticate(request, dependencies, "read"), request.params.graphId),
  );

  app.get<{ Params: { graphId: string }; Querystring: Record<string, unknown> }>(
    "/v1/graphs/:graphId/neighborhood",
    { schema: { params: idParamSchema } },
    async (request) => {
      const seedIds = csvStrings(request.query.seed_node_ids ?? request.query.seed ?? request.query.node_id);
      const direction = queryString(request.query.direction) ?? "both";
      if (!["in", "out", "both"].includes(direction)) {
        throw invalidRequest("direction must be in, out, or both.", [{ path: "direction", message: "Unsupported traversal direction." }]);
      }
      const nodeTypes = csvStrings(request.query.node_types);
      if (nodeTypes.some((value) => !NODE_TYPES.includes(value as (typeof NODE_TYPES)[number]))) {
        throw invalidRequest("node_types contains an unsupported value.");
      }
      const edgeTypes = csvStrings(request.query.edge_types);
      if (edgeTypes.some((value) => !EDGE_TYPES.includes(value as (typeof EDGE_TYPES)[number]))) {
        throw invalidRequest("edge_types contains an unsupported value.");
      }
      return dependencies.atlas.getNeighborhood(await authenticate(request, dependencies, "read"), request.params.graphId, {
        seed_node_ids: seedIds,
        direction: direction as "in" | "out" | "both",
        max_hops: queryInteger(request.query.max_hops, 1, 0, 2, "max_hops"),
        limit: queryInteger(request.query.limit, 60, 1, 100, "limit"),
        cursor: queryString(request.query.cursor),
        node_types: nodeTypes.length > 0 ? nodeTypes as (typeof NODE_TYPES)[number][] : undefined,
        edge_types: edgeTypes.length > 0 ? edgeTypes as (typeof EDGE_TYPES)[number][] : undefined,
        include_proposed: queryBoolean(request.query.include_proposed, false),
        include_archived: queryBoolean(request.query.include_archived, false),
      });
    },
  );

  const inspectorHandler = async (request: FastifyRequest<{ Params: { graphId: string; objectId: string } }>) =>
    dependencies.atlas.getInspector(await authenticate(request, dependencies, "read"), request.params.graphId, request.params.objectId);
  const inspectorSchema = {
    params: {
      type: "object",
      required: ["graphId", "objectId"],
      properties: {
        graphId: { type: "string", minLength: 1, maxLength: 128 },
        objectId: { type: "string", minLength: 1, maxLength: 128 },
      },
      additionalProperties: false,
    },
  } as const;
  app.get<{ Params: { graphId: string; objectId: string } }>("/v1/graphs/:graphId/inspector/:objectId", { schema: inspectorSchema }, inspectorHandler);
  app.get<{ Params: { graphId: string; objectId: string } }>("/v1/graphs/:graphId/objects/:objectId/inspector", { schema: inspectorSchema }, inspectorHandler);

  app.post<{ Params: { graphId: string }; Body: unknown }>(
    "/v1/graphs/:graphId/commands",
    {
      schema: {
        params: idParamSchema,
        body: {
          type: "object",
          required: ["command_id", "base_graph_version", "operation_type", "payload"],
          properties: {
            command_id: { type: "string", minLength: 1, maxLength: 128 },
            base_graph_version: { type: "integer", minimum: 0 },
            operation_type: { type: "string", enum: [...COMMAND_TYPES] },
            payload: { type: "object", additionalProperties: true },
            intent: { type: "object", additionalProperties: true },
          },
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      const body = recordBody(request.body);
      const operationType = requiredString(body, "operation_type") as CommandType;
      if (!COMMAND_TYPES.includes(operationType)) throw invalidRequest("Unsupported semantic command.");
      const command: GraphCommand = {
        command_id: requiredString(body, "command_id"),
        base_graph_version: requiredInteger(body, "base_graph_version"),
        operation_type: operationType,
        payload: recordValue(body.payload, "payload"),
        intent: isRecord(body.intent) ? body.intent as GraphCommand["intent"] : undefined,
      };
      return dependencies.atlas.executeCommand(
        await authenticate(request, dependencies, "write"),
        request.params.graphId,
        command,
        requireIdempotencyKey(request),
      );
    },
  );

  app.post<{ Params: { graphId: string }; Body: unknown }>(
    "/v1/graphs/:graphId/expansions",
    { schema: { params: idParamSchema, body: objectBodySchema } },
    async (request, reply) => {
      const identity = await authenticate(request, dependencies, "ai");
      const body = recordBody(request.body);
      const expansionType = requiredString(body, "expansion_type") as ExpansionType;
      const allowed: ExpansionType[] = ["initial_graph", "story_append", "node_detail", "causal", "temporal", "pattern", "contrast", "need_value", "goal_blocker", "cross_graph", "question"];
      if (!allowed.includes(expansionType)) throw invalidRequest("Unsupported expansion_type.");
      const input: ExpansionRequest = {
        graph_id: request.params.graphId,
        base_graph_version: requiredInteger(body, "base_graph_version"),
        expansion_type: expansionType,
        target_node_ids: stringArray(body.target_node_ids ?? body.target_ids),
        question: optionalString(body.question) ?? null,
        idempotency_key: requireIdempotencyKey(request),
        ...(config.environment !== "production"
          ? {
              _metricsFixtureTag: optionalString(body._metricsFixtureTag) ?? undefined,
              _metricsSourceDocumentId: optionalString(body._metricsSourceDocumentId) ?? undefined,
              _metricsSourceText: optionalString(body._metricsSourceText) ?? undefined,
            }
          : {}),
      };
      const result = await dependencies.workflows.startExpansion(identity, input);
      return reply.code(202).send(workflowStartResponse(result.job, result.patch));
    },
  );

  app.post<{ Params: { graphId: string }; Body: unknown }>(
    "/v1/graphs/:graphId/questions",
    { schema: { params: idParamSchema, body: objectBodySchema } },
    async (request, reply) => {
      const identity = await authenticate(request, dependencies, "ai");
      const body = recordBody(request.body);
      const result = await dependencies.workflows.startExpansion(identity, {
        graph_id: request.params.graphId,
        base_graph_version: requiredInteger(body, "base_graph_version"),
        expansion_type: "question",
        target_node_ids: stringArray(body.target_node_ids ?? body.target_ids),
        question: requiredString(body, "question"),
        idempotency_key: requireIdempotencyKey(request),
      });
      return reply.code(202).send(workflowStartResponse(result.job, result.patch));
    },
  );

  app.get<{ Params: { graphId: string; patchId: string } }>(
    "/v1/graphs/:graphId/patches/:patchId",
    async (request) => dependencies.atlas.getPatch(await authenticate(request, dependencies, "read"), request.params.graphId, request.params.patchId),
  );

  app.post<{ Params: { graphId: string; patchId: string }; Body: unknown }>(
    "/v1/graphs/:graphId/patches/:patchId/reviews",
    { schema: { body: objectBodySchema } },
    async (request) => {
      const body = recordBody(request.body);
      const rawDecisions = body.decisions;
      if (!Array.isArray(rawDecisions)) throw invalidRequest("decisions must be an array.", [{ path: "decisions", message: "Expected an array." }]);
      const decisions: PatchDecision[] = rawDecisions.map((value, index) => {
        const decision = recordValue(value, `decisions[${index}]`);
        const choice = requiredString(decision, "decision", `decisions[${index}].decision`) as PatchDecision["decision"];
        if (!["accept", "edit_and_accept", "reject", "defer", "request_more_evidence"].includes(choice)) {
          throw invalidRequest("Unsupported patch decision.", [{ path: `decisions[${index}].decision`, message: "Use an allowlisted review decision." }]);
        }
        return {
          operation_id: requiredString(decision, "operation_id", `decisions[${index}].operation_id`),
          decision: choice,
          edited_payload: isRecord(decision.edited_payload) ? decision.edited_payload : undefined,
          reason: optionalString(decision.reason),
        };
      });
      const review: PatchReviewRequest = {
        review_id: requiredString(body, "review_id"),
        base_graph_version: requiredInteger(body, "base_graph_version"),
        decisions,
      };
      return dependencies.atlas.reviewPatch(
        await authenticate(request, dependencies, "write"),
        request.params.graphId,
        request.params.patchId,
        review,
        requireIdempotencyKey(request),
      );
    },
  );

  app.get<{ Params: { graphId: string }; Querystring: Record<string, unknown> }>(
    "/v1/graphs/:graphId/versions",
    { schema: { params: idParamSchema } },
    async (request) => dependencies.atlas.listVersions(await authenticate(request, dependencies, "read"), request.params.graphId, {
      limit: queryInteger(request.query.limit, 30, 1, 100, "limit"),
      cursor: queryString(request.query.cursor),
    }),
  );

  app.post<{ Params: { graphId: string }; Body: unknown }>(
    "/v1/graphs/:graphId/restore",
    { schema: { params: idParamSchema, body: objectBodySchema } },
    async (request) => {
      const body = recordBody(request.body);
      return dependencies.atlas.restoreVersion(
        await authenticate(request, dependencies, "write"),
        request.params.graphId,
        {
          restore_id: requiredString(body, "restore_id"),
          base_graph_version: requiredInteger(body, "base_graph_version"),
          target_version: requiredInteger(body, "target_version"),
        },
        requireIdempotencyKey(request),
      );
    },
  );

  app.get<{ Params: { jobId: string } }>("/v1/jobs/:jobId", async (request) =>
    dependencies.workflows.getJob(await authenticate(request, dependencies, "read"), request.params.jobId));

  app.get<{ Params: { jobId: string }; Querystring: Record<string, unknown> }>("/v1/jobs/:jobId/events", async (request, reply) => {
    const identity = await authenticate(request, dependencies, "read");
    const headerSequence = Number.parseInt(String(request.headers["last-event-id"] ?? "0"), 10);
    const afterSequence = request.query.after_sequence === undefined
      ? (Number.isFinite(headerSequence) ? headerSequence : 0)
      : queryInteger(request.query.after_sequence, 0, 0, Number.MAX_SAFE_INTEGER, "after_sequence");
    const events = await dependencies.workflows.getJobEvents(identity, request.params.jobId, afterSequence);
    if (queryString(request.query.format) === "json" || request.headers.accept?.includes("application/json")) {
      return { items: events, last_sequence: events.at(-1)?.sequence ?? afterSequence };
    }
    // Hijacked responses skip @fastify/cors, so CORS must be set manually for browsers.
    const origin = typeof request.headers.origin === "string" ? request.headers.origin : "";
    const allowOrigin = !origin || config.allowedOrigins.includes(origin);
    if (origin && !allowOrigin) {
      throw new DomainError({ statusCode: 403, code: "FORBIDDEN", message: "Origin is not allowed for job event streams." });
    }
    reply.hijack();
    const headers: Record<string, string> = {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
      "x-demo-stream-complete": "true",
      vary: "Origin",
    };
    if (origin && allowOrigin) {
      headers["access-control-allow-origin"] = origin;
      headers["access-control-allow-credentials"] = "true";
      headers["access-control-expose-headers"] = "x-request-id, x-demo-stream-complete";
    }
    reply.raw.writeHead(200, headers);
    for (const event of events) {
      reply.raw.write(`id: ${event.sequence}\n`);
      reply.raw.write(`event: ${event.stage}\n`);
      reply.raw.write(`data: ${JSON.stringify({ job_id: request.params.jobId, ...event })}\n\n`);
    }
    reply.raw.end();
    return reply;
  });

  app.get<{ Querystring: Record<string, unknown> }>("/v1/search", async (request) => {
    const resourceTypes = csvStrings(request.query.resource_types ?? request.query.type);
    const allowedTypes = ["graph", "node", "edge"];
    if (resourceTypes.some((type) => !allowedTypes.includes(type))) throw invalidRequest("resource_types contains an unsupported value.");
    return dependencies.atlas.search(await authenticate(request, dependencies, "read"), {
      query: queryString(request.query.q) ?? "",
      graphId: queryString(request.query.graph_id),
      resourceTypes: resourceTypes.length > 0 ? resourceTypes : undefined,
      limit: queryInteger(request.query.limit, 20, 1, 100, "limit"),
      cursor: queryString(request.query.cursor),
    });
  });

  if (config.environment !== "production") {
    app.get("/v1/dev/metrics", async () => metricsStore.summary());

    app.post("/v1/dev/metrics/reset", async () => {
      metricsStore.reset();
      return { ok: true };
    });

    app.post<{ Body: unknown }>("/v1/dev/benchmark", async (request) => {
      if (!(dependencies.models instanceof ProviderModelGateway)) {
        throw new DomainError({
          statusCode: 503,
          code: "PROVIDER_UNAVAILABLE",
          message: "Direct provider benchmarks require ProviderModelGateway (AI_MODE=live with live credentials).",
          retryable: false,
        });
      }
      const body = recordBody(request.body);
      const provider = requiredString(body, "provider");
      if (!["google", "groq", "openrouter"].includes(provider)) {
        throw invalidRequest("provider must be google, groq, or openrouter.");
      }
      const task = requiredString(body, "task");
      if (!["storyCompiler", "boundedReasoner", "responseGenerator", "nodeExpansion"].includes(task)) {
        throw invalidRequest("Unsupported benchmark task.");
      }
      const jobId = optionalString(body.job_id) ?? `benchmark_${Date.now()}`;
      const input = isRecord(body.input) ? body.input : { job_id: jobId, context: {} };
      try {
        const result = await dependencies.models.callDirect(
          provider as "google" | "groq" | "openrouter",
          task as "storyCompiler" | "boundedReasoner" | "responseGenerator" | "nodeExpansion",
          input,
          { jobId, callMode: "direct_benchmark" },
        );
        return { ok: true, job_id: jobId, result };
      } catch (error) {
        return {
          ok: false,
          job_id: jobId,
          error: error instanceof DomainError ? error.code : error instanceof Error ? error.name : "unknown",
        };
      }
    });
  }
}

type AccessPolicy = "authenticated" | "read" | "write" | "ai";

async function authenticate(request: FastifyRequest, dependencies: AppDependencies, policy: AccessPolicy): Promise<IdentityContext> {
  const identity = await dependencies.identity.authenticate(request.headers);
  authorize(identity, policy);
  return identity;
}

function authorize(identity: IdentityContext, policy: AccessPolicy): void {
  if (policy === "authenticated") return;
  const rule = policy === "read"
    ? { roles: ["owner", "editor", "commenter", "viewer"], entitlement: "graph:read" }
    : policy === "write"
      ? { roles: ["owner", "editor"], entitlement: "graph:write" }
      : { roles: ["owner", "editor"], entitlement: "ai:expand" };
  if (!identity.roles.some((role) => rule.roles.includes(role)) || !identity.entitlements.includes(rule.entitlement)) {
    throw new DomainError({ statusCode: 403, code: "FORBIDDEN", message: "The authenticated identity is not permitted to perform this operation." });
  }
}

async function checkDependencies(dependencies: AppDependencies): Promise<{
  ready: boolean;
  degraded: boolean;
  checks: Record<string, "ready" | "unavailable" | "not_configured">;
}> {
  const names = ["canonical_store", "workflow_engine", "cache", "object_store", "identity", "model_gateway"] as const;
  const checks: Record<string, "ready" | "unavailable" | "not_configured"> = {};
  let ready = true;
  let degraded = false;
  await Promise.all(names.map(async (name) => {
    const health = dependencies.health?.[name];
    if (!health) {
      checks[name] = "not_configured";
      ready = false;
      return;
    }
    try {
      await health.check();
      checks[name] = "ready";
    } catch {
      checks[name] = "unavailable";
      if (health.critical) ready = false;
      else degraded = true;
    }
  }));
  return { ready, degraded, checks };
}

function requireIdempotencyKey(request: FastifyRequest): string {
  const raw = request.headers["idempotency-key"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || value.trim() === "") {
    throw invalidRequest("Idempotency-Key is required for this mutation.", [{ path: "headers.idempotency-key", message: "Provide a stable key for this logical operation." }]);
  }
  if (value.length > 200) throw invalidRequest("Idempotency-Key must not exceed 200 characters.");
  return value;
}

function workflowStartResponse(job: { id: string; state: string; graph_id: string; patch_id: string }, patch: { id: string; base_graph_version: number }) {
  return {
    job,
    patch,
    links: {
      job: `/v1/jobs/${job.id}`,
      events: `/v1/jobs/${job.id}/events`,
      patch: `/v1/graphs/${job.graph_id}/patches/${patch.id}`,
    },
  };
}

function createGraphResponse(graph: {
  id: string;
  title: string;
  summary: string | null;
  version: number;
  status: string;
  root_node_ids: string[];
  source_story_ids: string[];
  counts: { nodes: number; edges: number; proposed: number; accepted: number; archived: number };
}) {
  return {
    graph,
    links: {
      graph: `/v1/graphs/${graph.id}`,
      neighborhood: `/v1/graphs/${graph.id}/neighborhood`,
      initial_expansion: `/v1/graphs/${graph.id}/expansions`,
    },
  };
}

function deterministicStoryId(identity: IdentityContext, idempotencyKey: string): string {
  const digest = createHash("sha256")
    .update(`${identity.workspace_id}:${identity.user_id}:${idempotencyKey}`)
    .digest("hex")
    .slice(0, 24);
  return `story_${digest}`;
}

function sourceObjectKey(workspaceId: string, storyId: string): string {
  const workspacePart = safeObjectKeyPart(workspaceId, "workspace");
  const storyPart = safeObjectKeyPart(storyId, "story");
  return `workspaces/${workspacePart}/stories/${storyPart}/revisions/1.enc`;
}

function safeObjectKeyPart(value: string, fallback: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]/gu, "_").slice(0, 128);
  return cleaned || fallback;
}
