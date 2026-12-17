"use client";

import {
  ArrowUp,
  Footprints,
  GitBranch,
  HeartHandshake,
  Layers,
  Repeat,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useRef } from "react";
import { SUGGESTED_COMMANDS } from "../lib/api-client";
import { useAtlasStore } from "../lib/atlas-store";
import type { AtlasNodeData, JobStage } from "../lib/types";

const stageLabels: Partial<Record<JobStage, string>> = {
  queued: "Queued safely",
  policy_check: "Checking scope and policy",
  compiling: "Structuring observations",
  reasoning: "Reading your story and this node",
  assembling: "Assembling a proposed patch",
  validating: "Validating evidence and references",
};

const suggestionIcons = [Sparkles, HeartHandshake, Repeat, GitBranch, Layers, Footprints];
const suggestions = SUGGESTED_COMMANDS.map((item, index) => ({ ...item, icon: suggestionIcons[index] ?? Sparkles }));

export function AtlasCommandBar({ nodes }: { nodes?: AtlasNodeData[] }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const storeNodes = useAtlasStore((state) => state.nodes);
  const graphNodes = nodes ?? storeNodes;
  const selectedNodeId = useAtlasStore((state) => state.selectedNodeId);
  const command = useAtlasStore((state) => state.command);
  const setCommand = useAtlasStore((state) => state.setCommand);
  const runCommand = useAtlasStore((state) => state.runCommand);
  const jobStage = useAtlasStore((state) => state.jobStage);
  const cancelJob = useAtlasStore((state) => state.cancelJob);
  const selected = graphNodes.find((node) => node.id === selectedNodeId);

  return <div className="command-dock">
    {!jobStage && <div className="command-suggestions">{suggestions.map(({ label, icon: Icon, command: suggestion }) => <button key={label} onClick={() => { setCommand(suggestion); inputRef.current?.focus(); }}><Icon size={12} />{label}</button>)}</div>}
    <div className={`command-bar ${jobStage ? "is-processing" : ""}`}>
      <div className="command-scope"><button type="button" disabled title="The AI always reads your whole story plus this node and its connections"><span><Sparkles size={13} />Asking about</span><strong>{selected ? selected.label : "No node selected"}</strong></button></div>
      {jobStage ? <div className="command-progress"><div className="command-progress__icon"><i /><Sparkles size={15} /></div><div><strong>{stageLabels[jobStage] ?? "Preparing review"}</strong><span>The AI reads your whole story, this node and its connections.</span></div><button onClick={cancelJob}><X size={14} /> Cancel</button></div> : <><div className="command-input"><Search size={15} /><input ref={inputRef} value={command} onChange={(event) => setCommand(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); runCommand(); } }} placeholder={selected ? `Ask anything about “${selected.label.slice(0, 38)}${selected.label.length > 38 ? "…" : ""}”` : "Select a node, then ask anything about it"} aria-label="Graph command" /></div><button className="command-submit" disabled={!command.trim()} onClick={runCommand} aria-label="Submit command"><ArrowUp size={16} /></button></>}
    </div>
  </div>;
}
