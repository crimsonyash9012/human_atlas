export type AtlasView = "overview" | "focus";

export type NodeType =
  | "source"
  | "person"
  | "event"
  | "experience"
  | "emotion"
  | "belief"
  | "need_value"
  | "goal"
  | "behavior"
  | "question"
  | "pattern"
  | "strategy"
  | "concept";

export type EpistemicState =
  | "stated"
  | "extracted"
  | "hypothesis"
  | "confirmed"
  | "edited"
  | "contested"
  | "archived";

export type ConfidenceTier = "strong" | "mixed" | "limited";

export type EvidenceRole =
  | "support"
  | "contradiction"
  | "qualification"
  | "context"
  | "attribution";

export interface AtlasEvidence {
  id: string;
  sourceTitle: string;
  revision: string;
  date: string;
  excerpt: string;
  start: number;
  end: number;
  role: EvidenceRole;
  directness: "direct" | "indirect";
  independenceGroup: string;
}

export interface AtlasNodeData extends Record<string, unknown> {
  id: string;
  type: NodeType;
  label: string;
  description: string;
  context?: string;
  time?: string;
  epistemic: EpistemicState;
  confidence?: ConfidenceTier;
  evidence: AtlasEvidence[];
  connectionCount: number;
  rationale?: string;
  alternatives?: string[];
  contradictions?: string[];
  generator?: {
    type: "user" | "rule" | "model";
    provider: string;
    modelAlias?: string;
    promptVersion?: string;
  };
  proposed?: boolean;
}

export interface AtlasEdgeData extends Record<string, unknown> {
  label: string;
  status: "accepted" | "proposed" | "contested";
}

export interface AtlasGraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  status: AtlasEdgeData["status"];
}

export interface AtlasSummary {
  id: string;
  title: string;
  subtitle: string;
  updatedAt: string;
  status: "active" | "processing" | "failed" | "archived";
  nodeCount: number;
  sourceCount: number;
  openQuestions: number;
  progress?: number;
  stage?: string;
}

export interface AtlasWorkspaceData {
  id: string;
  title: string;
  summary: string;
  version: number;
  status: AtlasSummary["status"];
  rootNodeIds: string[];
  nodes: AtlasNodeData[];
  edges: AtlasGraphEdge[];
  counts: {
    nodes: number;
    edges: number;
    proposed: number;
    accepted: number;
    archived: number;
    sources: number;
    openQuestions: number;
  };
  updatedAt: string;
}

export interface PatchOperation {
  id: string;
  category:
    | "Observation"
    | "Interpretation"
    | "Alternative"
    | "Contradiction"
    | "Question";
  title: string;
  detail: string;
  /** Node proposals only: the canonical node type, the question asked and the answer extras. */
  nodeType?: string;
  question?: string;
  alternative?: string;
  followUp?: string;
  quotes?: string[];
  confidence?: ConfidenceTier;
  evidenceIds: string[];
  dependsOn?: string[];
  risk: "low" | "individual-review";
  decision: "pending" | "accepted" | "rejected" | "deferred";
}

export interface AtlasVersion {
  id: string;
  version: number;
  title: string;
  description: string;
  timestamp: string;
  actor: string;
  kind: "source" | "review" | "edit" | "restore";
  changes: { added: number; changed: number; removed: number };
}

export type JobStage =
  | "queued"
  | "policy_check"
  | "compiling"
  | "reasoning"
  | "assembling"
  | "validating"
  | "ready_for_review"
  | "generating_brief"
  | "completed"
  | "failed"
  | "cancelled";
