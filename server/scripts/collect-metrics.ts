/**
 * Rate-aware metrics collection — 50 pipeline cycles + direct provider benchmarks.
 *
 * Default: in-process Fastify inject (demo adapter, NODE_ENV=development so /v1/dev/* exists).
 * Optional: METRICS_BASE_URL=http://localhost:4000 to drive an already-running server.
 *
 *   cd server && AI_MODE=mock npx tsx scripts/collect-metrics.ts
 *   cd server && AI_MODE=live BENCHMARK_CALLS_PER_PROVIDER=5 npx tsx scripts/collect-metrics.ts
 *   cd server && AI_MODE=live npx tsx scripts/collect-metrics.ts --resume scripts/metrics-output/run-….jsonl
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { MetricsSummary } from "../src/infrastructure/metrics-store.js";
import { metricsStore } from "../src/infrastructure/metrics-store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_ROOT = path.join(__dirname, "fixtures");
const OUTPUT_DIR = path.join(__dirname, "metrics-output");

const BASE_URL = process.env.METRICS_BASE_URL?.replace(/\/$/gu, "") ?? "";
const ACCEPT_RATIO = 0.7;
const DEMO_USER = process.env.DEMO_USER_ID ?? "user_demo";
const DEMO_WORKSPACE = process.env.DEMO_WORKSPACE_ID ?? "workspace_demo";
const AI_MODE = process.env.AI_MODE === "mock" ? "mock" : "live";
const BENCHMARK_CALLS_PER_PROVIDER = Math.max(
  1,
  Number.parseInt(process.env.BENCHMARK_CALLS_PER_PROVIDER ?? "5", 10) || 5,
);
const BENCHMARK_TASKS = ["storyCompiler", "boundedReasoner", "responseGenerator"] as const;
const PROVIDERS = ["google", "groq", "openrouter"] as const;

const PROVIDER_GAPS: Record<string, number> = {
  google:     Number(process.env.GOOGLE_MIN_GAP_MS)     || 6_500,  // ~9 RPM (free tier: 10–15 RPM)
  groq:       Number(process.env.GROQ_MIN_GAP_MS)       || 4_200,  // ~14 RPM — conservative for 12k TPM ceiling
  openrouter: Number(process.env.OPENROUTER_MIN_GAP_MS) || 3_200,  // ~18 RPM (free tier: 20 RPM)
};

/** Optional override applied after each Phase A cycle (in addition to primary throttle). */
const PIPELINE_PACE_MS = Number.parseInt(process.env.PIPELINE_PACE_MS ?? "0", 10) || 0;

interface CyclePlan {
  documentId: string;
  relativePath: string;
  fixtureTag: string;
  expansionType: "causal" | "node_detail";
}

interface HttpClient {
  request(method: string, urlPath: string, options?: {
    body?: unknown;
    headers?: Record<string, string>;
  }): Promise<{ status: number; json: unknown }>;
  close(): Promise<void>;
}

class RateGovernor {
  private readonly lastCallAt = new Map<string, number>();
  private readonly minGapMs: Record<string, number>;

  constructor(minGapMs: Record<string, number>) {
    this.minGapMs = minGapMs;
  }

  async throttle(provider: string): Promise<void> {
    const gap = this.minGapMs[provider] ?? 1_000;
    const last = this.lastCallAt.get(provider) ?? 0;
    const elapsed = Date.now() - last;
    if (elapsed < gap) await sleep(gap - elapsed);
    this.lastCallAt.set(provider, Date.now());
  }
}

async function main(): Promise<void> {
  const { resumePath } = parseCliArgs(process.argv.slice(2));
  const runStarted = new Date().toISOString();
  const cleanDocs = await loadFixtureIds("clean");
  const advDocs = await loadFixtureIds("adversarial");
  if (cleanDocs.length !== 10 || advDocs.length !== 5) {
    throw new Error(`Expected 10 clean + 5 adversarial fixtures; found ${cleanDocs.length} + ${advDocs.length}.`);
  }

  const schedule = buildSchedule(cleanDocs, advDocs);
  const resumed = resumePath
    ? await loadResumeState(resumePath)
    : { lines: [] as string[], completedCycles: new Set<number>(), benchmarkDone: false, priorSummary: null as MetricsSummary | null };
  const callsPerProvider = BENCHMARK_CALLS_PER_PROVIDER * BENCHMARK_TASKS.length;
  const totalBenchmarkCalls = callsPerProvider * PROVIDERS.length;

  printQuotaEstimate(callsPerProvider, totalBenchmarkCalls);

  const governor = new RateGovernor(PROVIDER_GAPS);
  const client = await createClient();
  try {
    // Fresh run: reset the local store (and remote server if BASE_URL is set).
    // Resume run: loadResumeState already replayed pipeline events into the store — do NOT reset.
    if (!resumePath) {
      metricsStore.reset();
      if (BASE_URL) {
        await client.request("POST", "/v1/dev/metrics/reset");
      }
    }

    const jsonlLines: string[] = [...resumed.lines];
    console.log("HUMAN ATLAS — METRICS COLLECTION");
    console.log("==================================");
    console.log(`Run date: ${runStarted}`);
    console.log(`AI mode:           ${AI_MODE}`);
    console.log("Pipeline cycles:   50  (35 clean, 15 adversarial)");
    console.log(`Benchmark calls:   ${totalBenchmarkCalls}  (${callsPerProvider}/provider × ${BENCHMARK_TASKS.length} tasks)`);
    console.log("Source documents:  15  (10 clean, 5 adversarial)");
    if (resumePath) {
      console.log(`Resume file:       ${resumePath}  (skipping ${resumed.completedCycles.size} completed cycles)`);
    }
    console.log("");

    console.log("Phase A — pipeline cycles…");
    let pipelineFailures = 0;
    let newlyCompleted = 0;
    for (let index = 0; index < schedule.length; index += 1) {
      if (resumed.completedCycles.has(index)) {
        if ((index + 1) % 10 === 0) console.log(`  skipped completed through ${index + 1}/50`);
        continue;
      }
      const plan = schedule[index]!;
      const sourceText = await readFile(path.join(FIXTURES_ROOT, plan.relativePath), "utf8");
      try {
        if (AI_MODE === "live") await governor.throttle("google");
        const cycleResult = await runPipelineCycle(client, plan, sourceText, index);
        jsonlLines.push(JSON.stringify({ type: "pipeline_cycle", index, ...cycleResult }));
        newlyCompleted += 1;
      } catch (error) {
        pipelineFailures += 1;
        const message = error instanceof Error ? error.message : String(error);
        jsonlLines.push(JSON.stringify({ type: "pipeline_cycle_error", index, documentId: plan.documentId, error: message }));
        console.warn(`  cycle ${index + 1}/50 failed: ${message}`);
      }
      if ((index + 1) % 10 === 0) console.log(`  completed ${index + 1}/50`);
      if (AI_MODE === "live" && PIPELINE_PACE_MS > 0) await sleep(PIPELINE_PACE_MS);
      // Checkpoint after each cycle so a kill mid-run is recoverable.
      await writeCheckpoint(jsonlLines, runStarted, resumePath);
    }
    if (pipelineFailures > 0) console.warn(`  pipeline failures: ${pipelineFailures}/50 (continuing)`);
    if (newlyCompleted === 0 && resumed.completedCycles.size > 0) {
      console.log(`  all ${resumed.completedCycles.size} pipeline cycles already present in resume file`);
    }

    console.log("Phase B — direct provider benchmark…");
    let ranBenchmark = false;
    if (resumed.benchmarkDone && resumePath) {
      console.log("  skipping Phase B (benchmark rows already present in resume file)");
    } else {
      const benchmarkResults = await runDirectBenchmark(client, governor);
      for (const result of benchmarkResults) {
        jsonlLines.push(JSON.stringify({ type: "direct_benchmark", ...result }));
      }
      ranBenchmark = true;
    }

    const ranNewPipelineWork = newlyCompleted > 0 || pipelineFailures > 0;
    // When resuming after Phase A is complete and Phase B ran fresh, the in-process
    // metricsStore already has pipeline data (replayed from JSONL in loadResumeState)
    // plus the fresh benchmark data. Use it directly. Only fall back to priorSummary
    // if nothing ran at all in this process.
    const summary = (!ranNewPipelineWork && !ranBenchmark && resumed.priorSummary)
      ? resumed.priorSummary
      : BASE_URL
        ? (await client.request("GET", "/v1/dev/metrics")).json as MetricsSummary
        : metricsStore.summary();

    // Drop any prior summary line before appending a fresh one.
    const withoutSummary = jsonlLines.filter((line) => {
      try {
        return asRecord(JSON.parse(line)).type !== "summary";
      } catch {
        return true;
      }
    });
    withoutSummary.push(JSON.stringify({ type: "summary", summary }));

    await mkdir(OUTPUT_DIR, { recursive: true });
    const outPath = resumePath
      ? path.resolve(resumePath)
      : path.join(OUTPUT_DIR, `run-${runStarted.replace(/[:.]/gu, "-")}.jsonl`);
    await writeFile(outPath, `${withoutSummary.join("\n")}\n`, "utf8");

    printReport(summary, callsPerProvider, totalBenchmarkCalls);
    console.log(`\nRaw JSONL written to: ${outPath}`);
  } finally {
    await client.close();
  }
}

function parseCliArgs(args: string[]): { resumePath: string | null } {
  let resumePath: string | null = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--resume") {
      const next = args[i + 1];
      if (!next || next.startsWith("-")) throw new Error("--resume requires a JSONL path");
      resumePath = path.resolve(next);
      i += 1;
      continue;
    }
    if (arg.startsWith("--resume=")) {
      resumePath = path.resolve(arg.slice("--resume=".length));
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  return { resumePath };
}

function printUsage(): void {
  console.log(`Usage: npx tsx scripts/collect-metrics.ts [--resume <jsonl>]

Env:
  AI_MODE=mock|live
  BENCHMARK_CALLS_PER_PROVIDER   default 5 (×3 tasks = calls/provider)
  PIPELINE_PACE_MS               optional extra sleep after each Phase A cycle
  GOOGLE_MIN_GAP_MS              default 6500
  GROQ_MIN_GAP_MS                default 2200
  OPENROUTER_MIN_GAP_MS          default 3200
  METRICS_BASE_URL               optional remote server`);
}

function printQuotaEstimate(callsPerProvider: number, totalBenchmarkCalls: number): void {
  const geminiPipeline = 100;
  const geminiTotal = geminiPipeline + callsPerProvider;
  const groqTotal = callsPerProvider;
  const openRouterTotal = callsPerProvider;

  console.log("Estimated API calls:");
  console.log(`  Gemini     ~${geminiTotal} calls  (50 cycles × ~2 tasks/cycle avg + ${callsPerProvider} benchmark)`);
  console.log(`  Groq       ~${groqTotal}–${groqTotal + 10} calls  (pipeline fallbacks + ${callsPerProvider} benchmark)`);
  console.log(`  OpenRouter ~${openRouterTotal}–${openRouterTotal + 5} calls  (pipeline fallbacks + ${callsPerProvider} benchmark)`);
  console.log("");
  console.log(`  Gemini daily quota used: ~${pct(geminiTotal, 1_500)}%  (of 1,500 RPD)`);
  console.log(`  Groq daily quota used:   ~${pct(groqTotal, 1_000)}% (of 1,000 RPD)`);
  console.log(`  OpenRouter daily quota:  ~${pct(openRouterTotal, 50)}% of 50 RPD unfunded / ~${pct(openRouterTotal, 1_000)}% of 1,000 RPD funded`);
  console.log("");
  console.log("  ⚠  OpenRouter RPD is tight if account is unfunded (50 RPD cap).");
  console.log(`     Reduce with BENCHMARK_CALLS_PER_PROVIDER=3 (currently ${BENCHMARK_CALLS_PER_PROVIDER}; ${totalBenchmarkCalls} Phase B calls).`);
  console.log("");
}

async function loadResumeState(resumePath: string): Promise<{
  lines: string[];
  completedCycles: Set<number>;
  benchmarkDone: boolean;
  priorSummary: MetricsSummary | null;
}> {
  const raw = await readFile(resumePath, "utf8");
  const lines = raw.split("\n").map((line) => line.trim()).filter(Boolean);
  const completedCycles = new Set<number>();
  let benchmarkDone = false;
  let priorSummary: MetricsSummary | null = null;
  const kept: string[] = [];
  for (const line of lines) {
    let parsed: Record<string, unknown>;
    try {
      parsed = asRecord(JSON.parse(line));
    } catch {
      kept.push(line);
      continue;
    }
    if (parsed.type === "pipeline_cycle" && typeof parsed.index === "number") {
      completedCycles.add(parsed.index);
      // Replay the cycle into the in-process store so Sections 1-3, 5 are non-zero on resume.
      replayCycleIntoStore(parsed);
    }
    if (parsed.type === "direct_benchmark") benchmarkDone = true;
    if (parsed.type === "summary" && isRecord(parsed.summary)) {
      priorSummary = parsed.summary as unknown as MetricsSummary;
      continue; // strip stale summary — a fresh one is written at the end
    }
    kept.push(line);
  }
  return { lines: kept, completedCycles, benchmarkDone, priorSummary };
}

/**
 * Reconstructs metricsStore entries from a pipeline_cycle JSONL record.
 * Gives us accurate latency/scale/patch-decision stats on resume without re-running the pipeline.
 * Validator by-phase breakdown is approximated: all phases pass for proposed patches,
 * schema fails once for rejected patches (conservative estimate).
 */
function replayCycleIntoStore(cycle: Record<string, unknown>): void {
  const jobId = String(cycle.jobId ?? cycle.index ?? "");
  const wallClockMs = Number(cycle.wallClockMs ?? 0);
  const expansionType = String(cycle.expansionType ?? "causal");
  const layer2Skipped = expansionType === "node_detail";
  const fixtureTag = String(cycle.fixtureTag ?? "clean");
  const sourceDocumentId = String(cycle.documentId ?? "");
  const patchStatus = String(cycle.patchStatus ?? "proposed");
  const patchId = String(cycle.patchId ?? "");
  const graphId = String(cycle.graphId ?? "");

  metricsStore.recordJobTiming({
    jobId,
    expansionType,
    startedAt: 0,
    endedAt: wallClockMs,
    layer2Skipped,
    fixtureTag,
    sourceDocumentId,
  });

  // Reconstruct validator events from patch status.
  // A proposed patch passed all 4 phases; a rejected patch failed at least schema.
  const phases = ["schema", "evidence", "ontology", "budget"] as const;
  const rejected = patchStatus === "rejected";
  for (const phase of phases) {
    const phaseFailed = rejected && phase === "schema"; // first-phase failure is most common
    metricsStore.recordValidatorEvent({
      jobId,
      phase,
      passed: !phaseFailed,
      rejectionReason: phaseFailed ? "replay_approximation" : undefined,
      fixtureTag,
    });
    if (phaseFailed) break; // validators short-circuit after first failure
  }

  // Reconstruct patch decisions from the review field.
  const review = asRecord(cycle.review);
  const decisions = Array.isArray(review.decisions) ? review.decisions : [];
  for (const d of decisions.map(asRecord)) {
    if (d.operation_id) {
      metricsStore.recordPatchDecision({
        patchId,
        graphId,
        operationId: String(d.operation_id),
        decision: String(d.decision ?? "accept") as "accept" | "reject",
      });
    }
  }
}


function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function writeCheckpoint(
  lines: string[],
  runStarted: string,
  resumePath: string | null,
): Promise<void> {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const outPath = resumePath
    ? path.resolve(resumePath)
    : path.join(OUTPUT_DIR, `run-${runStarted.replace(/[:.]/gu, "-")}.jsonl`);
  await writeFile(outPath, `${lines.join("\n")}\n`, "utf8");
}

function buildSchedule(
  cleanDocs: Array<{ id: string; relativePath: string }>,
  advDocs: Array<{ id: string; relativePath: string }>,
): CyclePlan[] {
  const tagForAdv = (id: string): string => {
    if (id.includes("schema")) return "adversarial_schema";
    if (id.includes("ontology")) return "adversarial_ontology";
    if (id.includes("budget")) return "adversarial_budget";
    return "adversarial_evidence";
  };

  const schedule: CyclePlan[] = [];
  for (const doc of cleanDocs) {
    schedule.push({ documentId: doc.id, relativePath: doc.relativePath, fixtureTag: "clean", expansionType: "causal" });
    schedule.push({ documentId: doc.id, relativePath: doc.relativePath, fixtureTag: "clean", expansionType: "causal" });
  }
  for (const doc of advDocs) {
    schedule.push({
      documentId: doc.id,
      relativePath: doc.relativePath,
      fixtureTag: tagForAdv(doc.id),
      expansionType: "causal",
    });
  }
  for (let i = 0; i < 15; i += 1) {
    const doc = cleanDocs[i % cleanDocs.length]!;
    schedule.push({ documentId: doc.id, relativePath: doc.relativePath, fixtureTag: "clean", expansionType: "node_detail" });
  }
  for (const doc of advDocs) {
    schedule.push({
      documentId: doc.id,
      relativePath: doc.relativePath,
      fixtureTag: tagForAdv(doc.id),
      expansionType: "node_detail",
    });
    schedule.push({
      documentId: doc.id,
      relativePath: doc.relativePath,
      fixtureTag: tagForAdv(doc.id),
      expansionType: "node_detail",
    });
  }
  if (schedule.length !== 50) throw new Error(`Expected 50 cycles, built ${schedule.length}`);
  return schedule;
}

async function loadFixtureIds(kind: "clean" | "adversarial"): Promise<Array<{ id: string; relativePath: string }>> {
  const dir = path.join(FIXTURES_ROOT, kind);
  const files = (await readdir(dir)).filter((name) => name.endsWith(".txt")).sort();
  return files.map((name) => ({
    id: name.replace(/\.txt$/u, ""),
    relativePath: path.join(kind, name),
  }));
}

async function runPipelineCycle(
  client: HttpClient,
  plan: CyclePlan,
  sourceText: string,
  index: number,
): Promise<Record<string, unknown>> {
  const create = await client.request("POST", "/v1/graphs", {
    body: {
      title: `metrics ${plan.documentId} #${index}`,
      source_text: sourceText,
      start_initial_expansion: false,
    },
    headers: { "idempotency-key": `metrics-create-${index}-${Date.now()}` },
  });
  if (create.status >= 400) throw new Error(`create graph failed (${create.status}): ${JSON.stringify(create.json)}`);
  const graph = asRecord(asRecord(create.json).graph);
  const graphId = String(graph.id);
  const version = Number(graph.version);
  const rootIds = Array.isArray(graph.root_node_ids) ? graph.root_node_ids.map(String) : [];

  const pipelineStartedAt = Date.now();
  const expansion = await client.request("POST", `/v1/graphs/${graphId}/expansions`, {
    body: {
      expansion_type: plan.expansionType,
      base_graph_version: version,
      target_node_ids: rootIds.slice(0, 1),
      _metricsFixtureTag: plan.fixtureTag,
      _metricsSourceDocumentId: plan.documentId,
      _metricsSourceText: sourceText,
    },
    headers: { "idempotency-key": `metrics-expand-${index}-${Date.now()}` },
  });
  if (expansion.status >= 400) throw new Error(`expansion failed (${expansion.status}): ${JSON.stringify(expansion.json)}`);
  const expansionBody = asRecord(expansion.json);
  const job = asRecord(expansionBody.job);
  const patch = asRecord(expansionBody.patch);
  const jobId = String(job.id);
  const patchId = String(patch.id);

  const terminalStage = await pollJobEvents(client, jobId);
  const wallClockMs = Date.now() - pipelineStartedAt;

  const patchGet = await client.request("GET", `/v1/graphs/${graphId}/patches/${patchId}`);
  const patchBody = asRecord(patchGet.json);
  const operations = Array.isArray(patchBody.operations) ? patchBody.operations : [];
  const patchStatus = String(patchBody.status);

  let review: unknown = null;
  if (patchStatus === "proposed" && operations.length > 0) {
    const decisions = operations.map((op, opIndex) => {
      const record = asRecord(op);
      const accept = ((index * 2 + opIndex) % 10) < ACCEPT_RATIO * 10;
      return {
        operation_id: String(record.operation_id),
        decision: accept ? "accept" : "reject",
      };
    });
    const reviewResponse = await client.request("POST", `/v1/graphs/${graphId}/patches/${patchId}/reviews`, {
      body: {
        review_id: `review_${index}`,
        base_graph_version: Number(patchBody.base_graph_version ?? version),
        decisions,
      },
      headers: { "idempotency-key": `metrics-review-${index}-${Date.now()}` },
    });
    review = reviewResponse.json;
  }

  return {
    documentId: plan.documentId,
    fixtureTag: plan.fixtureTag,
    expansionType: plan.expansionType,
    graphId,
    jobId,
    patchId,
    patchStatus,
    operationCount: operations.length,
    terminalStage,
    wallClockMs,
    review,
  };
}

async function pollJobEvents(client: HttpClient, jobId: string): Promise<string> {
  const terminalStages = new Set(["ready_for_review", "completed", "failed"]);
  const deadline = Date.now() + 60_000;
  let afterSequence = 0;
  while (Date.now() < deadline) {
    const response = await client.request(
      "GET",
      `/v1/jobs/${jobId}/events?format=json&after_sequence=${afterSequence}`,
    );
    if (response.status >= 400) {
      throw new Error(`job event poll failed (${response.status}): ${JSON.stringify(response.json)}`);
    }
    const body = asRecord(response.json);
    const items = Array.isArray(body.items) ? body.items.map(asRecord) : [];
    for (const event of items) {
      const stage = String(event.stage ?? "");
      if (terminalStages.has(stage)) return stage;
    }
    afterSequence = Number(body.last_sequence ?? afterSequence);
    await sleep(100);
  }
  throw new Error(`job ${jobId} did not reach a terminal stage within 60 seconds`);
}

async function runDirectBenchmark(
  client: HttpClient,
  governor: RateGovernor,
): Promise<Array<Record<string, unknown>>> {
  const manifest = {
    job_id: "benchmark_context",
    context_manifest_id: "manifest_benchmark",
    context: {
      excerpt: "On March 12th I told Dana I cannot take weekend pages anymore.",
      actors: ["Dana", "Jordan"],
    },
  };
  const results: Array<Record<string, unknown>> = [];

  for (const provider of PROVIDERS) {
    for (const task of BENCHMARK_TASKS) {
      for (let i = 0; i < BENCHMARK_CALLS_PER_PROVIDER; i += 1) {
        const jobId = `bench_${provider}_${task}_${i}`;
        let response: { status: number; json: unknown };
        try {
          response = await benchmarkWithRetry(client, governor, {
            provider,
            task,
            job_id: jobId,
            input: { ...manifest, job_id: jobId },
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.warn(`  [benchmark error] ${provider}/${task} #${i}: ${message}`);
          results.push({ provider, task, index: i, response: { ok: false, error: message }, callError: true });
          continue;
        }
        // 503 from a dead model / missing gateway — record failure but don't bail entire benchmark
        if (response.status === 503 || response.status === 404) {
          console.warn(`  [benchmark skip] ${provider}/${task} #${i}: status ${response.status} — recording failure, continuing`);
          results.push({ provider, task, index: i, response: response.json, callError: true });
          continue;
        }
        // Hard non-rate-limit error from the framework itself (misconfiguration)
        if (response.status >= 400 && response.status !== 429) {
          if (AI_MODE === "mock") {
            console.warn(
              `  skipping remaining Phase B calls — benchmark unavailable in mock mode; use AI_MODE=live for provider timings`,
            );
            return results;
          }
          // Record failure and move on; don't abort other providers
          console.warn(`  [benchmark fail] ${provider}/${task} #${i}: status ${response.status}`);
          results.push({ provider, task, index: i, response: response.json, callError: true });
          continue;
        }
        results.push({ provider, task, index: i, response: response.json });
      }
    }
  }
  return results;
}

async function benchmarkWithRetry(
  client: HttpClient,
  governor: RateGovernor,
  body: Record<string, unknown>,
  maxAttempts = 3,
): Promise<{ status: number; json: unknown }> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (AI_MODE === "live") await governor.throttle(String(body.provider));
    const response = await client.request("POST", "/v1/dev/benchmark", { body });
    const rateLimited = response.status === 429 || isRateLimitedPayload(response.json);
    if (rateLimited) {
      const retryAfter = extractRetryAfter(response.json) ?? Math.min(120, 2 ** (attempt + 1) * 10);
      console.warn(`  [429] provider=${body.provider} attempt=${attempt + 1}/${maxAttempts} — sleeping ${retryAfter}s`);
      await sleep(retryAfter * 1_000);
      continue;
    }
    return response;
  }
  return { status: 429, json: { ok: false, error: "rate_limit_exhausted_after_retries" } };
}

function isRateLimitedPayload(json: unknown): boolean {
  const record = asRecord(json);
  const error = asRecord(record.error);
  const code = String(error.code ?? record.error ?? "").toUpperCase();
  return code.includes("RATE")
    || (code === "PROVIDER_UNAVAILABLE" && String(error.message ?? "").includes("rate"));
}

function extractRetryAfter(json: unknown): number | null {
  const record = asRecord(json);
  const error = asRecord(record.error);
  const candidates = [
    record.retry_after_seconds,
    error.retry_after_seconds,
    record.retryAfterSeconds,
    error.retryAfterSeconds,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "number" && Number.isFinite(candidate) && candidate > 0) {
      return Math.min(120, Math.ceil(candidate));
    }
  }
  return null;
}

async function createClient(): Promise<HttpClient> {
  if (BASE_URL) {
    return {
      async request(method, urlPath, options = {}) {
        const response = await fetch(`${BASE_URL}${urlPath}`, {
          method,
          headers: {
            "content-type": "application/json",
            accept: "application/json",
            "x-demo-user-id": DEMO_USER,
            "x-workspace-id": DEMO_WORKSPACE,
            ...options.headers,
          },
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
        });
        const text = await response.text();
        let json: unknown = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = { raw: text };
        }
        return { status: response.status, json };
      },
      async close() {
        // remote client — nothing to close
      },
    };
  }

  const config = loadConfig({
    ...process.env,
    NODE_ENV: "development",
    ADAPTER_MODE: "demo",
    AI_MODE,
    LOG_LEVEL: "error",
    RATE_LIMIT_ENABLED: "false",
    STORY_COMPILER_MODEL: process.env.STORY_COMPILER_MODEL?.includes("/") || process.env.STORY_COMPILER_MODEL?.startsWith("llama")
      ? (process.env.GEMINI_MODEL ?? "gemini-2.5-flash")
      : (process.env.STORY_COMPILER_MODEL ?? process.env.GEMINI_MODEL ?? "gemini-2.5-flash"),
    BOUNDED_REASONER_MODEL: process.env.BOUNDED_REASONER_MODEL?.includes("/") || process.env.BOUNDED_REASONER_MODEL?.startsWith("llama")
      ? (process.env.GEMINI_MODEL ?? "gemini-2.5-flash")
      : (process.env.BOUNDED_REASONER_MODEL ?? process.env.GEMINI_MODEL ?? "gemini-2.5-flash"),
    RESPONSE_GENERATOR_MODEL: process.env.RESPONSE_GENERATOR_MODEL?.includes("/") || process.env.RESPONSE_GENERATOR_MODEL?.startsWith("llama")
      ? (process.env.GEMINI_MODEL ?? "gemini-2.5-flash")
      : (process.env.RESPONSE_GENERATOR_MODEL ?? process.env.GEMINI_MODEL ?? "gemini-2.5-flash"),
    NODE_EXPANSION_MODEL: process.env.NODE_EXPANSION_MODEL?.includes("/") || process.env.NODE_EXPANSION_MODEL?.startsWith("llama")
      ? (process.env.GEMINI_MODEL ?? "gemini-2.5-flash")
      : (process.env.NODE_EXPANSION_MODEL ?? process.env.GEMINI_MODEL ?? "gemini-2.5-flash"),
  });
  const app = await buildApp({ config, logger: false });
  return {
    async request(method, urlPath, options = {}) {
      const response = await app.inject({
        method: method as "GET" | "POST",
        url: urlPath,
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          "x-demo-user-id": DEMO_USER,
          "x-workspace-id": DEMO_WORKSPACE,
          ...options.headers,
        },
        payload: options.body,
      });
      let json: unknown = null;
      try {
        json = response.json();
      } catch {
        json = { raw: response.body };
      }
      return { status: response.statusCode, json };
    },
    async close() {
      await app.close();
    },
  };
}

function printReport(
  summary: MetricsSummary,
  callsPerProvider: number,
  totalBenchmarkCalls: number,
): void {
  const { pipeline, direct_benchmark: direct } = summary;
  console.log("");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("SECTION 1 · LATENCY  [resume metric]");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`  All ${pipeline.runs} jobs       median: ${pipeline.latency.all.median_ms}ms   p95: ${pipeline.latency.all.p95_ms}ms`);
  console.log(`  With Layer 2      median: ${pipeline.latency.with_layer2.median_ms}ms   p95: ${pipeline.latency.with_layer2.p95_ms}ms`);
  console.log(`  Without Layer 2   median: ${pipeline.latency.no_layer2.median_ms}ms   p95: ${pipeline.latency.no_layer2.p95_ms}ms`);

  console.log("");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("SECTION 2 · SCALE  [resume metric]");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`  Pipeline cycles:          ${pipeline.scale.total_jobs}`);
  console.log(`  Source documents used:    ${pipeline.scale.unique_source_documents}  (10 clean, 5 adversarial)`);
  console.log(`  Graph nodes committed:    ${pipeline.scale.total_nodes_committed}`);
  console.log(`  Graph edges committed:    ${pipeline.scale.total_edges_committed}`);

  console.log("");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("SECTION 3 · VALIDATOR RELIABILITY  [resume metric — cite this]");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  const v = pipeline.validator;
  const passPct = v.total_checks === 0 ? 0 : Math.round((v.passed / v.total_checks) * 1000) / 10;
  console.log(`  Total validator checks:   ${v.total_checks}`);
  console.log(`  Passed:   ${v.passed}  (${passPct}%)`);
  console.log(`  Rejected: ${v.rejected}  (${v.rejection_rate_pct}%)`);
  console.log("");
  console.log("  By phase:");
  for (const phase of ["schema", "evidence", "ontology", "budget"] as const) {
    const row = v.by_phase[phase];
    console.log(`    ${phase.padEnd(9)} pass: ${row.passed}  fail: ${row.rejected}`);
  }
  console.log("");
  console.log(`  Clean fixtures only:       rejection rate: ${v.natural_rejection_rate_pct}%`);
  console.log(`  Adversarial fixtures only: rejection rate: ${v.adversarial_rejection_rate_pct}%`);
  console.log("  (Shows validator is active, not just lucky)");

  console.log("");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("SECTION 4A · DIRECT PROVIDER BENCHMARK  [resume metric]");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("  Method: direct single-provider calls, no fallback");
  console.log(`  ${callsPerProvider} calls each × 3 providers = ${totalBenchmarkCalls} total`);
  console.log("");
  for (const provider of PROVIDERS) {
    const row = direct.by_provider[provider];
    if (!row) {
      console.log(`  ${provider.padEnd(11)} (no calls recorded — live gateway required)`);
      continue;
    }
    console.log(
      `  ${provider.padEnd(11)} median: ${row.median_ms}ms  p95: ${row.p95_ms}ms  failures: ${row.failures}/${row.calls}  (${row.failure_rate_pct}%)`,
    );
  }
  console.log("");
  console.log("  By task:");
  for (const task of BENCHMARK_TASKS) {
    const parts = PROVIDERS.map((provider) => {
      const ms = direct.by_provider[provider]?.by_task[task]?.median_ms;
      return `${provider} ${ms ?? "—"}ms`;
    });
    console.log(`    ${task.padEnd(18)} ${parts.join(" | ")}`);
  }

  console.log("");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("SECTION 4B · FALLBACK CHAIN BEHAVIOR  [context only]");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  const fallbacks = pipeline.fallback_chain.total_fallback_attempts;
  if (fallbacks === 0) {
    console.log("  No provider failures triggered fallback during this run");
  } else {
    console.log(`  Natural fallbacks triggered during ${pipeline.runs} pipeline cycles:`);
    console.log(`  ${fallbacks} fallback attempts (sourced from real failures)`);
    for (const [provider, row] of Object.entries(pipeline.fallback_chain.by_provider)) {
      console.log(`    ${provider}: calls=${row.calls} ok=${row.successes} fail=${row.failures}`);
    }
  }

  console.log("");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("SECTION 5 · PATCH DECISIONS  [pipeline health — not a resume metric]");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  const decisions = pipeline.patch_decisions.by_decision;
  console.log(`  accept: ${decisions.accept ?? 0}  reject: ${decisions.reject ?? 0}  defer: ${decisions.defer ?? 0}`);
  console.log("  (70/30 split applied by script; not indicative of user behavior)");
}

function pct(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Math.round((numerator / denominator) * 1_000) / 10;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
