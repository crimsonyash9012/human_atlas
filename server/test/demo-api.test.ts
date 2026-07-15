import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { IdentityContext } from "../src/domain/types.js";
import { DomainError } from "../src/domain/errors.js";
import { DemoWorkflowEngine } from "../src/infrastructure/demo-adapters.js";
import { DemoAtlasRepository } from "../src/infrastructure/demo-repository.js";

const identity: IdentityContext = {
  user_id: "user_demo",
  workspace_id: "workspace_demo",
  roles: ["owner"],
  entitlements: ["graph:read", "graph:write", "ai:expand"],
};

test("demo graph reads are bounded and workspace scoped", async () => {
  const repository = new DemoAtlasRepository();
  const page = await repository.listGraphs(identity, { limit: 10 });
  assert.equal(page.total, 2);
  assert.equal(page.items[0]?.id, "graph_reflection");

  const neighborhood = await repository.getNeighborhood(identity, "graph_reflection", {
    seed_node_ids: ["node_criticism_pattern"],
    direction: "both",
    max_hops: 1,
    limit: 100,
    include_archived: false,
    include_proposed: false,
  });
  assert.equal(neighborhood.graph_version, 3);
  assert.ok(neighborhood.nodes.some((node) => node.id === "node_peer_counterexample"));
  assert.ok(neighborhood.edges.every((edge) => neighborhood.nodes.some((node) => node.id === edge.from_node_id)));

  await assert.rejects(
    repository.listGraphs({ ...identity, workspace_id: "workspace_other" }, { limit: 10 }),
    (error: unknown) => error instanceof DomainError && error.code === "FORBIDDEN",
  );
});

test("commands enforce graph versions and idempotency", async () => {
  const repository = new DemoAtlasRepository();
  const command = {
    command_id: "command_test_1",
    base_graph_version: 3,
    operation_type: "rename_graph" as const,
    payload: { title: "Feedback, pause, and curiosity" },
  };
  const committed = await repository.executeCommand(identity, "graph_reflection", command, "idem-command-1");
  assert.equal(committed.committed_graph_version, 4);
  assert.deepEqual(
    await repository.executeCommand(identity, "graph_reflection", command, "idem-command-1"),
    committed,
  );

  await assert.rejects(
    repository.executeCommand(identity, "graph_reflection", { ...command, command_id: "command_stale" }, "idem-command-stale"),
    (error: unknown) => error instanceof DomainError && error.code === "VERSION_CONFLICT" && error.currentResourceVersion === 4,
  );
  await assert.rejects(
    repository.executeCommand(identity, "graph_reflection", { ...command, payload: { title: "Different" } }, "idem-command-1"),
    (error: unknown) => error instanceof DomainError && error.code === "IDEMPOTENCY_MISMATCH",
  );
});

test("workflow proposals do not mutate the graph until review", async () => {
  const repository = new DemoAtlasRepository();
  const workflows = new DemoWorkflowEngine(repository);
  const before = await repository.getGraphMetadata(identity, "graph_reflection");
  const started = await workflows.startExpansion(identity, {
    graph_id: "graph_reflection",
    base_graph_version: 3,
    expansion_type: "contrast",
    target_node_ids: ["node_criticism_pattern"],
    question: null,
    idempotency_key: "idem-expansion-1",
  });
  assert.equal(started.job.state, "ready_for_review");
  assert.equal(started.patch.status, "proposed");
  assert.ok(started.job.events.some((event) => event.stage === "reasoning"));
  assert.equal((await repository.getGraphMetadata(identity, "graph_reflection")).version, before.version);

  const reviewed = await repository.reviewPatch(identity, "graph_reflection", started.patch.id, {
    review_id: "review_test_1",
    base_graph_version: 3,
    decisions: started.patch.operations.map((operation) => ({ operation_id: operation.operation_id, decision: "accept" as const })),
  }, "idem-review-1");
  assert.equal(reviewed.committed_graph_version, 4);
  assert.equal(reviewed.applied_operation_ids.length, 2);
  assert.equal((await workflows.getJob(identity, started.job.id)).state, "completed");
});

test("partial patch review can resume safely and completes only when terminal", async () => {
  const repository = new DemoAtlasRepository();
  const workflows = new DemoWorkflowEngine(repository);
  const started = await workflows.startExpansion(identity, {
    graph_id: "graph_reflection",
    base_graph_version: 3,
    expansion_type: "contrast",
    target_node_ids: ["node_criticism_pattern"],
    question: null,
    idempotency_key: "idem-expansion-partial",
  });
  const [nodeOperation, edgeOperation] = started.patch.operations;
  assert.ok(nodeOperation && edgeOperation);

  const first = await repository.reviewPatch(identity, "graph_reflection", started.patch.id, {
    review_id: "review-partial-1",
    base_graph_version: 3,
    decisions: [
      { operation_id: nodeOperation.operation_id, decision: "accept" },
      { operation_id: edgeOperation.operation_id, decision: "defer" },
    ],
  }, "idem-review-partial-1");
  assert.equal(first.patch.status, "partially_reviewed");
  assert.equal(first.committed_graph_version, 4);
  assert.deepEqual(first.deferred_operation_ids, [edgeOperation.operation_id]);
  assert.equal((await workflows.getJob(identity, started.job.id)).state, "ready_for_review");

  const second = await repository.reviewPatch(identity, "graph_reflection", started.patch.id, {
    review_id: "review-partial-2",
    base_graph_version: 4,
    decisions: [{ operation_id: edgeOperation.operation_id, decision: "accept" }],
  }, "idem-review-partial-2");
  assert.equal(second.patch.status, "committed");
  assert.equal(second.committed_graph_version, 5);
  assert.equal((await workflows.getJob(identity, started.job.id)).state, "completed");
});

test("patch review rejects protected edits without partially mutating the graph", async () => {
  const repository = new DemoAtlasRepository();
  const workflows = new DemoWorkflowEngine(repository);
  const started = await workflows.startExpansion(identity, {
    graph_id: "graph_reflection",
    base_graph_version: 3,
    expansion_type: "pattern",
    target_node_ids: ["node_criticism_pattern"],
    question: null,
    idempotency_key: "idem-expansion-protected-edit",
  });
  const operation = started.patch.operations[0]!;
  await assert.rejects(
    repository.reviewPatch(identity, "graph_reflection", started.patch.id, {
      review_id: "review-protected-edit",
      base_graph_version: 3,
      decisions: [{
        operation_id: operation.operation_id,
        decision: "edit_and_accept",
        edited_payload: { metadata: { workspace_id: "workspace_other" } },
      }],
    }, "idem-review-protected-edit"),
    (error: unknown) => error instanceof DomainError && error.code === "VALIDATION_FAILED",
  );
  assert.equal((await repository.getGraphMetadata(identity, "graph_reflection")).version, 3);
});

test("node detail skips Layer 2 and restore creates a compensating version", async () => {
  const repository = new DemoAtlasRepository();
  const workflows = new DemoWorkflowEngine(repository);
  const started = await workflows.startExpansion(identity, {
    graph_id: "graph_transition",
    base_graph_version: 1,
    expansion_type: "node_detail",
    target_node_ids: ["node_transition_goal"],
    question: null,
    idempotency_key: "idem-skip-1",
  });
  assert.equal(started.job.layer_2_skipped, true);
  assert.equal(started.job.events.some((event) => event.stage === "reasoning"), false);

  const edit = await repository.executeCommand(identity, "graph_reflection", {
    command_id: "rename-before-restore",
    base_graph_version: 3,
    operation_type: "rename_graph",
    payload: { title: "Temporary title" },
  }, "idem-rename-before-restore");
  const restored = await repository.restoreVersion(identity, "graph_reflection", {
    restore_id: "restore-test-1",
    base_graph_version: edit.committed_graph_version,
    target_version: 3,
  }, "idem-restore-1");
  assert.equal(restored.committed_graph_version, 5);
  assert.equal((await repository.getGraphMetadata(identity, "graph_reflection")).title, "Responding to feedback");
  assert.match(restored.warnings[0] ?? "", /compensating version/i);
});

test("saved resources and lexical search are deterministic", async () => {
  const repository = new DemoAtlasRepository();
  const search = await repository.search(identity, { query: "counterexample", limit: 20 });
  assert.ok(search.items.some((item) => item.resource_id === "node_peer_counterexample"));

  const saved = await repository.createSavedReference(identity, {
    target: { resource_type: "node", resource_id: "node_goal_curious_reply", version: 1 },
    reference_type: "bookmark",
    label: "Curiosity goal",
  }, "idem-saved-ref-1");
  assert.equal(saved.access_scope, "private");
  assert.ok((await repository.listSavedReferences(identity, { limit: 20 })).items.some((item) => item.id === saved.id));
});

test("initial graph creation preserves exact source evidence and is idempotent", async () => {
  const workspaceId = "11111111-1111-4111-8111-111111111111";
  const repository = new DemoAtlasRepository(workspaceId, { seed: false, runtime: "production" });
  const productionIdentity = { ...identity, workspace_id: workspaceId };
  const source = "  I stayed quiet even though I disagreed.\nLater context remains unchanged.  ";
  const input = {
    story_id: "story-test-1",
    title: "A real first atlas",
    source_text: source,
    source_storage_key: `workspaces/${workspaceId}/stories/story-test-1/revisions/1.enc`,
    language_tag: "en",
  };

  const created = await repository.createGraph(productionIdentity, input, "create-1");
  const repeated = await repository.createGraph(productionIdentity, input, "create-1");
  assert.equal(repeated.id, created.id);
  const neighborhood = await repository.getNeighborhood(productionIdentity, created.id, {
    seed_node_ids: created.root_node_ids,
    direction: "both",
    max_hops: 1,
    limit: 10,
    include_proposed: true,
    include_archived: false,
  });
  const observation = neighborhood.nodes.find((node) => node.node_type === "experience");
  assert.equal(observation?.description, "I stayed quiet even though I disagreed.");
  assert.equal(observation?.provenance.evidence[0]?.start_offset, 2);
  assert.equal(observation?.provenance.evidence[0]?.end_offset, 41);
  assert.equal(source.slice(2, 41), observation?.provenance.evidence[0]?.excerpt);
});

test("HTTP graph creation stores a source and returns the created atlas", async () => {
  const config = loadConfig({ NODE_ENV: "test", ADAPTER_MODE: "demo", LOG_LEVEL: "silent", RATE_LIMIT_MAX: "100" });
  const app = await buildApp({ config, logger: false });
  const payload = {
    title: "Breakup reflection",
    source_text: "I had a breakup last year and she cheated on me.",
    language_tag: "en",
    start_initial_expansion: true,
  };
  const created = await app.inject({
    method: "POST",
    url: "/v1/graphs",
    headers: { "content-type": "application/json", "idempotency-key": "create-breakup-reflection" },
    payload,
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().graph.title, "Breakup reflection");
  assert.match(created.json().links.graph, /^\/v1\/graphs\//u);
  assert.equal(created.json().initial_expansion.job.state, "ready_for_review");

  const repeated = await app.inject({
    method: "POST",
    url: "/v1/graphs",
    headers: { "content-type": "application/json", "idempotency-key": "create-breakup-reflection" },
    payload,
  });
  assert.equal(repeated.statusCode, 201);
  assert.equal(repeated.json().graph.id, created.json().graph.id);

  const neighborhood = await app.inject({
    method: "GET",
    url: `${created.json().links.neighborhood}?seed_node_ids=${created.json().graph.root_node_ids[0]}&include_proposed=true`,
  });
  assert.equal(neighborhood.statusCode, 200);
  assert.ok(neighborhood.json().nodes.some((node: { description?: string }) => node.description === payload.source_text));
  await app.close();
});
