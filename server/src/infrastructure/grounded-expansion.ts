import type { CompletionInput, CompletionResult, ModelGateway, ObjectStore } from "../application/ports.js";
import {
  INITIAL_GRAPH_PROMPT,
  QUESTION_PROMPT,
  bestSupportingSentence,
  buildContext,
  clip,
  expansionDefaults,
  expansionPrompt,
  loadStoryText,
  parseExpansion,
  parseInitialGraph,
  parseQuestionAnswer,
  sentences,
  type AnalysisContext,
  type ProposedElement,
} from "../application/story-analysis.js";
import type {
  AtlasEdge,
  AtlasGraph,
  AtlasNode,
  Confidence,
  EdgeType,
  ExpansionRequest,
  IdentityContext,
  NodeType,
  PatchOperation,
} from "../domain/types.js";
import { makeMetadata, makeProvenance } from "./demo-data.js";
import type { OntologyIndex } from "./ontology-index.js";

/**
 * Builds a proposed patch from a grounded model analysis.
 *
 * One code path serves every engine (demo, Temporal and Postgres): the model always receives the
 * story, the selected node, its neighbours and the rest of the map; every quote it returns is
 * checked against the story before it becomes evidence on a node.
 */

export interface GroundedBuildInput {
  identity: IdentityContext;
  input: ExpansionRequest;
  graph: AtlasGraph;
  target: AtlasNode;
  jobId: string;
  models: ModelGateway;
  objects?: ObjectStore | null;
  ontologyIndex?: OntologyIndex | null;
  nextId: (prefix: string) => string;
  nextTime: () => string;
  /** Prefix for proposed IDs; production uses UUID-backed IDs from the same generator. */
  idPrefix?: { node: string; edge: string };
}

export interface GroundedBuildResult {
  operations: PatchOperation[];
  provider: string;
  model: string | null;
  /** Set when the configured model failed or returned nothing usable and a fallback was used. */
  fallbackReason: string | null;
  summary: string | null;
  contextNote: string;
}

/** Initial graphs are larger than a single expansion: up to 12 nodes, their relations and anchors. */
export const INITIAL_GRAPH_OPERATION_BUDGET = 48;
const MAX_INITIAL_RELATIONS = 20;

export async function buildGroundedOperations(build: GroundedBuildInput): Promise<GroundedBuildResult> {
  const { input, graph, target } = build;
  const story = await loadStoryText(graph, build.objects);
  const isInitial = input.expansion_type === "initial_graph";
  const context = buildContext(graph, story, isInitial ? null : target.id);
  const request = completionRequest(build.jobId, input, context);

  let completion: CompletionResult | null = null;
  let fallbackReason: string | null = null;
  if (build.models.complete) {
    try {
      completion = await build.models.complete(request);
    } catch (error) {
      fallbackReason = `The AI provider failed (${error instanceof Error ? clip(error.message, 160) : "unknown error"}).`;
    }
  } else {
    fallbackReason = "No AI provider is configured.";
  }

  const contextNote = isInitial
    ? `Context: the full story (${story.length.toLocaleString("en-US")} characters).`
    : `Context: the full story, “${clip(target.label, 60)}” and ${context.neighbors.length} connected node${context.neighbors.length === 1 ? "" : "s"}.`;

  const assemble = (output: Record<string, unknown>) => {
    if (isInitial) return initialGraphOperations(build, story, output);
    if (input.expansion_type === "question") return questionOperations(build, story, output);
    return expansionOperations(build, story, context, output);
  };

  if (completion) {
    const assembled = assemble(completion.output);
    if (assembled.operations.length > 0) {
      return { ...assembled, provider: completion.provider, model: completion.model, fallbackReason: null, contextNote };
    }
    fallbackReason = "The AI response contained no grounded proposals.";
  }
  const fixture = fixtureCompletion(request);
  const assembled = assemble(fixture.output);
  return { ...assembled, provider: fixture.provider, model: fixture.model, fallbackReason, contextNote };
}

function completionRequest(jobId: string, input: ExpansionRequest, context: AnalysisContext): CompletionInput {
  if (input.expansion_type === "initial_graph") {
    return { jobId, task: "initial_graph", system: INITIAL_GRAPH_PROMPT, payload: { context }, maxOutputTokens: 4_096 };
  }
  if (input.expansion_type === "question") {
    return { jobId, task: "question", system: QUESTION_PROMPT, payload: { question: input.question?.trim() ?? "", context }, maxOutputTokens: 1_600 };
  }
  return {
    jobId,
    task: "expansion",
    system: expansionPrompt(input.expansion_type),
    payload: { expansion_type: input.expansion_type, request: input.question?.trim() || null, context },
    maxOutputTokens: 1_600,
  };
}

// ── Operations ──────────────────────────────────────────────────────────────────

type Assembled = { operations: PatchOperation[]; summary: string | null };

function initialGraphOperations(build: GroundedBuildInput, story: string, output: Record<string, unknown>): Assembled {
  const parsed = parseInitialGraph(output, story);
  if (parsed.elements.length === 0) return { operations: [], summary: null };
  const operations: PatchOperation[] = [];
  const idByKey = new Map<string, string>();
  const opByKey = new Map<string, string>();
  for (const element of parsed.elements) {
    const node = makeNode(build, element, {
      tags: ["initial", element.inferred ? "inferred" : "extracted"],
      rationale: element.inferred
        ? "Inferred by the story analysis from the quoted passage; it is a possibility, not a conclusion."
        : "Stated in the story and extracted with the quoted passage.",
    });
    const operationId = build.nextId("operation");
    idByKey.set(element.key, node.id);
    opByKey.set(element.key, operationId);
    operations.push(nodeOperation(operationId, node, reviewRequirement(node.node_type)));
  }

  // Relations proposed by the model, then one anchor per disconnected component so the new map
  // always hangs off the story's first observation.
  const parent = new Map<string, string>(parsed.elements.map((e) => [e.key, e.key]));
  const find = (key: string): string => {
    let root = key;
    while (parent.get(root) !== root) root = parent.get(root)!;
    return root;
  };
  for (const relation of parsed.relations.slice(0, MAX_INITIAL_RELATIONS)) {
    const edge = makeEdge(build, idByKey.get(relation.from)!, idByKey.get(relation.to)!, relation.edge_type, relation.label);
    operations.push(edgeOperation(build.nextId("operation"), edge, [opByKey.get(relation.from)!, opByKey.get(relation.to)!]));
    parent.set(find(relation.from), find(relation.to));
  }
  const anchored = new Set<string>();
  for (const element of parsed.elements) {
    const root = find(element.key);
    if (anchored.has(root)) continue;
    anchored.add(root);
    const edge = makeEdge(build, idByKey.get(element.key)!, build.target.id, "part_of", "part of this story");
    operations.push(edgeOperation(build.nextId("operation"), edge, [opByKey.get(element.key)!]));
  }
  return { operations, summary: parsed.summary || null };
}

function questionOperations(build: GroundedBuildInput, story: string, output: Record<string, unknown>): Assembled {
  const question = build.input.question?.trim() ?? "";
  const parsed = parseQuestionAnswer(output, story, question, build.target);
  if (!parsed || parsed.evidence.length === 0) return { operations: [], summary: null };
  const node = makeNode(
    build,
    {
      key: "answer",
      node_type: parsed.node_type,
      label: parsed.label,
      description: parsed.answer,
      inferred: true,
      evidence: parsed.evidence,
      evidence_verified: parsed.evidence_verified,
    },
    {
      polarity: "uncertain",
      context: `Answer to “${clip(question, 160)}” about ${clip(build.target.label, 80)}`,
      attributes: {
        source_question: question,
        answer: parsed.answer,
        alternative_reading: parsed.alternative || null,
        follow_up_question: parsed.follow_up_question || null,
        open_questions: parsed.follow_up_question ? [parsed.follow_up_question] : [],
      },
      tags: ["question", "answer"],
      rationale: "Answers your question from the story, the selected node and its connections. Review before adding it to the map.",
    },
  );
  const nodeOperationId = build.nextId("operation");
  const edge = makeEdge(build, node.id, build.target.id, "derived_from", "answers your question about");
  return {
    operations: [
      nodeOperation(nodeOperationId, node, "individual_required"),
      edgeOperation(build.nextId("operation"), edge, [nodeOperationId]),
    ],
    summary: null,
  };
}

function expansionOperations(build: GroundedBuildInput, story: string, context: AnalysisContext, output: Record<string, unknown>): Assembled {
  const existing = [build.target.label, ...context.neighbors.map((n) => n.node.label), ...context.other_nodes.map((n) => n.label)];
  const proposals = parseExpansion(output, story, build.input.expansion_type, existing);
  const operations: PatchOperation[] = [];
  for (const proposal of proposals) {
    const node = makeNode(build, proposal, {
      tags: [build.input.expansion_type],
      attributes: build.input.expansion_type === "causal"
        ? { open_questions: ["What evidence would distinguish this from a situational explanation?"] }
        : {},
      rationale: `Proposed by a ${build.input.expansion_type.replace(/_/gu, " ")} expansion of “${clip(build.target.label, 60)}”, grounded in the quoted passage.`,
    });
    const nodeOperationId = build.nextId("operation");
    const [from, to] = proposal.direction === "from_selected" ? [build.target.id, node.id] : [node.id, build.target.id];
    const edge = makeEdge(build, from, to, proposal.edge_type, proposal.edge_label);
    operations.push(
      nodeOperation(nodeOperationId, node, reviewRequirement(node.node_type)),
      edgeOperation(build.nextId("operation"), edge, [nodeOperationId]),
    );
  }
  return { operations, summary: null };
}

function reviewRequirement(type: NodeType): PatchOperation["review_requirement"] {
  return type === "pattern" || type === "need_value" ? "individual_required" : "batch_allowed";
}

function nodeOperation(operationId: string, node: AtlasNode, review: PatchOperation["review_requirement"]): PatchOperation {
  return {
    operation_id: operationId,
    operation_type: "add",
    target_type: "node",
    target_id: null,
    payload: node as unknown as Record<string, unknown>,
    depends_on_operation_ids: [],
    review_requirement: review,
  };
}

function edgeOperation(operationId: string, edge: AtlasEdge, dependsOn: string[]): PatchOperation {
  return {
    operation_id: operationId,
    operation_type: "add",
    target_type: "edge",
    target_id: null,
    payload: edge as unknown as Record<string, unknown>,
    depends_on_operation_ids: [...new Set(dependsOn)],
    review_requirement: "batch_allowed",
  };
}

function makeNode(
  build: GroundedBuildInput,
  element: ProposedElement,
  options: {
    polarity?: AtlasNode["epistemic_payload"]["polarity"];
    context?: string;
    attributes?: Record<string, unknown>;
    tags: string[];
    rationale: string;
  },
): AtlasNode {
  const band: Confidence["band"] = element.inferred ? "tentative" : "moderate";
  const provenance = makeProvenance({
    epistemicClass: element.inferred ? "ai_inferred" : "ai_extracted",
    reviewState: "proposed",
    band,
    score: element.inferred ? 0.55 : 0.72,
    jobId: build.jobId,
    sourceScope: [build.graph.source_story_ids[0] ?? build.graph.id],
    evidenceExcerpt: element.evidence[0],
    rationale: options.rationale,
  });
  for (const excerpt of element.evidence.slice(1)) {
    const extra = makeProvenance({ epistemicClass: provenance.epistemic_class, evidenceExcerpt: excerpt, sourceScope: [build.graph.source_story_ids[0] ?? build.graph.id] }).evidence[0];
    if (extra) provenance.evidence.push(extra);
  }
  return {
    id: build.nextId(build.idPrefix?.node ?? "node_proposal"),
    graph_id: build.graph.id,
    node_type: element.node_type,
    label: clip(element.label, 80),
    description: clip(element.description, 2000),
    epistemic_payload: {
      subject_ref: null,
      proposition: clip(element.description, 2000),
      polarity: options.polarity ?? "affirmed",
      context: clip(options.context ?? `From the story “${build.graph.title}”`, 1000),
    },
    temporal: null,
    ontology_concept_ids: build.ontologyIndex?.mapQueryToConcepts(`${element.label}. ${element.description}`) ?? [],
    attributes: {
      expansion_type: build.input.expansion_type,
      evidence_verified: element.evidence_verified,
      ...options.attributes,
    },
    provenance,
    metadata: makeMetadata(build.identity.workspace_id, {
      actor: { actor_type: "ai", actor_id: null, display_label: "Human Atlas" },
      updatedAt: build.nextTime(),
      tags: ["proposal", ...options.tags],
    }),
  };
}

function makeEdge(build: GroundedBuildInput, from: string, to: string, edgeType: EdgeType, label: string): AtlasEdge {
  return {
    id: build.nextId(build.idPrefix?.edge ?? "edge_proposal"),
    graph_id: build.graph.id,
    from_node_id: from,
    to_node_id: to,
    edge_type: edgeType,
    label: clip(label, 80),
    directed: true,
    weight: 0.6,
    temporal: null,
    provenance: makeProvenance({
      epistemicClass: "ai_inferred",
      reviewState: "proposed",
      band: "tentative",
      score: 0.55,
      jobId: build.jobId,
      sourceScope: [build.graph.id],
      rationale: "Relation proposed by the story analysis.",
    }),
    metadata: makeMetadata(build.identity.workspace_id, {
      actor: { actor_type: "ai", actor_id: null, display_label: "Human Atlas" },
      updatedAt: build.nextTime(),
      tags: ["proposal"],
    }),
  };
}

// ── Deterministic fallback ──────────────────────────────────────────────────────

const FIXTURE_PREFIX: Record<string, string> = {
  node_detail: "Detail:",
  story_append: "More context:",
  causal: "Possible factor behind",
  temporal: "Before",
  pattern: "Possible pattern:",
  contrast: "Another reading of",
  need_value: "Need behind",
  goal_blocker: "Small step for",
  cross_graph: "Link:",
};

function classifySentence(sentence: string): NodeType {
  const lower = sentence.toLowerCase();
  if (/\b(felt|feel|feeling|angry|sad|afraid|scared|anxious|ashamed|hurt|happy|upset|lonely|guilty)\b/u.test(lower)) return "emotion";
  if (/\b(i think|i thought|i believe|i believed|i told myself|i must|i should)\b/u.test(lower)) return "belief";
  if (/\b(i want|i wanted|i hope|i wish)\b/u.test(lower)) return "goal";
  if (/\b(i said|i stayed|i left|i went|i did|i kept|i tried|i avoided)\b/u.test(lower)) return "behavior";
  return "event";
}

/**
 * A deterministic, story-derived stand-in used when no model is configured or the model fails.
 * It is honest about being a fallback and never claims an interpretation it did not make.
 */
export function fixtureCompletion(request: CompletionInput): CompletionResult {
  const context = request.payload.context as AnalysisContext;
  const story = context.story;
  const selected = context.selected_node;
  const result = (output: Record<string, unknown>): CompletionResult => ({ output: { ...output, fixture: true }, provider: "deterministic", model: null });

  if (request.task === "initial_graph") {
    const parts = sentences(story).slice(0, 8);
    const nodes = parts.map((sentence, index) => ({
      key: `n${index + 1}`,
      node_type: classifySentence(sentence),
      label: clip(sentence, 60),
      description: sentence,
      inferred: false,
      evidence: [sentence],
    }));
    if (parts.length > 0) {
      nodes.push({
        key: "q",
        node_type: "question",
        label: "What matters most to you here?",
        description: "Demo mode: no AI provider is configured, so the story was split into its moments without interpretation.",
        inferred: true,
        evidence: [parts[0]!],
      });
    }
    const edges = parts.slice(1).map((_, index) => ({ from: `n${index + 1}`, to: `n${index + 2}`, edge_type: "precedes", label: "then" }));
    if (parts.length > 0) edges.push({ from: "q", to: "n1", edge_type: "associated_with", label: "asks about" });
    return result({ summary: "Demo analysis: the story was split into its key moments.", nodes, edges });
  }

  const anchor = selected?.evidence[0] ?? bestSupportingSentence(story, `${selected?.label ?? ""} ${selected?.meaning ?? ""}`) ?? sentences(story)[0] ?? "";
  if (request.task === "question") {
    const label = selected?.label ?? "this part of your story";
    return result({
      answer: `Demo mode: no AI provider is configured, so this is not a real analysis. About “${label}”, your story says: “${clip(anchor, 300)}”.`,
      label: clip(`About ${label}`, 70),
      node_type: "belief",
      evidence: anchor ? [anchor] : [],
      alternative: "",
      follow_up_question: "",
    });
  }

  const type = typeof request.payload.expansion_type === "string" ? request.payload.expansion_type : "node_detail";
  const spec = expansionDefaults(type as ExpansionRequest["expansion_type"]);
  const label = `${FIXTURE_PREFIX[type] ?? "Related:"} ${selected?.label ?? "this node"}`;
  return result({
    proposals: anchor
      ? [{
          node_type: spec.nodeTypes[0],
          label: clip(label, 60),
          description: `Demo mode: a placeholder ${type.replace(/_/gu, " ")} proposal anchored to “${clip(anchor, 200)}”.`,
          evidence: [anchor],
          edge_type: spec.edge,
          edge_label: spec.edge.replace(/_/gu, " "),
          direction: spec.direction,
        }]
      : [],
  });
}
