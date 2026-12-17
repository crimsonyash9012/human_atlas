import assert from "node:assert/strict";
import test from "node:test";
import type { CompletionInput, CompletionResult, ModelGateway } from "../src/application/ports.js";
import { buildContext, loadStoryText, verifyQuote } from "../src/application/story-analysis.js";
import type { AtlasNode, IdentityContext } from "../src/domain/types.js";
import { DemoWorkflowEngine, InMemoryObjectStore } from "../src/infrastructure/demo-adapters.js";
import { DemoAtlasRepository } from "../src/infrastructure/demo-repository.js";
import { ProviderModelGateway } from "../src/infrastructure/provider-model-gateway.js";

const identity: IdentityContext = {
  user_id: "user_demo",
  workspace_id: "workspace_demo",
  roles: ["owner"],
  entitlements: ["graph:read", "graph:write", "ai:expand"],
};

const STORY = [
  "In Monday's standup my manager cut me off halfway through my proposal and moved on.",
  "I felt my face go hot and I said nothing for the rest of the meeting.",
  "Afterwards I told myself that my ideas are never good enough to say out loud.",
  "My friend Priya said the proposal was the best thing she heard all week.",
].join(" ");

class RecordingGateway implements ModelGateway {
  calls: CompletionInput[] = [];
  constructor(private readonly reply: (input: CompletionInput) => Record<string, unknown>) {}
  async compile() { return {}; }
  async reason() { return {}; }
  async respond() { return {}; }
  async complete(input: CompletionInput): Promise<CompletionResult> {
    this.calls.push(input);
    return { output: this.reply(input), provider: "test", model: "test-model" };
  }
}

async function createStoryGraph(models: ModelGateway) {
  const repository = new DemoAtlasRepository();
  const objects = new InMemoryObjectStore();
  const key = "workspaces/workspace_demo/stories/story-standup/revisions/1.txt";
  await objects.put(key, new TextEncoder().encode(STORY), "text/plain");
  const graph = await repository.createGraph(identity, {
    story_id: "story-standup",
    title: "Standup",
    source_text: STORY,
    source_storage_key: key,
    language_tag: "en",
  }, "create-standup");
  const workflows = new DemoWorkflowEngine(repository, models, null, objects);
  return { repository, objects, graph, workflows };
}

const initialGraphReply = () => ({
  summary: "A moment of being cut off seems to have confirmed an old belief that your ideas are not worth hearing.",
  nodes: [
    { key: "n1", node_type: "event", label: "Manager cut me off in standup", description: "Your manager interrupted your proposal.", inferred: false, evidence: ["my manager cut me off halfway through my proposal"] },
    { key: "n2", node_type: "emotion", label: "Hot-faced embarrassment", description: "You felt your face go hot.", inferred: false, evidence: ["I felt my face go hot"] },
    { key: "n3", node_type: "behavior", label: "Went silent for the meeting", description: "You stopped speaking.", inferred: false, evidence: ["I said nothing for the rest of the meeting"] },
    { key: "n4", node_type: "belief", label: "My ideas are never good enough", description: "A harsh self-judgement.", inferred: true, evidence: ["my ideas are never good enough to say out loud"] },
    { key: "n5", node_type: "need_value", label: "Need to be heard", description: "Being heard seems to matter a lot.", inferred: true, evidence: ["“cut me off halfway through   my proposal”"] },
    { key: "n6", node_type: "person", label: "Priya", description: "A friend who valued the proposal.", inferred: false, evidence: ["My friend Priya said the proposal was the best thing"] },
    { key: "n7", node_type: "pattern", label: "Invented pattern", description: "Not in the story.", inferred: true, evidence: ["this sentence is not in the story at all"] },
  ],
  edges: [
    { from: "n1", to: "n2", edge_type: "contributes_to", label: "triggered" },
    { from: "n2", to: "n3", edge_type: "contributes_to", label: "led to" },
    { from: "n4", to: "n3", edge_type: "motivated_by", label: "drives" },
    { from: "n1", to: "n1", edge_type: "contributes_to", label: "self loop" },
    { from: "n1", to: "missing", edge_type: "contributes_to", label: "dangling" },
  ],
});

test("quotes are verified against the story, tolerating typography but not invention", () => {
  assert.equal(verifyQuote(STORY, "“I felt my face go   hot”"), "I felt my face go hot");
  assert.equal(verifyQuote(STORY, "MY MANAGER CUT ME OFF"), "my manager cut me off");
  assert.equal(verifyQuote(STORY, "I was furious and shouted at him"), null);
});

test("the model receives the story, the selected node and its neighbours", async () => {
  const { repository, objects, graph } = await createStoryGraph(new RecordingGateway(() => ({})));
  const full = repository.assertGraphBaseVersion(identity, graph.id, graph.version);
  const story = await loadStoryText(full, objects);
  assert.equal(story, STORY);
  const context = buildContext(full, story, graph.root_node_ids[0]!);
  assert.equal(context.story, STORY);
  assert.equal(context.selected_node?.id, graph.root_node_ids[0]);
  assert.ok(context.selected_node?.evidence.length);
});

test("the initial analysis builds a connected multi-node map from verified quotes", async () => {
  const gateway = new RecordingGateway(initialGraphReply);
  const { repository, graph, workflows } = await createStoryGraph(gateway);
  const started = await workflows.startExpansion(identity, {
    graph_id: graph.id,
    base_graph_version: graph.version,
    expansion_type: "initial_graph",
    target_node_ids: graph.root_node_ids,
    question: null,
    idempotency_key: "initial-standup",
  });
  assert.equal(started.patch.status, "proposed");
  assert.equal(gateway.calls[0]?.task, "initial_graph");
  assert.equal((gateway.calls[0]?.payload.context as { story: string }).story, STORY);

  const nodes = started.patch.operations.filter((op) => op.target_type === "node").map((op) => op.payload as unknown as AtlasNode);
  // The invented-quote node falls back to the closest story sentence instead of an unanchored claim.
  assert.equal(nodes.length, 7);
  for (const node of nodes) {
    const excerpt = node.provenance.evidence[0]?.excerpt ?? "";
    assert.ok(STORY.includes(excerpt), `evidence for ${node.label} must come from the story`);
  }
  const needNode = nodes.find((node) => node.label === "Need to be heard")!;
  assert.equal(needNode.provenance.evidence[0]?.excerpt, "cut me off halfway through my proposal");
  assert.equal(needNode.attributes.evidence_verified, true);
  assert.equal(nodes.find((node) => node.label === "Invented pattern")?.attributes.evidence_verified, false);

  const edges = started.patch.operations.filter((op) => op.target_type === "edge").map((op) => op.payload as { from_node_id: string; to_node_id: string });
  assert.ok(edges.every((edge) => edge.from_node_id !== edge.to_node_id));
  // Three model relations plus one anchor per disconnected component (n1-n4 group, n5, n6, n7).
  assert.equal(edges.length, 3 + 4);
  assert.match(started.job.events.find((event) => event.stage === "assembling")?.message ?? "", /^Summary: /u);

  const review = await repository.reviewPatch(identity, graph.id, started.patch.id, {
    review_id: "auto",
    base_graph_version: graph.version,
    decisions: started.patch.operations.map((op) => ({ operation_id: op.operation_id, decision: "accept" as const })),
  }, "apply-standup");
  assert.equal(review.patch.status, "committed");
  assert.equal((await repository.getGraphMetadata(identity, graph.id)).counts.nodes, 2 + 7);
});

test("a question is answered from the story and the selected node, using the answer field", async () => {
  const gateway = new RecordingGateway((input) => input.task === "initial_graph"
    ? initialGraphReply()
    : {
        label: "Silence protected you from more criticism",
        proposition: "This generic field must not be used as the answer.",
        answer: "You went quiet because being cut off in front of everyone felt like proof of the belief that your ideas are not good enough.",
        node_type: "pattern",
        evidence: ["I said nothing for the rest of the meeting", "not a real quote"],
        alternative: "You may simply have been waiting for a better moment.",
        follow_up_question: "When else have you gone quiet after being interrupted?",
      });
  const { repository, graph, workflows } = await createStoryGraph(gateway);
  const initial = await workflows.startExpansion(identity, {
    graph_id: graph.id, base_graph_version: graph.version, expansion_type: "initial_graph",
    target_node_ids: graph.root_node_ids, question: null, idempotency_key: "initial-q",
  });
  await repository.reviewPatch(identity, graph.id, initial.patch.id, {
    review_id: "auto-q", base_graph_version: graph.version,
    decisions: initial.patch.operations.map((op) => ({ operation_id: op.operation_id, decision: "accept" as const })),
  }, "apply-q");
  const current = await repository.getGraphMetadata(identity, graph.id);
  const full = repository.assertGraphBaseVersion(identity, graph.id, current.version);
  const silence = full.nodes.find((node) => node.label === "Went silent for the meeting")!;

  const asked = await workflows.startExpansion(identity, {
    graph_id: graph.id,
    base_graph_version: current.version,
    expansion_type: "question",
    target_node_ids: [silence.id],
    question: "Why did I go quiet",
    idempotency_key: "question-silence",
  });
  const call = gateway.calls.at(-1)!;
  assert.equal(call.task, "question");
  assert.equal(call.payload.question, "Why did I go quiet");
  const context = call.payload.context as ReturnType<typeof buildContext>;
  assert.equal(context.story, STORY);
  assert.equal(context.selected_node?.label, "Went silent for the meeting");
  assert.ok(context.neighbors.some((neighbor) => neighbor.node.label === "Hot-faced embarrassment"));
  assert.ok(context.neighbors.some((neighbor) => neighbor.node.label === "My ideas are never good enough"));

  const node = asked.patch.operations[0]!.payload as unknown as AtlasNode;
  assert.equal(node.label, "Silence protected you from more criticism");
  assert.match(node.description ?? "", /^You went quiet because/u);
  assert.equal(node.node_type, "pattern");
  assert.deepEqual(node.provenance.evidence.map((e) => e.excerpt), ["I said nothing for the rest of the meeting"]);
  assert.equal(node.attributes.follow_up_question, "When else have you gone quiet after being interrupted?");
  assert.equal(asked.patch.operations[0]!.review_requirement, "individual_required");
  const edge = asked.patch.operations[1]!.payload as { from_node_id: string; to_node_id: string };
  assert.deepEqual([edge.from_node_id, edge.to_node_id], [node.id, silence.id]);
});

test("questions about the source node still get an evidence-anchored answer", async () => {
  const gateway = new RecordingGateway(() => ({ answer: "The story centres on being interrupted at work and what that seemed to confirm about yourself.", label: "Being interrupted", evidence: [] }));
  const { repository, graph, workflows } = await createStoryGraph(gateway);
  const full = repository.assertGraphBaseVersion(identity, graph.id, graph.version);
  const source = full.nodes.find((node) => node.node_type === "source")!;
  const asked = await workflows.startExpansion(identity, {
    graph_id: graph.id, base_graph_version: graph.version, expansion_type: "question",
    target_node_ids: [source.id], question: "What is this story about?", idempotency_key: "question-source",
  });
  assert.equal(asked.patch.status, "proposed");
  const node = asked.patch.operations[0]!.payload as unknown as AtlasNode;
  assert.ok(STORY.includes(node.provenance.evidence[0]?.excerpt ?? "missing"));
});

test("a failing model falls back to a labelled, story-anchored proposal instead of failing", async () => {
  const failing: ModelGateway = {
    async compile() { return {}; },
    async reason() { return {}; },
    async respond() { return {}; },
    async complete() { throw new Error("upstream 503"); },
  };
  const { graph, workflows } = await createStoryGraph(failing);
  const started = await workflows.startExpansion(identity, {
    graph_id: graph.id, base_graph_version: graph.version, expansion_type: "initial_graph",
    target_node_ids: graph.root_node_ids, question: null, idempotency_key: "initial-fail",
  });
  assert.equal(started.patch.status, "proposed");
  assert.equal(started.patch.generator.provider, "deterministic");
  assert.match(started.job.events.find((event) => event.stage === "reasoning")?.message ?? "", /upstream 503/u);
  assert.ok(started.patch.operations.filter((op) => op.target_type === "node").length >= 4);
});

test("the provider gateway works with only an OpenRouter key", async () => {
  const urls: string[] = [];
  const gateway = new ProviderModelGateway({
    groqApiKey: "",
    googleApiKey: "",
    openRouterApiKey: "openrouter_test",
    models: { storyCompiler: "gemini-x", boundedReasoner: "gemini-x", responseGenerator: "gemini-x", nodeExpansion: "gemini-x" },
    fallbackModels: { storyCompiler: "openai/gpt-4o-mini", boundedReasoner: "openai/gpt-4o-mini", responseGenerator: "openai/gpt-4o-mini", nodeExpansion: "openai/gpt-4o-mini" },
    requestTimeoutMs: 5_000,
    fetch: async (input) => {
      urls.push(String(input));
      return Response.json({ choices: [{ message: { content: "{\"answer\":\"grounded\"}" } }] });
    },
  });
  const result = await gateway.complete({ jobId: "job", task: "question", system: "s", payload: {} });
  assert.deepEqual(result.output, { answer: "grounded" });
  assert.equal(result.provider, "openrouter");
  assert.equal(urls.length, 1);
  assert.match(urls[0]!, /openrouter\.ai/u);
  assert.throws(() => new ProviderModelGateway({
    groqApiKey: "", googleApiKey: "", openRouterApiKey: "",
    models: { storyCompiler: "a", boundedReasoner: "a", responseGenerator: "a", nodeExpansion: "a" },
    fallbackModels: { storyCompiler: "b", boundedReasoner: "b", responseGenerator: "b", nodeExpansion: "b" },
    requestTimeoutMs: 5_000,
  }));
});
