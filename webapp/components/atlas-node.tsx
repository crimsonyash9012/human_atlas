"use client";

import {
  BookOpen,
  BriefcaseBusiness,
  CircleHelp,
  Compass,
  Flag,
  Heart,
  Lightbulb,
  MessageCircleMore,
  PersonStanding,
  Puzzle,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { AtlasNodeData } from "../lib/types";

export type AtlasFlowNode = Node<AtlasNodeData, "atlas">;

const iconByType = {
  source: BookOpen,
  person: Users,
  event: BriefcaseBusiness,
  experience: Compass,
  emotion: Heart,
  belief: Lightbulb,
  need_value: Puzzle,
  goal: Target,
  behavior: PersonStanding,
  question: CircleHelp,
  pattern: Sparkles,
  strategy: Flag,
  concept: MessageCircleMore,
};

const typeLabels: Record<AtlasNodeData["type"], string> = {
  source: "Source",
  person: "Person",
  event: "Event",
  experience: "Experience",
  emotion: "Emotion",
  belief: "Belief",
  need_value: "Need / value",
  goal: "Goal",
  behavior: "Behavior",
  question: "Question",
  pattern: "Pattern",
  strategy: "Strategy",
  concept: "Concept",
};

const stateLabels: Record<AtlasNodeData["epistemic"], string> = {
  stated: "You wrote",
  extracted: "AI extracted",
  hypothesis: "A possibility",
  confirmed: "You confirmed",
  edited: "You edited",
  contested: "Evidence is mixed",
  archived: "Archived",
};

export function AtlasNode({ data, selected }: NodeProps<AtlasFlowNode>) {
  const Icon = iconByType[data.type];
  const evidenceCount = data.evidence.length;
  return (
    <div
      className={`atlas-node atlas-node--${data.type} atlas-node--${data.epistemic} ${selected ? "is-selected" : ""} ${data.proposed ? "is-proposed" : ""}`}
      aria-label={`${typeLabels[data.type]}: ${data.label}. ${stateLabels[data.epistemic]}. ${data.confidence ? `${data.confidence} support.` : ""} ${evidenceCount} evidence items, ${data.connectionCount} connections.`}
      tabIndex={0}
    >
      <Handle className="atlas-handle atlas-handle--in" type="target" position={Position.Left} aria-label="Incoming relationship" />
      <div className="atlas-node__meta">
        <span><Icon size={13} aria-hidden="true" />{typeLabels[data.type]}</span>
        <i>{stateLabels[data.epistemic]}</i>
      </div>
      <strong>{data.label}</strong>
      {(data.time || data.context) && <p>{[data.time, data.context].filter(Boolean).join(" · ")}</p>}
      <div className="atlas-node__counts"><span>{evidenceCount} evidence</span><span>{data.connectionCount} connections</span></div>
      <Handle className="atlas-handle atlas-handle--out" type="source" position={Position.Right} aria-label="Outgoing relationship" />
    </div>
  );
}

export { stateLabels, typeLabels };
