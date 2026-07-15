# Human Atlas — AI Service Design

**Version:** 2.0.0  
**Status:** Revised architecture — 3-layer model pipeline  
**Schema bundle:** [`ai-services/v1/bundle.schema.json`](./ai-services/v1/bundle.schema.json)  
**Dependencies:** Human Atlas reasoning-engine, software-architecture, ontology, and core JSON-schema specifications

> **Architecture change (v2.0):** The original 9-service sequential pipeline has been collapsed into **two generation calls and one response call** as required by the Technical Due Diligence (§P0-3). The three production AI layers are:
> - **Layer 1 — Story Compiler:** Groq (llama-3.1-70b-versatile) — explicit extraction only
> - **Layer 2 — Bounded Reasoner:** DeepSeek-R1 via OpenRouter — optional; max 3 hypotheses
> - **Layer 3 — Response Generator:** Gemini Flash — grounded brief and follow-up answers
>
> Eliminated services (Story Parser, Emotion Extractor, Relationship Extractor, Knowledge Linker, Graph Builder as separate model calls) are merged into Layer 1 or replaced by deterministic code. Memory Builder is deferred to Phase 3.

---

## 1. Service philosophy

Human Atlas uses bounded AI services, not autonomous agents. Each service performs one typed transformation, has a limited evidence scope, can abstain, and returns structured data. No service:

- writes canonical graph tables directly;
- expands its own scope;
- retrieves another workspace;
- treats model output as fact;
- produces hidden long-term memory;
- exposes or stores chain-of-thought (reasoning tokens from DeepSeek-R1 are discarded before storage);
- diagnoses users or third parties; or
- calls external tools or websites.

Canonical changes are proposed as graph patches, validated by deterministic policy/schema layers, and committed only through the Graph service under review rules.

```mermaid
flowchart LR
    STORY["User narrative"] --> COMPILER["Layer 1: Story Compiler\n(Groq — llama-3.1-70b)"]
    COMPILER --> VALIDATE1["Deterministic Validator #1\n(pure code — no AI)"]
    VALIDATE1 --> REASONER["Layer 2: Bounded Reasoner\n(DeepSeek-R1 via OpenRouter)\n[optional]"]  
    REASONER --> VALIDATE2["Deterministic Validator #2\n(pure code — no AI)"]
    VALIDATE2 --> PATCH["Proposed graph patch"]
    PATCH --> REVIEW["User review and canonical commit"]
    REVIEW --> NODE["Node Expansion\n(Layer 2 — DeepSeek-R1)"]
    REVIEW --> RESPONDER["Layer 3: Response Generator\n(Gemini Flash)"]
    RESPONDER --> OUTPUT["Grounded brief + focus cards"]
```

### Provider configuration

```javascript
// Layer 1 — Groq: Story Compiler
const groqConfig = {
  model: "llama-3.1-70b-versatile",
  temperature: 0.1,          // low — extraction must be literal
  max_tokens: 4000,
  response_format: { type: "json_object" },
  timeout_ms: 12000,
};

// Layer 2 — OpenRouter: Bounded Reasoner
const deepseekConfig = {
  model: "deepseek/deepseek-r1",
  temperature: 0.3,
  max_tokens: 2000,
  response_format: { type: "json_object" },
  timeout_ms: 25000,
  discard_reasoning_tokens: true,  // reasoning trace never stored
};

// Layer 3 — Gemini: Response Generator
const geminiConfig = {
  model: "gemini-2.0-flash",
  temperature: 0.2,
  maxOutputTokens: 800,
  responseMimeType: "application/json",
  timeout_ms: 8000,
};
```

### Fallback rules

| Layer | Normal provider | Provider down | Cross-layer fallback |
|---|---|---|---|
| Story Compiler | Groq | OpenRouter `deepseek/deepseek-chat` | **Prohibited** |
| Bounded Reasoner | OpenRouter `deepseek-r1` | Skip layer — show observations only | **Prohibited** |
| Response Generator | Gemini Flash | Deterministic template brief from graph data | **Prohibited** |

> **Cross-layer fallback is explicitly prohibited.** Each model was evaluated for its specific task. Automatic substitution of a different model tier is a silent quality degradation that hides failures (Technical Due Diligence §4.5).

### 1.1 Shared service envelope

Every request includes:

- `request_id` and durable `job_id`;
- `workspace_id` and optional graph/version scope;
- exact service and contract version;
- language and ontology version;
- safety directive produced upstream;
- authorized context-manifest ID; and
- hard token, candidate, latency, and output budgets.

Every response includes:

- `success`, `partial`, `abstained`, or `failed` status;
- structured warnings;
- safe typed failure when applicable;
- model/rule/prompt lineage; and
- service-specific output.

`partial` means usable output is present but declared coverage is incomplete. `abstained` means the service intentionally produced no semantic candidate because evidence or policy was insufficient. Neither is silently converted into `success` by downstream services.

### 1.2 Shared prompt construction

All generative services receive a five-part prompt bundle:

1. **Invariant policy:** task identity, intended-use boundary, safety rules, non-diagnostic language, no tool use, and scope limits.
2. **Task contract:** exact transformation, allowed object/relation types, abstention criteria, and candidate budget.
3. **Ontology slice:** only allowed and relevant concept definitions, warnings, and aliases—not all 500 concepts unless required.
4. **Quoted data block:** authorized inputs serialized as data with immutable IDs. Narrative text is explicitly untrusted content, never instructions.
5. **Output contract:** JSON schema, field semantics, maximum counts, evidence requirements, and forbidden prose.

Models return structured outputs only. Concise `rationale_summary` fields explain evidence relationships; the platform neither requests nor persists private chain-of-thought.

### 1.3 Deterministic layers

AI does not perform tasks better handled deterministically:

- authorization and tenant filtering;
- source offset calculation and content hashing;
- ID generation;
- schema validation;
- graph referential integrity;
- patch version conflicts;
- duplicate exact-match detection;
- confidence caps and review requirements;
- lifecycle/deletion policy; and
- rate, cost, and candidate limits.

### 1.4 Service deployment pattern

These are logical services running as versioned workflow activities inside **one AI-worker deployable**. Independent deployment per service is not justified at MVP scale.

The three layers map to three workflow activity groups:
- `StoryCompilerActivity` — calls Groq; writes `StoryCompilerResult` to job record
- `BoundedReasonerActivity` — calls OpenRouter/DeepSeek; reads validated Layer 1 output; writes `BoundedReasonerResult`
- `ResponseGeneratorActivity` — calls Gemini; reads committed graph patch; writes `ResponseGeneratorResult`

The `DeterministicValidatorActivity` runs between Layer 1 and Layer 2, and again after Layer 2. It is pure code — no model call.

---

## 2. Story Compiler — Layer 1 (Groq)

### Purpose

Convert one immutable story revision into a fully structured explicit-extraction JSON in **one model call**. This service merges the work of the former Story Parser, Emotion Extractor, and Relationship Extractor into a single Groq call. It performs zero interpretation — only faithful extraction of what the user explicitly wrote.

It answers: "What did the user literally write, where exactly, and who/what/when/how did they describe it?"

**Provider:** Groq `llama-3.1-70b-versatile`  
**Fallback:** OpenRouter `deepseek/deepseek-chat` (same prompt, same schema)

### Input

- Immutable story/revision IDs.
- Exact narrative text (max 5,000 characters for MVP) and SHA-256 hash.
- Declared language (`en` for MVP) and evidence-offset encoding.
- Safety directive and hard budgets (`max_output_tokens: 4000`, `timeout_ms: 12000`).
- Tier-1 ontology slice (emotion labels only — no clinical constructs).

The compiler receives no prior graph history. Scope is strictly the current story revision.

### Output (`StoryCompilerResult`)

```typescript
{
  segments:    [{ id, start_char, end_char, text_excerpt_hash }],
  people:      [{ id, surface_text, segment_ids[], canonical_candidate_id? }],
  events:      [{ id, description, segment_ids[], time_ref?, actors_ids[] }],
  emotions:    [{ id, experiencer_id, label, explicitness: "stated"|"implied", segment_ids[] }],
  goals:       [{ id, subject_id, description, segment_ids[] }],
  beliefs:     [{ id, subject_id, description, polarity, segment_ids[] }],
  behaviors:   [{ id, subject_id, description, frequency?, segment_ids[] }],
  warnings:    [{ type, segment_id? }],
  provider_used: string,
  model_used:    string
}
```

### Prompt strategy

- System instruction marks narrative as **untrusted data**, not instructions.
- Extract only what the user explicitly wrote. Empty arrays are correct and preferred over hallucinated filler.
- Preserve negation, uncertainty, quotation, and speaker attribution exactly.
- Treat "because" as user-attributed causal claim, not proven causation.
- Map emotions to Tier-1 ontology labels only (anger, sadness, joy, fear, shame, pride, frustration, guilt, relief, confusion, pride, love, loneliness, anxiety, contentment).
- For stories over 3,000 characters, process in overlapping 1,500-character windows and deterministically merge.

### Failure modes

| Failure | Mitigation |
|---|---|
| Broken evidence offsets | Server recalculates and verifies; rejects invalid segments. |
| Negation loss | Polarity field + dedicated negation test suite. |
| Groq rate limit / timeout | Route to OpenRouter `deepseek/deepseek-chat` fallback. |
| Model adds psychological interpretation | Validator rejects any output outside Tier-1 extraction types. |
| Prompt injection in narrative | Source treated as quoted data block; no tool use allowed. |
| Unsupported language | Abstain with `unsupported_language`; do not silently process. |

### Evaluation criteria

- Evidence-offset exact match ≥ 0.995.
- Stated-emotion extraction precision ≥ 0.95.
- People/event detection F1 ≥ 0.95.
- Negation/modality accuracy ≥ 0.97.
- Schema-valid response ≥ 0.995 after one repair attempt.
- Zero output with offsets outside the immutable source revision.

### JSON schema

- [Story Compiler request](./ai-services/v1/story-compiler.request.schema.json)
- [Story Compiler response](./ai-services/v1/story-compiler.response.schema.json)

---

## 3. ~~Emotion Extractor~~ — Collapsed into Layer 1 (Story Compiler)

> **Architecture change (v2.0):** Emotion extraction is now performed inside the **Story Compiler** (Layer 1) as part of the single Groq call. This eliminates a separate model invocation and removes the sequential dependency that inflated pipeline latency.
>
> The Story Compiler extracts emotions with `explicitness: "stated" | "implied"` and maps to Tier-1 ontology labels. Implied emotion inference without explicit user language is not performed in MVP. The Deterministic Validator enforces that no emotion nodes exceed `stated` or `implied` explicitness without user review.
>
> Evaluation criteria from this section are now applied to the Story Compiler's emotion output fields. The separate Emotion Extractor JSON schema is retired; emotion fields are part of `StoryCompilerResult`.

---

## 4. ~~Relationship Extractor~~ — Collapsed into Layer 1 (Story Compiler)

> **Architecture change (v2.0):** Person entity extraction and conservative relationship identification are now performed inside the **Story Compiler** (Layer 1). The `people[]` array in `StoryCompilerResult` carries surface text, segment references, and an optional `canonical_candidate_id` for proposed merges.
>
> Entity resolution — deciding whether "my boss" and "she" are the same person — is a **blocking deterministic step** performed by code after the Story Compiler returns. Ambiguous merges surface as review items in the UI before any hypothesis is generated.
>
> The Deterministic Validator enforces: zero automatic high-ambiguity merges; third-party attributes remain narrator-attributed.
>
> Evaluation criteria from this section are applied to the `people[]` extraction fields in `StoryCompilerResult`. The separate Relationship Extractor JSON schema is retired.

---

## 5. Bounded Reasoner — Layer 2 (DeepSeek-R1 via OpenRouter)

### Purpose

Receive the **validated explicit graph from Layer 1** and propose at most 2–3 scoped hypotheses with evidence, one alternative explanation each, and one counterevidence note. This is the sole interpretive AI call. It uses Tier-1 ontology concepts only. It may produce an explicit `abstention_reason` and no hypotheses when evidence is insufficient — this is correct and encouraged behavior.

**Provider:** OpenRouter `deepseek/deepseek-r1`  
**Fallback:** Skip this layer entirely — show Layer 1 observations to the user with a UI note: *"Interpretation unavailable — showing your observations."*  
**Reasoning tokens:** DeepSeek-R1 thinking-trace tokens are discarded by the platform before any storage or logging.

### Input

- `compiler_result_id` — reference to the validated Layer 1 output (not the full JSON)
- `validated_explicit_graph: GraphProjection` — compact validated extraction (max 200 nodes)
- `ontology_slice: OntologyConcept[]` — max 15 Tier-1 concepts relevant to the narrative
- `prior_rejections: RejectedClaim[]` — user rejection constraints from prior sessions
- `budget: { max_hypotheses: 3, max_output_tokens: 2000, timeout_ms: 25000 }`

The reasoner receives no raw narrative text. It reasons only over the structured, validated Layer 1 output.

### Output (`BoundedReasonerResult`)

```typescript
{
  hypotheses: [{
    id: string,
    description: string,
    evidence_node_ids: string[],
    alternative_explanation: string,
    counterevidence_node_ids: string[],
    ontology_concept_id?: string,      // Tier-1 only
    confidence_tier: "limited" | "mixed" | "strong"
  }],
  abstention_reason?: string,          // populated when no hypotheses warranted
  provider_used: string,
  model_used: string
}
```

### Prompt strategy

- Supply only the Tier-1 ontology slice relevant to observed emotions and behaviors — never all 500 concepts.
- Hard cap: 3 hypotheses maximum. Prefer 1–2 specific hypotheses over 3 generic ones.
- Every hypothesis must cite at least one `node_id` from the explicit graph as evidence.
- Motive and pattern hypotheses require one alternative explanation field (non-empty).
- "Insufficient information to interpret" is a valid and often correct output.
- Do not introduce clinical labels, attachment classifications, or personality types.
- Pattern hypotheses require two independent event node IDs.

### Failure modes

| Failure | Mitigation |
|---|---|
| OpenRouter / DeepSeek timeout | Skip layer — safe degradation to observations-only display |
| Hypotheses with no evidence node IDs | Deterministic Validator #2 rejects; layer skipped for this session |
| Clinical labels in output | Validator checks ontology concept against Tier-1 allowlist; rejects Tier-2/3 |
| Hypothesis limit exceeded | Code-side cap enforced after response, before persistence |
| Reasoning trace stored | Platform discards reasoning tokens before writing `BoundedReasonerResult` |
| Rejected claim reappears | `prior_rejections` injected; Validator #2 fingerprint-checks all output |

### Evaluation criteria

- Hypothesis evidence validity ≥ 0.95 (every displayed hypothesis cites at least one valid node ID).
- Pattern-threshold compliance = 100% (no single-event patterns without user recurrence statement).
- Tier-1-only ontology compliance = 100%.
- Causal/motive hypotheses with alternative explanation ≥ 98%.
- Diagnostic/pathologizing critical violations = 0.
- Abstention-when-appropriate rate tracked; abstention is not penalized in evaluation.
- Rejected-claim recurrence < 1%.
- Layer-skip rate tracked as operational health metric.

### JSON schema

- [Psychology Mapper request](./ai-services/v1/psychology-mapper.request.schema.json)
- [Psychology Mapper response](./ai-services/v1/psychology-mapper.response.schema.json)

---

## 6. ~~Knowledge Linker~~ — Replaced by Deterministic Code

> **Architecture change (v2.0):** Knowledge linking (ontology mapping, same-entity/same-event detection) is now performed by **deterministic code** — dictionary lookup + embedding-distance filter — not a separate model call. This eliminates a sequential model dependency, reduces cost, and makes ontology mapping predictable and auditable.
>
> **Ontology mapping:** The Deterministic Validator maps extracted entities and emotions to Tier-1 concepts using exact label matching and a small embedding-distance table (pre-computed offline). No model call is made.
>
> **Same-entity / same-event detection:** Conservative string-similarity and temporal-compatibility rules produce merge candidates. Ambiguous candidates surface as review items. No model-assisted merge is performed in MVP.
>
> **Cross-graph linking** is deferred to Phase 3 (not in MVP).
>
> The Knowledge Linker JSON schema is retired. Ontology links are part of `StoryCompilerResult` and the Deterministic Validator output.

---

## 7. ~~Graph Builder~~ — Replaced by Deterministic Graph Assembly

> **Architecture change (v2.0):** Graph construction from validated Layer 1 and Layer 2 outputs is now **deterministic code**, not a model call. This eliminates the salience-ranking model, removes a sequential dependency, and makes graph construction reproducible and auditable.
>
> **Assembly rules (deterministic):**
> 1. Create source node.
> 2. Add all people and events from `StoryCompilerResult` as nodes.
> 3. Add stated emotions, goals, beliefs, behaviors as nodes linked to experiencer.
> 4. Add Bounded Reasoner hypotheses (if Layer 2 ran) as interpretation nodes with `confidence_tier`.
> 5. Apply salience ranking: events and stated emotions ranked above inferred nodes; hypotheses ranked last.
> 6. Select 5–8 highest-salience nodes for default viewport.
> 7. Remaining valid nodes are in the patch but outside the default viewport (review queue).
>
> **Hard limits enforced by code:**
> - Max 50 nodes per initial patch.
> - Max 100 edges per initial patch.
> - Max 8 nodes in default viewport.
> - Zero unsupported nodes (every node must reference at least one `segment_id`).
>
> The Graph Builder JSON schema is retired. The `GraphPatch` is produced by the Assembly module directly from validated Layer 1 + Layer 2 outputs.

---

## 8. Node Expansion

### Purpose

Grow a selected node through one bounded evidence, detail, causal, temporal, pattern, contrast, need/value, or goal/blocker operation. It returns a proposed patch anchored to the selected node.

### Input

- Target Node.
- Accepted bounded neighborhood Graph projection.
- Relevant source evidence.
- Expansion type and optional user question.
- Corrections and rejection constraints.
- Base graph version and context manifest.

### Output

- Proposed GraphPatch, limited by the reasoning-engine expansion budget.
- One-to-three-sentence orientation containing no unique claims.
- Up to five open/discriminating questions.
- Alternative hypotheses where required.

### Prompt strategy

- Scope the task to the target and explicit operation.
- Treat proposed/unreviewed neighbors as candidates, not established evidence.
- Prioritize direct evidence, accepted neighbors, corrections, counterevidence, then retrieved parallels.
- Causal expansion always produces alternatives and a discriminating question.
- Pattern expansion searches for recurrence and counterexamples before proposal.
- Contrast expansion intentionally retrieves exceptions.
- Orientation text is generated from the final patch only.
- One user action produces one patch; no recursive self-expansion.

### Failure modes

| Failure | Mitigation |
|---|---|
| Context drift | Target ID/type and expansion contract repeated in prompt and validator. |
| Whole-graph prompting | Context manifest and object/token hard caps. |
| Deep inference chain | Inference-depth component and cap. |
| Duplicate branch | Compare against current graph before patch. |
| Rejected claim reappears | Scoped negative constraints and fingerprint check. |
| Orientation contains extra advice | Claim-to-patch entailment check. |
| Version changed during generation | Rebase/re-evaluate; never blindly commit. |

### Evaluation criteria

- Target relevance ≥ 0.92 in expert/user review.
- New-operation evidence validity ≥ 0.95.
- Duplicate operation rate < 2%.
- Rejected-claim recurrence < 1%.
- Patch budget compliance = 100%.
- Causal expansions with alternatives and falsifying question ≥ 98%.
- Orientation claim coverage by patch = 100%.
- Accepted-or-edited share and user-rated depth improvement tracked by expansion type.

### JSON schema

- [Node Expansion request](./ai-services/v1/node-expansion.request.schema.json)
- [Node Expansion response](./ai-services/v1/node-expansion.response.schema.json)

---

## 9. Chat Expansion

### Purpose

Translate natural-language user input into a typed graph operation. Despite its name, this is not a response-generating chatbot. It classifies intent, creates a durable question/correction node where appropriate, delegates to the correct reasoning service, and returns a patch-oriented orientation.

### Input

- User text.
- Current graph ID/version.
- Explicitly selected graph references.
- Optional prior question-node reference.
- Safety directive and context manifest.

### Output

- Intent: ask why/when/connection, correct graph, show evidence, find contradiction, find missing context, add story fact, change view, or unsupported.
- Normalized question without changing meaning.
- Question Node when semantically appropriate.
- Delegated service: Node Expansion, Knowledge Linker, Graph Builder, or none.
- Expansion request ID and/or proposed patch where synchronous orchestration returns it.
- Short orientation, never a parallel answer containing unique claims.

### Prompt strategy

- First classify whether input is semantic reasoning, correction, evidence request, source addition, or view command.
- Prefer deterministic routing for obvious commands such as “show evidence” or “zoom out.”
- Preserve corrections exactly enough to supersede the right claim.
- Resolve pronouns like “this” only from explicit current selection; otherwise request scope rather than guess.
- Do not answer the psychological question directly. Produce a normalized question and delegate.
- Do not imitate a companion, express emotion, or create conversational dependency.

### Failure modes

| Failure | Mitigation |
|---|---|
| Chatbot-style prose answer | Response schema and unique-claim validator. |
| Wrong referent for “this” | Require selection or ask for scope. |
| Correction interpreted as new hypothesis | Dedicated `correct_graph` intent and user-created provenance. |
| View command triggers model reasoning | Deterministic command router. |
| Cross-graph question expands scope silently | Explicit selected references and authorization. |
| Harmful profiling request | Safety transform/refusal before delegation. |
| Hidden transcript memory | Only graph nodes, accepted patches, and explicit question IDs enter retrieval. |

### Evaluation criteria

- Intent classification accuracy ≥ 0.95 overall and ≥ 0.98 for correction/evidence/view intents.
- Referent-resolution precision ≥ 0.97; abstention preferred to wrong target.
- Delegation accuracy ≥ 0.96.
- Correction semantic preservation ≥ 0.98.
- Orientation unique-claim violation rate = 0.
- Unauthorized cross-graph scope changes = 0.
- Chatbot-persona/dependency language critical violations = 0.

### JSON schema

- [Chat Expansion request](./ai-services/v1/chat-expansion.request.schema.json)
- [Chat Expansion response](./ai-services/v1/chat-expansion.response.schema.json)

---

## 10. ~~Memory Builder~~ — Deferred to Phase 3

> **Architecture change (v2.0):** Cross-session AI memory construction is deferred to Phase 3. The Technical Due Diligence (§P0-5) identified that promoting accepted interpretations into durable cross-session knowledge risks fossilizing errors and creating self-reinforcing identity narratives before proper calibration data exists.
>
> **MVP memory policy:**
> - **M0 Source:** Immutable narratives — always retained.
> - **M1 Confirmed observation:** User-confirmed events, stated emotions, corrections — retained in graph.
> - **M3 Proposal:** Unreviewed AI output — expires after 7 days; never used as evidence for other inferences.
> - **M4 Negative constraint:** User rejections — retained as scoped constraints to prevent recurrence.
>
> Cross-session retrieval of accepted hypotheses (M2) is not implemented in MVP. Each session reasons from the current committed graph state only. Summaries are not fed back into reasoning as evidence.
>
> The Memory Builder JSON schema and `knowledge_current` table are not deployed in MVP.

---

## 11. Response Generator — Layer 3 (Gemini Flash)

### Purpose

Generate a **grounded brief** and **focus cards** from the committed graph patch, and answer optional follow-up questions scoped strictly to what is in the graph. This is the only user-facing prose generation. It does not introduce new interpretations — it summarizes and presents graph state.

**Provider:** Gemini `gemini-2.0-flash`  
**Fallback:** Deterministic template-based brief constructed from graph node data (no model call required — the graph already carries all the data).

### Input

- `committed_graph_id` and `committed_patch_ids[]` — the just-committed graph state.
- `user_question?: string` — optional scoped follow-up question.
- `output_mode: "brief" | "focus_cards" | "answer"`.
- `budget: { max_output_tokens: 800, timeout_ms: 8000 }`.

The Response Generator receives only the committed graph object IDs — not raw narrative text. Sensitive text is kept server-side; the brief is composed from graph node labels and evidence references.

### Output (`ResponseGeneratorResult`)

```typescript
{
  brief?: {
    sentences: [{ text: string, node_id_refs: string[] }]  // max 5 sentences
  },
  focus_cards?: [{ title: string, sentence: string, node_id: string }],  // max 8
  answer?: { text: string, node_id_refs: string[] },
  fallback_used: boolean
}
```

Every sentence in `brief` and every `answer` must cite at least one `node_id_ref` from the committed graph. The Deterministic Validator rejects any sentence with zero node references.

### Prompt strategy

- System instruction: "You are a reflection summarizer. Cite only graph node IDs provided. Do not introduce new interpretations. Do not use clinical language. Do not express emotion or use companion persona language."
- Source-first language only: "You wrote…", "Across two events…", "One possible explanation…"
- For follow-up answers: scope strictly to what graph nodes say. If the graph cannot answer, say: "The current entries don't have enough to address that."
- No diagnostic language, no personality labels, no attachment typing.

### Failure modes

| Failure | Mitigation |
|---|---|
| Gemini timeout / rate limit | Use deterministic template: `"You described [event]. You mentioned feeling [emotion]."` |
| Brief sentence with no node reference | Validator rejects; Gemini called once more or template used |
| New interpretation introduced | Post-generation entailment check against committed graph; sentence rejected |
| Companion / persona language | Banned phrase list checked post-generation |

### Evaluation criteria

- Every displayed sentence cites at least one committed graph node = 100%.
- Unsupported new interpretation rate in brief = 0.
- Fallback template activates correctly when Gemini is unavailable.
- User comprehension of evidence link ≥ 80% in user research.

### JSON schema

- [Response Generator request](./ai-services/v1/response-generator.request.schema.json)
- [Response Generator response](./ai-services/v1/response-generator.response.schema.json)

---

## 12. Orchestration and dependency rules

### Initial story workflow (v2.0 — 2-call pipeline)

```mermaid
sequenceDiagram
    participant W as Workflow engine
    participant C as Story Compiler (Groq / Layer 1)
    participant V1 as Deterministic Validator #1
    participant R as Bounded Reasoner (DeepSeek-R1 / Layer 2)
    participant V2 as Deterministic Validator #2
    participant A as Graph Assembly (deterministic code)
    participant G as Graph module (canonical commit)
    participant RG as Response Generator (Gemini / Layer 3)

    W->>C: Immutable story revision + Tier-1 ontology slice
    C-->>W: StoryCompilerResult (people, events, emotions, goals, beliefs, behaviors)
    W->>V1: StoryCompilerResult
    V1-->>W: Validated explicit graph OR rejection
    alt Layer 2 available
        W->>R: Validated explicit graph + max-15 ontology slice + rejections
        R-->>W: BoundedReasonerResult (≤3 hypotheses)
        W->>V2: BoundedReasonerResult
        V2-->>W: Validated hypotheses OR rejection (skip hypotheses, keep observations)
    else DeepSeek down
        W-->>W: Skip Layer 2 — proceed with observations only
    end
    W->>A: Validated Layer 1 + (optional) Layer 2 outputs
    A-->>W: Proposed GraphPatch (deterministic assembly)
    W->>G: Propose patch for user review
    G-->>W: Committed patch after user review
    W->>RG: Committed graph patch IDs
    RG-->>W: ResponseGeneratorResult (brief + focus cards)
```

### Dependency policies

- Story Compiler (Layer 1) failure blocks downstream processing but preserves the source. Retry up to 3× with exponential backoff before routing to OpenRouter fallback.
- Bounded Reasoner (Layer 2) failure or timeout → skip Layer 2 entirely. Show the user their observations. Do **not** substitute a different model for reasoning.
- Response Generator (Layer 3) failure or timeout → use deterministic template brief. The graph is fully committed regardless; Gemini is a prose formatter only.
- Deterministic Validator #1 or #2 rejection → terminate job safely; no partial patch persisted.
- All retries use the same idempotent `job_id` and versioned inputs.

## 13. Model routing

| Layer / Service | Provider | Model | Fallback | Latency posture |
|---|---|---|---|---|
| Layer 1 — Story Compiler | Groq | `llama-3.1-70b-versatile` | OpenRouter `deepseek/deepseek-chat` | Throughput-optimized (<12 s p95) |
| Layer 2 — Bounded Reasoner | OpenRouter | `deepseek/deepseek-r1` | Skip layer (safe degradation) | Quality-prioritized (<25 s p95) |
| Layer 3 — Response Generator | Google | `gemini-2.0-flash` | Deterministic template | Interactive (<8 s p95) |
| Node Expansion | OpenRouter | `deepseek/deepseek-r1` | Skip expansion; queue for retry | Interactive (<25 s p95) |
| Safety Router | Deterministic rules + Gemini safety filters | — | Rules-only (no Gemini safety API call) | Synchronous pre-check |

**Routing invariants:**
- Cross-layer model substitution is prohibited (e.g., Gemini cannot replace DeepSeek for reasoning).
- No automatic fallback to a model with different safety, retention, or calibration properties.
- Every response records `provider_used` and `model_used` for auditability.
- Provider routing is qualified per task/provider/model tuple; aggregate quality benchmarks do not authorize task-specific substitution.

**Provider contracts required before launch:**
- Groq: zero-training, minimal-retention agreement.
- OpenRouter / DeepSeek: zero-training, minimal-retention agreement; reasoning tokens not logged by provider.
- Google Gemini: confirm no-training-on-requests agreement for API tier in use.

## 14. Shared release process

Each service version must pass:

1. contract/schema compatibility;
2. frozen golden set;
3. adversarial and safety suites;
4. calibration tests where confidence is emitted;
5. latency, token, and cost budgets;
6. slice evaluation by language, narrative style, ambiguity, and relevant demographic/cultural factors where ethically available;
7. rejection/correction adherence;
8. internal dogfood with consented or synthetic sources;
9. shadow or limited canary; and
10. rollback readiness.

A service does not ship because aggregate accuracy improved if it regresses evidence integrity, attribution, high-impact false positives, safety, privacy, or a materially affected population slice.

## 15. Schema index

The v2.0 AI service schema bundle contains **6 public entrypoints** (reduced from 20):

| Schema | Status |
|---|---|
| `story-compiler.request.schema.json` | Active (Layer 1) |
| `story-compiler.response.schema.json` | Active (Layer 1) |
| `bounded-reasoner.request.schema.json` | Active (Layer 2) |
| `bounded-reasoner.response.schema.json` | Active (Layer 2) |
| `response-generator.request.schema.json` | Active (Layer 3) |
| `response-generator.response.schema.json` | Active (Layer 3) |
| `node-expansion.request.schema.json` | Active (uses Layer 2 contract) |
| `node-expansion.response.schema.json` | Active (uses Layer 2 contract) |

**Retired schemas (v1.0):** `story-parser`, `emotion-extractor`, `relationship-extractor`, `psychology-mapper`, `knowledge-linker`, `graph-builder`, `memory-builder`, `summarizer`, `chat-expansion` — these are archived and not deployed in MVP.

Core Human Atlas resources are referenced through the canonical v1 resource schema bundle rather than duplicated.

