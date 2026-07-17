/** Zero-dependency in-process singleton for honest pipeline / provider metrics. */

export type FixtureTag =
  | "clean"
  | "adversarial_schema"
  | "adversarial_evidence"
  | "adversarial_ontology"
  | "adversarial_budget"
  | string;

export type ValidatorPhase = "schema" | "evidence" | "ontology" | "budget";
export type ProviderName = "google" | "groq" | "openrouter";
export type ProviderCallMode = "pipeline" | "direct_benchmark";
export type PatchDecisionName =
  | "accept"
  | "edit_and_accept"
  | "reject"
  | "defer"
  | "request_more_evidence";

export interface JobTiming {
  jobId: string;
  expansionType: string;
  startedAt: number;
  endedAt: number;
  layer2Skipped: boolean;
  fixtureTag: FixtureTag;
  sourceDocumentId?: string;
}

export interface ValidatorEvent {
  jobId: string;
  phase: ValidatorPhase;
  passed: boolean;
  rejectionReason?: string;
  fixtureTag: FixtureTag;
}

export interface ProviderCall {
  jobId: string;
  task: string;
  provider: ProviderName;
  model: string;
  callMode: ProviderCallMode;
  attemptIndex: number;
  startedAt: number;
  endedAt: number;
  success: boolean;
  errorCode?: string;
}

export interface PatchDecisionRecord {
  patchId: string;
  graphId: string;
  operationId: string;
  decision: PatchDecisionName;
  targetType?: "node" | "edge" | string;
  /** True only when the review transaction actually applied the operation. */
  applied?: boolean;
}

export interface LatencyStats {
  median_ms: number;
  p95_ms: number;
  min_ms: number;
  max_ms: number;
}

export interface MetricsSummary {
  pipeline: {
    runs: number;
    latency: {
      all: LatencyStats;
      with_layer2: { median_ms: number; p95_ms: number };
      no_layer2: { median_ms: number; p95_ms: number };
    };
    scale: {
      total_jobs: number;
      unique_source_documents: number;
      total_nodes_committed: number;
      total_edges_committed: number;
    };
    validator: {
      total_checks: number;
      passed: number;
      rejected: number;
      rejection_rate_pct: number;
      natural_rejection_rate_pct: number;
      adversarial_rejection_rate_pct: number;
      by_phase: Record<ValidatorPhase, { passed: number; rejected: number }>;
    };
    patch_decisions: {
      total: number;
      by_decision: Record<string, number>;
    };
    fallback_chain: {
      total_fallback_attempts: number;
      by_provider: Record<string, { calls: number; successes: number; failures: number }>;
    };
  };
  direct_benchmark: {
    calls_per_provider: number;
    by_provider: Record<
      string,
      {
        calls: number;
        successes: number;
        failures: number;
        failure_rate_pct: number;
        median_ms: number;
        p95_ms: number;
        by_task: Record<string, { calls: number; median_ms: number; p95_ms: number }>;
      }
    >;
  };
}

const VALIDATOR_PHASES: ValidatorPhase[] = ["schema", "evidence", "ontology", "budget"];

function isAdversarialTag(tag: string): boolean {
  return tag.startsWith("adversarial");
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0]!;
  const rank = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  if (lower === upper) return sorted[lower]!;
  const weight = rank - lower;
  return sorted[lower]! * (1 - weight) + sorted[upper]! * weight;
}

function latencyStats(durations: number[]): LatencyStats {
  const sorted = [...durations].sort((a, b) => a - b);
  return {
    median_ms: Math.round(percentile(sorted, 50)),
    p95_ms: Math.round(percentile(sorted, 95)),
    min_ms: sorted[0] ?? 0,
    max_ms: sorted.at(-1) ?? 0,
  };
}

function roundPct(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Math.round((numerator / denominator) * 10_000) / 100;
}

class MetricsStore {
  private readonly jobTimings: JobTiming[] = [];
  private readonly validatorEvents: ValidatorEvent[] = [];
  private readonly providerCalls: ProviderCall[] = [];
  private readonly patchDecisions: PatchDecisionRecord[] = [];

  recordJobTiming(event: JobTiming): void {
    this.jobTimings.push(event);
  }

  recordValidatorEvent(event: ValidatorEvent): void {
    this.validatorEvents.push(event);
  }

  recordProviderCall(event: ProviderCall): void {
    this.providerCalls.push(event);
  }

  recordPatchDecision(event: PatchDecisionRecord): void {
    this.patchDecisions.push(event);
  }

  reset(): void {
    this.jobTimings.length = 0;
    this.validatorEvents.length = 0;
    this.providerCalls.length = 0;
    this.patchDecisions.length = 0;
  }

  snapshot(): {
    jobTimings: JobTiming[];
    validatorEvents: ValidatorEvent[];
    providerCalls: ProviderCall[];
    patchDecisions: PatchDecisionRecord[];
  } {
    return {
      jobTimings: [...this.jobTimings],
      validatorEvents: [...this.validatorEvents],
      providerCalls: [...this.providerCalls],
      patchDecisions: [...this.patchDecisions],
    };
  }

  summary(): MetricsSummary {
    const durations = this.jobTimings.map((job) => job.endedAt - job.startedAt);
    const withLayer2 = this.jobTimings
      .filter((job) => !job.layer2Skipped)
      .map((job) => job.endedAt - job.startedAt);
    const noLayer2 = this.jobTimings
      .filter((job) => job.layer2Skipped)
      .map((job) => job.endedAt - job.startedAt);

    const withStats = latencyStats(withLayer2);
    const noStats = latencyStats(noLayer2);

    const uniqueDocuments = new Set(
      this.jobTimings
        .map((job) => job.sourceDocumentId)
        .filter((id): id is string => Boolean(id)),
    );

    const applied = this.patchDecisions.filter((decision) => decision.applied === true);
    const nodesCommitted = applied.filter((decision) => decision.targetType === "node").length;
    const edgesCommitted = applied.filter((decision) => decision.targetType === "edge").length;

    const byPhase = Object.fromEntries(
      VALIDATOR_PHASES.map((phase) => {
        const events = this.validatorEvents.filter((event) => event.phase === phase);
        return [
          phase,
          {
            passed: events.filter((event) => event.passed).length,
            rejected: events.filter((event) => !event.passed).length,
          },
        ];
      }),
    ) as Record<ValidatorPhase, { passed: number; rejected: number }>;

    const totalChecks = this.validatorEvents.length;
    const passed = this.validatorEvents.filter((event) => event.passed).length;
    const rejected = totalChecks - passed;

    const natural = this.validatorEvents.filter((event) => !isAdversarialTag(event.fixtureTag));
    const adversarial = this.validatorEvents.filter((event) => isAdversarialTag(event.fixtureTag));
    const naturalRejected = natural.filter((event) => !event.passed).length;
    const adversarialRejected = adversarial.filter((event) => !event.passed).length;

    const byDecision: Record<string, number> = {};
    for (const decision of this.patchDecisions) {
      byDecision[decision.decision] = (byDecision[decision.decision] ?? 0) + 1;
    }

    const pipelineCalls = this.providerCalls.filter((call) => call.callMode === "pipeline");
    const fallbackAttempts = pipelineCalls.filter((call) => call.attemptIndex > 0);
    const fallbackByProvider: Record<string, { calls: number; successes: number; failures: number }> = {};
    for (const call of fallbackAttempts) {
      const bucket = fallbackByProvider[call.provider] ?? { calls: 0, successes: 0, failures: 0 };
      bucket.calls += 1;
      if (call.success) bucket.successes += 1;
      else bucket.failures += 1;
      fallbackByProvider[call.provider] = bucket;
    }

    const directCalls = this.providerCalls.filter((call) => call.callMode === "direct_benchmark");
    const providers = [...new Set(directCalls.map((call) => call.provider))];
    const byProvider: MetricsSummary["direct_benchmark"]["by_provider"] = {};
    for (const provider of providers) {
      const calls = directCalls.filter((call) => call.provider === provider);
      const successes = calls.filter((call) => call.success);
      const failures = calls.length - successes.length;
      const durationsMs = calls.map((call) => call.endedAt - call.startedAt);
      const stats = latencyStats(durationsMs);
      const tasks = [...new Set(calls.map((call) => call.task))];
      const byTask: Record<string, { calls: number; median_ms: number; p95_ms: number }> = {};
      for (const task of tasks) {
        const taskCalls = calls.filter((call) => call.task === task);
        const taskStats = latencyStats(taskCalls.map((call) => call.endedAt - call.startedAt));
        byTask[task] = {
          calls: taskCalls.length,
          median_ms: taskStats.median_ms,
          p95_ms: taskStats.p95_ms,
        };
      }
      byProvider[provider] = {
        calls: calls.length,
        successes: successes.length,
        failures,
        failure_rate_pct: roundPct(failures, calls.length),
        median_ms: stats.median_ms,
        p95_ms: stats.p95_ms,
        by_task: byTask,
      };
    }

    const callsPerProvider =
      providers.length === 0
        ? 0
        : Math.max(...providers.map((provider) => byProvider[provider]?.calls ?? 0));

    return {
      pipeline: {
        runs: this.jobTimings.length,
        latency: {
          all: latencyStats(durations),
          with_layer2: { median_ms: withStats.median_ms, p95_ms: withStats.p95_ms },
          no_layer2: { median_ms: noStats.median_ms, p95_ms: noStats.p95_ms },
        },
        scale: {
          total_jobs: this.jobTimings.length,
          unique_source_documents: uniqueDocuments.size,
          total_nodes_committed: nodesCommitted,
          total_edges_committed: edgesCommitted,
        },
        validator: {
          total_checks: totalChecks,
          passed,
          rejected,
          rejection_rate_pct: roundPct(rejected, totalChecks),
          natural_rejection_rate_pct: roundPct(naturalRejected, natural.length),
          adversarial_rejection_rate_pct: roundPct(adversarialRejected, adversarial.length),
          by_phase: byPhase,
        },
        patch_decisions: {
          total: this.patchDecisions.length,
          by_decision: byDecision,
        },
        fallback_chain: {
          total_fallback_attempts: fallbackAttempts.length,
          by_provider: fallbackByProvider,
        },
      },
      direct_benchmark: {
        calls_per_provider: callsPerProvider,
        by_provider: byProvider,
      },
    };
  }
}

export const metricsStore = new MetricsStore();
