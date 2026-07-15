import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import { buildApp, createDemoDependencies } from "../src/app.js";
import { ConfigurationError, loadConfig } from "../src/config.js";
import { DomainError } from "../src/domain/errors.js";
import { ClerkIdentityProvider } from "../src/infrastructure/clerk-identity-provider.js";
import { ProviderModelGateway } from "../src/infrastructure/provider-model-gateway.js";
import { R2ObjectStore } from "../src/infrastructure/r2-object-store.js";

test("configuration is fail-closed and validates the complete production shell", () => {
  assert.throws(() => loadConfig({ ADAPTER_MODE: "prod" }), ConfigurationError);
  assert.throws(() => loadConfig({ NODE_ENV: "production", ADAPTER_MODE: "production" }), ConfigurationError);

  const config = loadConfig(productionEnvironment());
  assert.equal(config.adapterMode, "production");
  assert.equal(config.production?.temporal.tls, true);
  assert.deepEqual(config.allowedOrigins, ["https://app.example.com"]);
});

test("demo startup ignores a Temporal address unless explicitly enabled", async () => {
  const config = loadConfig({ NODE_ENV: "test", ADAPTER_MODE: "demo", TEMPORAL_ADDRESS: "127.0.0.1:1", LOG_LEVEL: "silent" });
  const app = await buildApp({ config, logger: false });
  assert.equal((await app.inject({ method: "GET", url: "/health/live" })).statusCode, 200);
  await app.close();
});

test("HTTP shell enforces roles, exact CORS authorization, readiness, and rate limits", async () => {
  const config = loadConfig({ NODE_ENV: "test", ADAPTER_MODE: "demo", LOG_LEVEL: "silent", RATE_LIMIT_MAX: "100" });
  const dependencies = await createDemoDependencies(config);
  dependencies.identity = {
    async authenticate() {
      return {
        user_id: "viewer",
        workspace_id: "workspace_demo",
        roles: ["viewer"],
        entitlements: ["graph:read", "graph:write", "ai:expand"],
      };
    },
  };
  const app = await buildApp({ config, dependencies, logger: false });
  const preflight = await app.inject({
    method: "OPTIONS",
    url: "/v1/graphs",
    headers: {
      origin: "http://localhost:3000",
      "access-control-request-method": "GET",
      "access-control-request-headers": "authorization",
    },
  });
  assert.equal(preflight.headers["access-control-allow-origin"], "http://localhost:3000");
  assert.match(String(preflight.headers["access-control-allow-headers"]), /authorization/i);
  assert.equal((await app.inject({ method: "GET", url: "/v1/graphs" })).statusCode, 200);
  const forbidden = await app.inject({
    method: "POST",
    url: "/v1/graphs/graph_reflection/commands",
    headers: { "content-type": "application/json", "idempotency-key": "viewer-write" },
    payload: { command_id: "viewer-write", base_graph_version: 3, operation_type: "rename_graph", payload: { title: "Blocked" } },
  });
  assert.equal(forbidden.statusCode, 403);
  assert.equal(forbidden.json().error.code, "FORBIDDEN");

  dependencies.health!.canonical_store = { critical: true, check: async () => { throw new Error("private database detail"); } };
  const readiness = await app.inject({ method: "GET", url: "/health/ready" });
  assert.equal(readiness.statusCode, 503);
  assert.equal(readiness.json().checks.canonical_store, "unavailable");
  assert.doesNotMatch(readiness.body, /private database detail/);
  await app.close();

  const limitedConfig = loadConfig({ NODE_ENV: "test", ADAPTER_MODE: "demo", LOG_LEVEL: "silent", RATE_LIMIT_MAX: "1" });
  const limited = await buildApp({ config: limitedConfig, logger: false });
  assert.equal((await limited.inject({ method: "GET", url: "/v1" })).statusCode, 200);
  const blocked = await limited.inject({ method: "GET", url: "/v1" });
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.json().error.code, "RATE_LIMITED");
  await limited.close();
});

test("Clerk adapter verifies signature, claims, and resolver mapping", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const now = 1_800_000_000_000;
  const provider = new ClerkIdentityProvider({
    secretKey: "test_secret",
    jwtKey: publicKey.export({ format: "pem", type: "spki" }).toString(),
    issuer: "https://clerk.example.com",
    audience: ["human-atlas-api"],
    authorizedParties: ["https://app.example.com"],
    now: () => now,
    async resolveIdentity(subject) {
      assert.equal(subject.subject, "user_external");
      return { user_id: "00000000-0000-4000-8000-000000000001", workspace_id: "00000000-0000-4000-8000-000000000002", roles: ["owner"], entitlements: ["graph:read"] };
    },
  });
  const token = jwt(privateKey, {
    sub: "user_external",
    sid: "session_external",
    iss: "https://clerk.example.com",
    azp: "https://app.example.com",
    aud: "human-atlas-api",
    iat: now / 1000 - 10,
    exp: now / 1000 + 60,
  });
  const identity = await provider.authenticate({ authorization: `Bearer ${token}` });
  assert.match(identity.user_id, /^00000000-/u);
  await assert.rejects(
    new ClerkIdentityProvider({
      secretKey: "test_secret",
      jwtKey: publicKey.export({ format: "pem", type: "spki" }).toString(),
      issuer: "https://clerk.example.com",
      authorizedParties: ["https://other.example.com"],
      resolveIdentity: async () => identity,
      now: () => now,
    }).authenticate({ authorization: `Bearer ${token}` }),
    (error: unknown) => error instanceof DomainError && error.code === "AUTH_REQUIRED",
  );
});

test("provider model routing returns only structured model content", async () => {
  const calls: Array<{ url: string; authorization: string | null; apiKey: string | null }> = [];
  const gateway = new ProviderModelGateway({
    groqApiKey: "groq_test",
    openRouterApiKey: "openrouter_test",
    googleApiKey: "google_test",
    models: { storyCompiler: "compiler", boundedReasoner: "reasoner", responseGenerator: "responder", nodeExpansion: "expander" },
    fallbackModels: {
      storyCompiler: "groq-fallback",
      boundedReasoner: "or-reasoner",
      responseGenerator: "or-responder",
      nodeExpansion: "or-expander",
    },
    requestTimeoutMs: 5_000,
    fetch: async (input, init) => {
      const headers = new Headers(init?.headers);
      const url = String(input);
      calls.push({ url, authorization: headers.get("authorization"), apiKey: headers.get("x-goog-api-key") });
      if (url.includes("generativelanguage.googleapis.com")) {
        return Response.json({
          candidates: [{ content: { parts: [{ text: "{\"compiled\":true}" }] } }],
          provider_debug: "ignored",
        });
      }
      return Response.json({ choices: [{ message: { content: "{\"compiled\":true}" }, provider_debug: "ignored" }] });
    },
  });
  assert.deepEqual(await gateway.compile({ jobId: "job", manifestId: "manifest" }), { compiled: true });
  assert.match(calls[0]!.url, /generativelanguage\.googleapis\.com/u);
  assert.equal(calls[0]!.apiKey, "google_test");
  assert.equal(calls.length, 1);
});

test("provider model routing falls back when the primary provider rejects the model id", async () => {
  const calls: string[] = [];
  const gateway = new ProviderModelGateway({
    groqApiKey: "groq_test",
    openRouterApiKey: "openrouter_test",
    googleApiKey: "google_test",
    models: { storyCompiler: "retired-model", boundedReasoner: "reasoner", responseGenerator: "responder", nodeExpansion: "expander" },
    fallbackModels: {
      storyCompiler: "llama-3.3-70b-versatile",
      boundedReasoner: "anthropic/claude-haiku-4.5",
      responseGenerator: "or-responder",
      nodeExpansion: "or-expander",
    },
    requestTimeoutMs: 5_000,
    fetch: async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("generativelanguage.googleapis.com")) {
        return Response.json({ error: { message: "models/retired-model is not found" } }, { status: 404 });
      }
      return Response.json({ choices: [{ message: { content: "{\"compiled\":true}" } }] });
    },
  });
  assert.deepEqual(await gateway.compile({ jobId: "job", manifestId: "manifest" }), { compiled: true });
  assert.match(calls[0]!, /generativelanguage\.googleapis\.com/u);
  assert.match(calls[1]!, /api\.groq\.com/u);

  calls.length = 0;
  assert.deepEqual(await gateway.reason({ jobId: "job", graphId: "g", targetIds: ["n1"] }), { compiled: true });
  assert.match(calls[0]!, /generativelanguage\.googleapis\.com/u);
  assert.match(calls[1]!, /openrouter\.ai/u);
});

test("R2 adapter signs requests without exposing the secret", async () => {
  let observed: Request | null = null;
  const store = new R2ObjectStore({
    accountId: "1234567890abcdef1234567890abcdef",
    bucket: "human-atlas-test",
    accessKeyId: "access_test",
    secretAccessKey: "secret_test",
    keyPrefix: "test",
    now: () => new Date("2026-01-02T03:04:05.000Z"),
    fetch: async (input, init) => {
      observed = new Request(input, init);
      return new Response(null, { status: 200 });
    },
  });
  await store.put("sources/item.bin", new Uint8Array([1, 2, 3]), "application/octet-stream");
  assert.match(observed!.url, /human-atlas-test\/test\/sources\/item\.bin/u);
  assert.match(observed!.headers.get("authorization") ?? "", /^AWS4-HMAC-SHA256 /u);
  assert.doesNotMatch(observed!.headers.get("authorization") ?? "", /secret_test/u);
});

function productionEnvironment(): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "production",
    ADAPTER_MODE: "production",
    AI_MODE: "live",
    CORS_ORIGINS: "https://app.example.com",
    TRUST_PROXY_CIDRS: "10.0.0.0/8",
    RATE_LIMIT_FAIL_OPEN: "false",
    DATABASE_URL: "postgresql://runtime.invalid/database?sslmode=require",
    UPSTASH_REDIS_REST_URL: "https://redis.example.com",
    UPSTASH_REDIS_REST_TOKEN: "test_token",
    R2_ACCOUNT_ID: "1234567890abcdef1234567890abcdef",
    R2_BUCKET: "human-atlas-test",
    R2_ACCESS_KEY_ID: "access_test",
    R2_SECRET_ACCESS_KEY: "secret_test",
    R2_KEY_PREFIX: "production",
    DATA_ENCRYPTION_KEY_ID: "primary-v1",
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    AUTH_PROVIDER: "clerk",
    CLERK_SECRET_KEY: "clerk_test",
    CLERK_ISSUER: "https://clerk.example.com",
    CLERK_AUTHORIZED_PARTIES: "https://app.example.com",
    TEMPORAL_ADDRESS: "namespace.tmprl.cloud:7233",
    TEMPORAL_NAMESPACE: "namespace.account",
    TEMPORAL_TASK_QUEUE: "human-atlas-ai",
    TEMPORAL_WORKFLOW_TYPE: "humanAtlasExpansionWorkflow",
    TEMPORAL_TLS: "true",
    GROQ_API_KEY: "groq_test",
    OPENROUTER_API_KEY: "openrouter_test",
    GOOGLE_GENERATIVE_AI_API_KEY: "google_test",
    STORY_COMPILER_MODEL: "compiler",
    BOUNDED_REASONER_MODEL: "reasoner",
    RESPONSE_GENERATOR_MODEL: "responder",
    NODE_EXPANSION_MODEL: "expander",
    FALLBACK_STORY_COMPILER: "llama-3.3-70b-versatile",
    FALLBACK_BOUNDED_REASONER: "llama-3.3-70b-versatile",
    FALLBACK_RESPONSE_GENERATOR: "llama-3.3-70b-versatile",
    FALLBACK_NODE_EXPANSION: "llama-3.3-70b-versatile",
  };
}

function jwt(privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"], payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "test" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signingInput = `${header}.${body}`;
  const signature = sign("RSA-SHA256", Buffer.from(signingInput), privateKey).toString("base64url");
  return `${signingInput}.${signature}`;
}
