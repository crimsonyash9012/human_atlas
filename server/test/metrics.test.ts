import assert from "node:assert/strict";
import test from "node:test";
import type { PatchOperation } from "../src/domain/types.js";
import { metricsStore } from "../src/infrastructure/metrics-store.js";
import {
  PATCH_OPERATION_BUDGET,
  runPatchValidators,
  validateBudget,
  validateEvidence,
  validateOntology,
  validateSchema,
} from "../src/infrastructure/patch-validators.js";

function validNodeOperation(id = "operation_1"): PatchOperation {
  return {
    operation_id: id,
    operation_type: "add",
    target_type: "node",
    target_id: null,
    payload: {
      id: `node_${id}`,
      node_type: "experience",
      label: "A dated conversation",
      epistemic_payload: { proposition: "I set a boundary during the March meeting." },
      provenance: {
        epistemic_class: "ai_inferred",
        evidence: [{ excerpt: "On March 12th I told Dana I could not cover weekends." }],
      },
      attributes: {},
    },
    depends_on_operation_ids: [],
    review_requirement: "batch_allowed",
  };
}

test("patch validators reject each deterministic phase", () => {
  const valid = validNodeOperation();
  assert.equal(validateSchema([valid]).passed, true);
  assert.equal(validateEvidence([valid]).passed, true);
  assert.equal(validateOntology([valid]).passed, true);
  assert.equal(validateBudget([valid]).passed, true);

  const badSchema = structuredClone(valid);
  badSchema.payload.label = "";
  assert.equal(validateSchema([badSchema]).passed, false);

  const badEvidence = structuredClone(valid);
  (badEvidence.payload.provenance as Record<string, unknown>).evidence = [];
  assert.equal(validateEvidence([badEvidence]).passed, false);

  const badOntology = structuredClone(valid);
  (badOntology.payload.attributes as Record<string, unknown>).claimed_roles = [
    "freely_chosen_goal",
    "externally_imposed_constraint",
  ];
  assert.equal(validateOntology([badOntology]).passed, false);

  const oversized = Array.from(
    { length: PATCH_OPERATION_BUDGET + 1 },
    (_, index) => validNodeOperation(`operation_${index}`),
  );
  assert.equal(validateBudget(oversized).passed, false);
  assert.deepEqual(runPatchValidators([badEvidence]).map((result) => result.phase), ["schema", "evidence"]);
});

test("metrics summary separates direct calls, fallbacks, and applied operations", () => {
  metricsStore.reset();
  metricsStore.recordJobTiming({
    jobId: "job_1",
    expansionType: "causal",
    startedAt: 100,
    endedAt: 200,
    layer2Skipped: false,
    fixtureTag: "clean",
    sourceDocumentId: "clean_01",
  });
  metricsStore.recordJobTiming({
    jobId: "job_2",
    expansionType: "node_detail",
    startedAt: 100,
    endedAt: 400,
    layer2Skipped: true,
    fixtureTag: "adversarial_evidence",
    sourceDocumentId: "adv_evidence_01",
  });
  metricsStore.recordValidatorEvent({
    jobId: "job_1",
    phase: "schema",
    passed: true,
    fixtureTag: "clean",
  });
  metricsStore.recordValidatorEvent({
    jobId: "job_2",
    phase: "evidence",
    passed: false,
    rejectionReason: "missing evidence",
    fixtureTag: "adversarial_evidence",
  });
  metricsStore.recordPatchDecision({
    patchId: "patch_1",
    graphId: "graph_1",
    operationId: "operation_node",
    decision: "accept",
    targetType: "node",
    applied: true,
  });
  metricsStore.recordPatchDecision({
    patchId: "patch_1",
    graphId: "graph_1",
    operationId: "operation_edge",
    decision: "accept",
    targetType: "edge",
    applied: false,
  });
  metricsStore.recordProviderCall({
    jobId: "job_1",
    task: "storyCompiler",
    provider: "groq",
    model: "pipeline-model",
    callMode: "pipeline",
    attemptIndex: 1,
    startedAt: 0,
    endedAt: 50,
    success: true,
  });
  for (let index = 0; index < 2; index += 1) {
    metricsStore.recordProviderCall({
      jobId: `benchmark_${index}`,
      task: "storyCompiler",
      provider: "google",
      model: "benchmark-model",
      callMode: "direct_benchmark",
      attemptIndex: 0,
      startedAt: 0,
      endedAt: 100 + index * 100,
      success: index === 0,
    });
  }

  const summary = metricsStore.summary();
  assert.equal(summary.pipeline.runs, 2);
  assert.equal(summary.pipeline.scale.unique_source_documents, 2);
  assert.equal(summary.pipeline.scale.total_nodes_committed, 1);
  assert.equal(summary.pipeline.scale.total_edges_committed, 0);
  assert.equal(summary.pipeline.validator.rejection_rate_pct, 50);
  assert.equal(summary.pipeline.validator.natural_rejection_rate_pct, 0);
  assert.equal(summary.pipeline.validator.adversarial_rejection_rate_pct, 100);
  assert.equal(summary.pipeline.fallback_chain.total_fallback_attempts, 1);
  assert.equal(summary.direct_benchmark.calls_per_provider, 2);
  assert.equal(summary.direct_benchmark.by_provider.google?.failures, 1);
  metricsStore.reset();
});
