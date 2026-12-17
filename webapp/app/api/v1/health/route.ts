export function GET() {
  return Response.json({
    status: "ok",
    mode: "deterministic-demo",
    canonical_api: "external-fastify",
    services: {
      postgres: "adapter-ready",
      temporal: "local-workflow-fallback",
      upstash: "local-ttl-fallback",
      r2: "bound",
      groq: "disabled_without_key",
      openrouter: "disabled_without_key",
      gemini: "disabled_without_key",
    },
  });
}
