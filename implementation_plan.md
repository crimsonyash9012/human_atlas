# Rate-Aware Metrics Collection — Free-Tier Strategy

## Problem

The existing `collect-metrics.ts` paces calls at only **750 ms between pipeline cycles** and **400 ms between Phase B benchmark calls** — insufficient for three free-tier providers with hard per-minute request ceilings:

| Provider | Model | Free RPM | Free RPD | Binding risk |
|---|---|---|---|---|
| **Groq** | `llama-3.3-70b-versatile` | 30 | **1,000** | RPD: 95 calls = ~10% daily quota |
| **Gemini** | `gemini-2.5-flash` | **10–15** | 1,500 | RPM: current 750ms pacing fires ~80 RPM |
| **OpenRouter** | `openai/gpt-4o-mini` (free) | **20** | **50–1,000** | RPD is the real danger |

Each pipeline cycle (Phase A) calls **Gemini as primary** for up to 4 tasks (compile → reason → respond → expand) — that's 4 Gemini calls per cycle × 50 cycles = **200 potential Gemini calls**, far above the 1,500 RPD limit only if run naively.

In practice the demo adapter short-circuits to a 2-task path, but the RPM limit (10–15) is still hit at 750ms pacing: 1 cycle ≈ 1.5–4 API calls, 750ms apart ≈ 80+ RPM against a 10-15 RPM ceiling.

## Strategy

### 1 — Per-Provider Rate Governor

A `RateGovernor` class tracks the last call timestamp per provider and enforces a minimum inter-call gap:

```
Gemini:      min gap = 6 000 ms  (10 RPM ceiling)
Groq:        min gap = 2 100 ms  (28 RPM ceiling — conservative)  
OpenRouter:  min gap = 3 100 ms  (19 RPM ceiling — conservative)
```

Before every API call the governor checks the elapsed time since the last call to that provider and sleeps the difference. This guarantees we stay well under RPM limits regardless of how fast the pipeline itself runs.

### 2 — 429-Aware Retry with Exponential Back-off

The existing `executeWithFallback` already catches errors and promotes to the next provider. We add a thin **retry wrapper around Phase B benchmark calls** (which use `callDirect` — no fallback chain):

- On 429, read `Retry-After` / `x-ratelimit-reset` header (parsed from the DomainError diagnostic)
- Sleep for `max(retryAfterSeconds, exponentialBackoff(attempt))` — capped at 120 s
- Retry up to 3 times before recording as a failure

For Phase A pipeline calls, 429s already trigger the Groq fallback, which then hits OpenRouter. The governor prevents most 429s from occurring.

### 3 — Quota Budget Guard

Before running, the script prints and confirms estimated API call counts:

```
Estimated API calls:
  Gemini     ~100 calls  (50 cycles × ~2 tasks/cycle avg)
  Groq       ~150 calls  (pipeline fallbacks + 15 benchmark)
  OpenRouter ~65  calls  (pipeline fallbacks + 15 benchmark)
  
  Gemini daily quota used: ~7%  (of 1,500 RPD)
  Groq daily quota used:   ~15% (of 1,000 RPD)
  OpenRouter daily quota:  ~13% (of 50 RPD unfunded / 1,000 RPD funded)
  
  ⚠  OpenRouter RPD is tight if account is unfunded (50 RPD cap).
     Run with --openrouter-calls=15 to limit to the benchmark only.
```

### 4 — Configurable Call Limits via Env Vars

```bash
# Reduce Phase B benchmark if daily quota is tight
BENCHMARK_CALLS_PER_PROVIDER=5   # default 15; reduce to 5 to save quota
PIPELINE_PACE_MS=7000             # override min gap (default = per-provider governor)
```

### 5 — Dry-Run Mode

```bash
AI_MODE=mock npx tsx scripts/collect-metrics.ts
```

Already works: the script respects `AI_MODE=mock` and uses the demo mock adapter. Use this to validate the full pipeline logic, file structure, and output format without spending any API quota.

### 6 — Progress Checkpointing

The script already writes JSONL lines and catches per-cycle errors. We add:
- A `--resume` flag that reads an existing JSONL file and skips already-completed cycle indices
- Partial results are still useful; the summary is computed from whatever completed

---

## Proposed Changes

### Modified: [collect-metrics.ts](file:///Users/yashkumargols/AllProjects/human%20atlas/server/scripts/collect-metrics.ts)

#### [MODIFY] Rate Governor class (new, added at top of file)

```typescript
class RateGovernor {
  private readonly lastCallAt = new Map<string, number>();
  private readonly minGapMs: Record<string, number>;

  constructor(minGapMs: Record<string, number>) {
    this.minGapMs = minGapMs;
  }

  async throttle(provider: string): Promise<void> {
    const gap = this.minGapMs[provider] ?? 1000;
    const last = this.lastCallAt.get(provider) ?? 0;
    const elapsed = Date.now() - last;
    if (elapsed < gap) await sleep(gap - elapsed);
    this.lastCallAt.set(provider, Date.now());
  }
}

const PROVIDER_GAPS: Record<string, number> = {
  google:      Number(process.env.GOOGLE_MIN_GAP_MS)      || 6_500,  // ~9 RPM
  groq:        Number(process.env.GROQ_MIN_GAP_MS)        || 2_200,  // ~27 RPM
  openrouter:  Number(process.env.OPENROUTER_MIN_GAP_MS)  || 3_200,  // ~18 RPM
};
```

#### [MODIFY] Phase A pacing

Replace the single `livePaceMs` sleep after each cycle with the governor — the governor already tracks per-provider gaps, so the pipeline sleeps only as long as the slowest active provider needs.

Key change in `runPipelineCycle`: pass the governor through the request chain. Since pipeline calls route through `ProviderModelGateway` (in-process), we intercept in the Fastify `inject` wrapper — before each `POST /v1/graphs/:id/expansions` call, we `throttle("google")` (primary provider).

#### [MODIFY] Phase B benchmark pacing

Replace the `await sleep(400)` with `await governor.throttle(provider)` — each provider's calls are already sequential in the loop, so this is exact.

#### [MODIFY] 429 retry wrapper for Phase B

```typescript
async function benchmarkWithRetry(
  client: HttpClient,
  governor: RateGovernor,
  body: Record<string, unknown>,
  maxAttempts = 3,
): Promise<{ status: number; json: unknown }> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await governor.throttle(String(body.provider));
    const response = await client.request("POST", "/v1/dev/benchmark", { body });
    if (response.status === 429) {
      const retryAfter = extractRetryAfter(response.json) ?? Math.pow(2, attempt + 1) * 10;
      console.warn(`  [429] provider=${body.provider} — sleeping ${retryAfter}s`);
      await sleep(retryAfter * 1000);
      continue;
    }
    return response;
  }
  return { status: 429, json: { error: "rate_limit_exhausted_after_retries" } };
}
```

#### [MODIFY] Quota summary printed before run

Prints estimated call counts and RPD percentages so you can abort if tight on daily quota.

#### [MODIFY] `BENCHMARK_CALLS_PER_PROVIDER` env var

Replaces hardcoded `5` in the `for (let i = 0; i < 5; i++)` loop. Default 5 (since we have 3 tasks × 5 = 15 per provider). Set to 2 to reduce to 6 calls per provider for a quick validation run.

#### [MODIFY] `--resume <path>` flag

Reads existing JSONL, extracts completed `pipeline_cycle` indices, skips them in the schedule.

---

## Total Estimated API Calls After Changes

For a **full run** (50 pipeline cycles + 45 benchmark calls):

| Provider | Phase A (pipeline, primary) | Phase A (fallback, if errors) | Phase B (benchmark) | Total | RPD% |
|---|---|---|---|---|---|
| Gemini | ~100 calls (avg 2/cycle) | 0 (primary) | 15 | **~115** | 7.7% of 1,500 |
| Groq | 0 (fallback only if Gemini fails) | ~0–10 | 15 | **~15–25** | 2.5% of 1,000 |
| OpenRouter | 0 (last resort) | ~0–5 | 15 | **~15–20** | 30–40% of 50 (⚠ unfunded) |

> [!WARNING]
> If your OpenRouter account is **unfunded** (no $10 lifetime credit), the free daily cap is only **50 RPD**. Phase B benchmark alone uses 15 of those. To be safe, reduce `BENCHMARK_CALLS_PER_PROVIDER=3` (9 calls per provider, 27 total) when unfunded.

> [!IMPORTANT]
> **Recommended first run:** `AI_MODE=mock npx tsx scripts/collect-metrics.ts` — validates everything without spending quota. Then run with `AI_MODE=live BENCHMARK_CALLS_PER_PROVIDER=5` for a real but conservative run.

---

## Estimated Wall Clock Time

With rate governing:
- **Phase A (50 cycles):** Each cycle triggers 1 Gemini call at minimum (the story compiler). Governor enforces 6.5s gap → `50 × 6.5s = ~5.4 min` minimum, plus actual LLM latency (~3–8s per call) → **~15–25 minutes total**
- **Phase B (45 calls, 15 per provider):** 15 calls × 6.5s (Google) + 15 × 2.2s (Groq) + 15 × 3.2s (OpenRouter) = ~180s = **~3 minutes**
- **Grand total: ~20–30 minutes for a full run**

With `BENCHMARK_CALLS_PER_PROVIDER=5` (reduced): ~18–25 minutes.

---

## Verification Plan

```bash
# Step 1 — dry run (no API calls, validates logic)
cd server && AI_MODE=mock npx tsx scripts/collect-metrics.ts

# Step 2 — conservative live run (reduced benchmark calls)
cd server && AI_MODE=live BENCHMARK_CALLS_PER_PROVIDER=5 npx tsx scripts/collect-metrics.ts

# Step 3 — full run
cd server && AI_MODE=live npx tsx scripts/collect-metrics.ts
```

Expected: all 50 cycles complete, Phase B shows 3 providers with realistic timing spread, no unhandled 429s.
