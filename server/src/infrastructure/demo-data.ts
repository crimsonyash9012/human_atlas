import { createHash } from "node:crypto";
import type {
  Actor,
  AtlasEdge,
  AtlasGraph,
  AtlasNode,
  Confidence,
  EdgeType,
  EpistemicClass,
  Metadata,
  NodeType,
  Provenance,
  ReviewState,
  Temporal,
} from "../domain/types.js";

export const DEMO_TIME = "2026-01-15T10:00:00.000Z";
export const DEMO_ACTOR: Actor = {
  actor_type: "user",
  actor_id: "user_demo",
  display_label: "You",
};

const AI_ACTOR: Actor = {
  actor_type: "ai",
  actor_id: null,
  display_label: "Human Atlas",
};

export function makeMetadata(
  workspaceId: string,
  options: {
    version?: number;
    createdAt?: string;
    updatedAt?: string;
    actor?: Actor;
    sensitivity?: Metadata["sensitivity"];
    lifecycle?: Metadata["lifecycle_state"];
    tags?: string[];
  } = {},
): Metadata {
  const actor = options.actor ?? DEMO_ACTOR;
  return {
    schema_version: "1.0.0",
    entity_version: options.version ?? 1,
    workspace_id: workspaceId,
    created_at: options.createdAt ?? DEMO_TIME,
    updated_at: options.updatedAt ?? options.createdAt ?? DEMO_TIME,
    created_by: actor,
    updated_by: actor,
    sensitivity: options.sensitivity ?? "sensitive",
    lifecycle_state: options.lifecycle ?? "active",
    tags: options.tags ?? [],
    extensions: { "x-demo.seed": true },
  };
}

export function makeConfidence(
  band: Confidence["band"],
  rawScore: number | null,
): Confidence {
  const score = rawScore ?? 1;
  return {
    band,
    raw_score: rawScore,
    calibration_version: rawScore === null ? null : "demo-calibration-v1",
    components: {
      directness: score,
      evidence_quality: Math.min(score + 0.05, 1),
      evidence_coverage: score,
      attribution_clarity: 1,
      entity_resolution: 1,
      temporal_clarity: 0.75,
      cross_context_support: band === "tentative" ? 0.35 : 0.7,
      alternative_pressure: band === "tentative" ? 0.55 : 0.2,
      contradiction_pressure: 0.15,
      inference_depth: band === "directly_stated" ? 0 : 0.35,
    },
    epistemic_cap: band === "tentative" ? "single-context inference" : null,
  };
}

export function makeProvenance(options: {
  epistemicClass: EpistemicClass;
  reviewState?: ReviewState;
  band?: Confidence["band"];
  score?: number | null;
  jobId?: string | null;
  sourceScope?: string[];
  evidenceExcerpt?: string;
  rationale?: string;
}): Provenance {
  const generatedByAi = options.epistemicClass.startsWith("ai_");
  const rawScore = options.score === undefined ? (generatedByAi ? 0.68 : null) : options.score;
  const storyId = options.sourceScope?.[0] ?? "story_reflection";
  return {
    epistemic_class: options.epistemicClass,
    review_state: options.reviewState ?? "accepted",
    evidence: options.evidenceExcerpt
      ? [
          {
            evidence_id: `evidence_${slug(options.evidenceExcerpt).slice(0, 48)}`,
            story_id: storyId,
            revision_id: `revision_${storyId}_1`,
            segment_id: `segment_${slug(options.evidenceExcerpt).slice(0, 48)}`,
            excerpt: options.evidenceExcerpt,
            start_offset: 0,
            end_offset: options.evidenceExcerpt.length,
            excerpt_hash: createHash("sha256").update(options.evidenceExcerpt).digest("hex"),
            role: "supports",
            directness: options.epistemicClass === "ai_inferred" ? "inferred" : options.epistemicClass === "ai_extracted" ? "paraphrased" : "direct",
            independence_group: null,
          },
        ]
      : [],
    confidence: makeConfidence(options.band ?? (generatedByAi ? "moderate" : "directly_stated"), rawScore),
    generator: {
      generator_type: generatedByAi ? "model" : "human",
      provider: generatedByAi ? "demo" : null,
      model: generatedByAi ? "deterministic-fixture" : null,
      version: generatedByAi ? "demo-pipeline-v1" : "user-entry-v1",
      job_id: options.jobId ?? null,
    },
    rationale_summary: options.rationale ?? null,
    supersedes_id: null,
    source_scope: options.sourceScope ?? ["story_reflection"],
  };
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function node(
  workspaceId: string,
  graphId: string,
  id: string,
  nodeType: NodeType,
  label: string,
  proposition: string,
  options: {
    description?: string;
    context?: string;
    temporal?: Temporal;
    epistemicClass?: EpistemicClass;
    reviewState?: ReviewState;
    band?: Confidence["band"];
    score?: number | null;
    evidence?: string;
    rationale?: string;
    tags?: string[];
  } = {},
): AtlasNode {
  return {
    id,
    graph_id: graphId,
    node_type: nodeType,
    label,
    description: options.description ?? proposition,
    epistemic_payload: {
      subject_ref: null,
      proposition,
      polarity: "affirmed",
      context: options.context ?? null,
    },
    temporal: options.temporal ?? null,
    ontology_concept_ids: [],
    attributes: {},
    provenance: makeProvenance({
      epistemicClass: options.epistemicClass ?? "ai_extracted",
      reviewState: options.reviewState,
      band: options.band,
      score: options.score,
      evidenceExcerpt: options.evidence,
      rationale: options.rationale,
      sourceScope: [graphId === "graph_transition" ? "story_transition" : "story_reflection"],
    }),
    metadata: makeMetadata(workspaceId, {
      tags: options.tags,
      actor: (options.epistemicClass ?? "ai_extracted").startsWith("ai_") ? AI_ACTOR : DEMO_ACTOR,
    }),
  };
}

function edge(
  workspaceId: string,
  graphId: string,
  id: string,
  from: string,
  to: string,
  type: EdgeType,
  label: string | null = null,
): AtlasEdge {
  return {
    id,
    graph_id: graphId,
    from_node_id: from,
    to_node_id: to,
    edge_type: type,
    label,
    directed: !["associated_with", "similar_to"].includes(type),
    weight: 0.72,
    temporal: null,
    provenance: makeProvenance({
      epistemicClass: "ai_inferred",
      band: type === "contributes_to" ? "tentative" : "moderate",
      score: type === "contributes_to" ? 0.57 : 0.7,
      evidenceExcerpt: "After critical feedback, I felt anxious and waited before replying.",
      rationale: "The connection is bounded to the described feedback context.",
      sourceScope: [graphId === "graph_transition" ? "story_transition" : "story_reflection"],
    }),
    metadata: makeMetadata(workspaceId, { actor: AI_ACTOR }),
  };
}

export function createDemoGraphs(workspaceId: string): AtlasGraph[] {
  const reflectionId = "graph_reflection";
  const reflectionNodes: AtlasNode[] = [
    node(
      workspaceId,
      reflectionId,
      "node_feedback_event",
      "event",
      "Critical project feedback",
      "A project review included direct criticism of unfinished work.",
      {
        temporal: {
          start: "2025-11-18T09:30:00.000Z",
          end: "2025-11-18T10:00:00.000Z",
          display_text: "during the November project review",
          precision: "day",
          timezone: "Asia/Kolkata",
          uncertainty_note: null,
        },
        epistemicClass: "user_stated",
        evidence: "My manager gave me direct feedback during the November project review.",
        tags: ["work"],
      },
    ),
    node(
      workspaceId,
      reflectionId,
      "node_anxiety",
      "emotion",
      "Anxiety after criticism",
      "Anxiety appeared immediately after receiving critical feedback.",
      {
        epistemicClass: "ai_extracted",
        evidence: "I felt anxious as soon as I heard the criticism.",
        band: "strong",
        score: 0.86,
        tags: ["work", "emotion"],
      },
    ),
    node(
      workspaceId,
      reflectionId,
      "node_delayed_reply",
      "behavior",
      "Delayed response",
      "The response to feedback was delayed until the following day.",
      {
        temporal: {
          start: "2025-11-19T08:00:00.000Z",
          end: null,
          display_text: "the next morning",
          precision: "relative",
          timezone: "Asia/Kolkata",
          uncertainty_note: "Exact reply time was not stated.",
        },
        epistemicClass: "user_stated",
        evidence: "I waited until the next morning to reply.",
        tags: ["work", "behavior"],
      },
    ),
    node(
      workspaceId,
      reflectionId,
      "node_perfection_belief",
      "belief",
      "Work should be polished before review",
      "There is a stated expectation that work should be polished before others see it.",
      {
        epistemicClass: "user_stated",
        evidence: "I believe my work should be polished before anyone reviews it.",
        tags: ["work", "belief"],
      },
    ),
    node(
      workspaceId,
      reflectionId,
      "node_need_safety",
      "need_value",
      "Psychological safety",
      "A need for room to learn without the feedback becoming a judgment of identity.",
      {
        epistemicClass: "ai_inferred",
        evidence: "I want feedback to feel like help, not a judgment of who I am.",
        band: "tentative",
        score: 0.58,
        rationale: "This is a proposed need/value interpretation and remains individually reviewable.",
        tags: ["work", "need"],
      },
    ),
    node(
      workspaceId,
      reflectionId,
      "node_criticism_pattern",
      "pattern",
      "Pause after authority criticism",
      "In work contexts, criticism from an authority figure may be followed by delayed responding.",
      {
        context: "work feedback from a person with authority",
        epistemicClass: "ai_inferred",
        evidence: "This has happened twice with managers, but not with peers.",
        band: "tentative",
        score: 0.54,
        rationale: "The pattern is limited to authority feedback and records a peer counterexample.",
        tags: ["work", "pattern"],
      },
    ),
    node(
      workspaceId,
      reflectionId,
      "node_peer_counterexample",
      "experience",
      "Prompt response to peer feedback",
      "Feedback from a peer was answered promptly, complicating a broader criticism pattern.",
      {
        temporal: {
          start: "2025-10-07T12:00:00.000Z",
          end: null,
          display_text: "in October",
          precision: "month",
          timezone: null,
          uncertainty_note: null,
        },
        epistemicClass: "user_stated",
        evidence: "When a peer challenged the same draft in October, I replied right away.",
        tags: ["work", "counterexample"],
      },
    ),
    node(
      workspaceId,
      reflectionId,
      "node_goal_curious_reply",
      "goal",
      "Respond with curiosity",
      "The desired response is to ask one clarifying question before withdrawing.",
      {
        epistemicClass: "user_created",
        evidence: "Next time, I want to ask one curious question before I step away.",
        tags: ["goal"],
      },
    ),
    node(
      workspaceId,
      reflectionId,
      "node_open_question",
      "question",
      "Does authority change the response?",
      "When criticism comes from someone without authority, is the response usually immediate?",
      {
        epistemicClass: "ai_inferred",
        reviewState: "accepted",
        evidence: "This has happened twice with managers, but not with peers.",
        band: "unknown",
        score: null,
        tags: ["question"],
      },
    ),
  ];

  const reflectionEdges: AtlasEdge[] = [
    edge(workspaceId, reflectionId, "edge_feedback_anxiety", "node_feedback_event", "node_anxiety", "expresses"),
    edge(workspaceId, reflectionId, "edge_anxiety_delay", "node_anxiety", "node_delayed_reply", "associated_with"),
    edge(workspaceId, reflectionId, "edge_belief_anxiety", "node_perfection_belief", "node_anxiety", "contributes_to"),
    edge(workspaceId, reflectionId, "edge_need_belief", "node_need_safety", "node_perfection_belief", "motivated_by"),
    edge(workspaceId, reflectionId, "edge_event_pattern", "node_feedback_event", "node_criticism_pattern", "supports"),
    edge(workspaceId, reflectionId, "edge_delay_pattern", "node_delayed_reply", "node_criticism_pattern", "supports"),
    edge(
      workspaceId,
      reflectionId,
      "edge_peer_counterexample",
      "node_peer_counterexample",
      "node_criticism_pattern",
      "contradicts_or_complicates",
    ),
    edge(workspaceId, reflectionId, "edge_pattern_goal", "node_criticism_pattern", "node_goal_curious_reply", "blocks"),
    edge(workspaceId, reflectionId, "edge_question_pattern", "node_open_question", "node_criticism_pattern", "derived_from"),
  ];

  const transitionId = "graph_transition";
  const transitionNodes: AtlasNode[] = [
    node(workspaceId, transitionId, "node_transition_event", "event", "Considering a role change", "A role change is being considered after a long project ended.", {
      epistemicClass: "user_stated",
      evidence: "After the project ended, I started considering a new role.",
      tags: ["career"],
    }),
    node(workspaceId, transitionId, "node_transition_value", "need_value", "Meaningful ownership", "Work with clear ownership and visible impact is valued.", {
      epistemicClass: "user_stated",
      evidence: "I want ownership and to see the impact of my work.",
      tags: ["career", "value"],
    }),
    node(workspaceId, transitionId, "node_transition_fear", "emotion", "Uncertainty about leaving", "The possible transition brings uncertainty about leaving a familiar team.", {
      epistemicClass: "ai_extracted",
      evidence: "Leaving the team I know feels uncertain.",
      band: "strong",
      score: 0.83,
      tags: ["career", "emotion"],
    }),
    node(workspaceId, transitionId, "node_transition_goal", "goal", "Explore two role options", "Compare two concrete role options before making a decision.", {
      epistemicClass: "user_created",
      evidence: "I will compare two concrete roles before deciding.",
      tags: ["career", "goal"],
    }),
  ];
  const transitionEdges: AtlasEdge[] = [
    edge(workspaceId, transitionId, "edge_transition_value", "node_transition_value", "node_transition_goal", "motivated_by"),
    edge(workspaceId, transitionId, "edge_transition_fear", "node_transition_fear", "node_transition_goal", "blocks"),
    edge(workspaceId, transitionId, "edge_transition_event_goal", "node_transition_event", "node_transition_goal", "contributes_to"),
  ];

  return [
    {
      id: reflectionId,
      title: "Responding to feedback",
      summary: "A bounded view of feedback, anxiety, response timing, and the goal of staying curious.",
      version: 3,
      status: "active",
      root_node_ids: ["node_feedback_event", "node_criticism_pattern", "node_goal_curious_reply"],
      nodes: reflectionNodes,
      edges: reflectionEdges,
      source_story_ids: ["story_reflection"],
      ontology_version: "1.0.0",
      metadata: makeMetadata(workspaceId, { version: 3, tags: ["work", "reflection"] }),
    },
    {
      id: transitionId,
      title: "Career transition",
      summary: "Values, uncertainty, and concrete next steps around a possible role change.",
      version: 1,
      status: "active",
      root_node_ids: ["node_transition_event", "node_transition_goal"],
      nodes: transitionNodes,
      edges: transitionEdges,
      source_story_ids: ["story_transition"],
      ontology_version: "1.0.0",
      metadata: makeMetadata(workspaceId, { tags: ["career"] }),
    },
  ];
}
