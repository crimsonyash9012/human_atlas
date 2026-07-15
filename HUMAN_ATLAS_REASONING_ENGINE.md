# Human Atlas — Psychological Graph Reasoning Engine

**Status:** Production design specification  
**Version:** 2.0  
**Date:** 11 July 2026  
**Depends on:** [Product Requirements Document](./HUMAN_ATLAS_PRD.md) and [Software Architecture](./HUMAN_ATLAS_SOFTWARE_ARCHITECTURE.md)  
**Audience:** AI research, AI platform, graph engineering, product, design, trust and safety, evaluation, and clinical safety advisors

> **Architecture change (v2.0):** The 15-stage sequential pipeline has been collapsed into **3 phases** mirroring the 3 AI layers defined in `HUMAN_ATLAS_AI_SERVICES.md`. Stages 3–4 map to Phase 1 (Story Compiler — Groq). Stages 5–12 map to Phase 2 (Bounded Reasoner — DeepSeek-R1) and deterministic assembly. Stages 13–15 are retained as the deterministic validation and user-review loop. The 10-component confidence scoring system is replaced by a 3-tier classification.

---

## Executive summaryThe Human Atlas reasoning engine converts personal narratives and user questions into an evolving, evidence-linked psychological graph. It is not a conversational agent. It does not maintain a hidden persona, improvise a stream of advice, or treat its latest response as truth. Its only durable reasoning output is a **bounded proposed graph patch** that the user can inspect, edit, accept, reject, or defer.

The engine operates under five invariants:

1. **Evidence precedes interpretation.** Every extracted or inferred object points to exact source spans or explicitly declares that evidence is missing.
2. **Observation, interpretation, and speculation are different states.** They are never blended into one fluent paragraph.
3. **The user governs subjective meaning.** AI proposals remain hypotheses until reviewed; user corrections constrain future reasoning.
4. **Contradiction is preserved.** Conflicting statements, changing beliefs, and context-dependent behavior become graph structure rather than being averaged away.
5. **Expansion is bounded.** Every operation reasons over a scoped evidence packet and proposes a limited number of new objects. "Expandable indefinitely" means successive user-directed operations, not unlimited recursion or whole-history prompting.

The engine is best understood as **three sequential phases**, each handled by a distinct AI layer or deterministic module:

```mermaid
flowchart LR
    subgraph P1["Phase 1 — Story Compiler (Groq)"]
        S["Immutable narrative"] --> SEG["Evidence segments"]
        SEG --> OBS["Explicit observations\npeople / events / emotions\ngoals / beliefs / behaviors"]
    end
    subgraph VALID1["Deterministic Validator #1"]
        OBS --> V1["Schema + evidence\noffset + extraction-type check"]
    end
    subgraph P2["Phase 2 — Bounded Reasoner (DeepSeek-R1) + Assembly"]
        V1 --> HYP["Candidate hypotheses\n(≤3, Tier-1 ontology only)"]
        HYP --> ALT["Alternative + counterevidence"]
        ALT --> ASSEMBLE["Deterministic graph assembly\n(code — no model call)"]
    end
    subgraph P3["Phase 3 — Validation + User Review"]
        ASSEMBLE --> VAL["Deterministic Validator #2"]
        VAL --> PATCH["Proposed graph patch"]
        PATCH --> REVIEW["User review"]
        REVIEW --> GRAPH["Committed graph version"]
    end
    GRAPH -.->|"Bounded retrieval\nfor next expansion"| HYP
```

The system exposes concise evidence summaries and derivation references, not hidden model chain-of-thought. DeepSeek-R1 reasoning-trace tokens are discarded before any storage. The product stores only structured inputs, outputs, confidence tiers, policy decisions, and short verifiable rationales.nales.

---

## 1. Purpose and non-goals

### 1.1 Purpose

The reasoning engine helps a user turn a complicated account of their life into a map that answers:

- What happened?
- Who and what were involved?
- What did I feel, believe, need, value, want, and do?
- Which ideas appear connected?
- What evidence supports that connection?
- What other explanations fit?
- What contradicts or complicates the current interpretation?
- What has changed across time or context?
- What question would reduce uncertainty next?

### 1.2 Non-goals

The engine does not:

- diagnose mental disorders or infer clinical conditions;
- determine whether an external event objectively occurred;
- infer the private motives or diagnoses of absent people;
- perform lie detection, abuse adjudication, personality scoring, or attachment classification by default;
- optimize for agreement, reassurance, engagement, or emotional dependency;
- autonomously contact people or take external actions;
- create an authoritative “true self” model;
- generate unlimited nodes to appear intelligent; or
- replace therapy, crisis care, medical care, legal advice, or human judgment.

### 1.3 What “psychological reasoning” means here

Psychological reasoning is limited to transparent sensemaking over the user's narrative. It includes identifying subjective states, organizing temporal and relational context, proposing cautious explanations, preserving alternatives, and finding repeated structures. It does not mean clinical assessment.

The engine reasons about **the narrative and the user's interpretation of experience**, not objective reality. “My manager ignored me because she dislikes me” contains:

- a user-reported observation: the manager did not respond;
- a user-held explanation: the manager dislikes the user; and
- an unverified causal attribution: dislike caused the non-response.

Those must become separate graph objects or metadata, not one accepted fact.

---

## 2. Core reasoning model

### 2.1 Four layers of knowledge

Every graph object belongs to one primary epistemic layer:

| Layer | Meaning | Example | Default review behavior |
|---|---|---|---|
| Source | The user's immutable words | “I stopped replying after the argument” | Preserved, not interpreted |
| Explicit observation | Direct extraction or faithful normalization | User stopped replying after an argument | Batch-review eligible if low risk |
| Interpretation | Meaning attributed by user or proposed by AI | Withdrawal may protect against conflict | Individual review when identity- or motive-related |
| Meta-pattern | Relationship across multiple observations | Withdrawal often follows perceived criticism | Requires multiple evidence items and individual review |

Questions and alternatives sit beside these layers: they express uncertainty rather than knowledge.

### 2.2 Claim-centric graph semantics

Nodes such as emotions, beliefs, goals, behaviors, and patterns are not bare labels. Each represents a bounded claim:

- **Subject:** who or what the claim concerns.
- **Predicate/type:** emotion, belief, goal, behavior, pattern, and so on.
- **Value:** the actual content.
- **Time/context:** when and under what circumstances.
- **Attribution:** user-stated, AI-extracted, AI-inferred, or user-created.
- **Evidence:** supporting and contradicting source spans or graph objects.
- **Confidence:** calibrated support for the claim given the available narrative.
- **Review state:** proposed, accepted, edited, rejected, or archived.

The label is a visual shorthand. Reasoning uses the structured claim.

### 2.3 Separation of truth dimensions

The engine does not use one generic truth flag. It tracks:

- **Narrative fidelity:** Did the system represent what the user wrote accurately?
- **Attribution certainty:** Is it clear who said, felt, believed, or did this?
- **Temporal certainty:** Is the timing/order clear?
- **Entity certainty:** Is the referenced person/event resolved correctly?
- **Interpretive support:** How well does the available narrative support the proposed meaning?
- **External-world verification:** Usually unknown; Human Atlas does not independently verify life events.

A statement can have high narrative fidelity and unknown external-world truth.

### 2.4 Reasoning operation contract

Every reasoning operation receives:

- operation type;
- initiating user action or question;
- authorized scope;
- graph base version;
- selected nodes and accepted bounded neighborhood;
- source evidence packet;
- relevant user corrections and rejection constraints;
- ontology, policy, schema, and model versions;
- object, token, latency, and cost budgets; and
- safety directive.

It returns:

- a proposed graph patch;
- evidence references for every proposed claim/edge;
- confidence components and calibrated band;
- alternative hypotheses where required;
- contradictions or missing-information flags;
- a concise evidence summary;
- review requirements; and
- context manifest identifiers.

It does not return a durable free-form answer. A short orientation sentence may describe the patch in the UI, but the graph patch is authoritative.

---

## 3. Node ontology

### 3.1 User-visible node types

| Type | Definition | Required semantic fields | Example |
|---|---|---|---|
| `source` | Immutable user-authored narrative or reflection | revision, time, source kind | “Reflection — 11 Jul 2026” |
| `person` | A person referenced by the narrative | user-relative identity, aliases, resolution state | “My manager” |
| `event` | Time-bounded occurrence presented as happening | actors, time, location/context, attribution | “Argument after project review” |
| `experience` | Subjective situation or episode, possibly extended | subject, context, time interval | “Feeling excluded at work” |
| `emotion` | Affective state, explicit or inferred | experiencer, label, intensity if stated, time/context | “Anxiety before meetings” |
| `belief` | Proposition the user holds, considers, or reports having held | holder, proposition, time/context, polarity | “Conflict makes people leave” |
| `need_value` | Need, value, priority, or personally meaningful principle | holder, content, context | “Need for autonomy” |
| `goal` | Desired future state or outcome | owner, target state, time horizon, status | “Set a clear boundary” |
| `behavior` | Specific or repeated action/tendency | actor, action, trigger/context, frequency if stated | “Stops replying after conflict” |
| `pattern` | Higher-order recurring relationship among multiple objects | scope, trigger, response, contexts, counterexamples | “Withdrawal after criticism” |
| `question` | Open inquiry whose answer may grow the graph | asker, scope, status, answer criteria | “When did this pattern begin?” |
| `concept` | Topic that cannot yet be represented more precisely | content, reason for fallback | “Career identity” |
| `strategy` | User-authored or cautiously proposed experiment/action | goal, owner, constraints, status | Future feature; not default MVP generation |

### 3.2 Internal reasoning objects

The engine may use non-rendered objects that support reasoning without cluttering the graph:

- **Evidence span:** immutable source offsets and excerpt hash.
- **Claim record:** structured semantics behind a visible node.
- **Entity candidate:** possible identity match before resolution.
- **Temporal anchor:** normalized time interval and uncertainty.
- **Hypothesis set:** two or more competing/compatible explanations.
- **Contradiction record:** typed conflict between claims/evidence.
- **Context manifest:** exact authorized inputs used for an operation.
- **Rejection constraint:** a user-rejected interpretation and scope.
- **Salience record:** ranking features used to decide what is displayed.

Internal objects are auditable but are not automatically exposed as canvas nodes.

### 3.3 Node creation rules

A node is created only if it meets at least one criterion:

- directly represents a meaningful explicit statement;
- answers or advances the active question;
- links two otherwise disconnected important parts of the graph;
- represents a supported contradiction or alternative;
- is necessary to preserve time, attribution, or context; or
- is user-created.

Do not create nodes for every noun, adjective, sentence, or generic psychological concept. Prefer a concise claim over several near-duplicate labels.

### 3.4 Pattern node threshold

A pattern node requires:

- at least two distinct supporting observations from separate events, time points, or contexts; or
- one observation plus an explicit user statement that it recurs.

Otherwise, create a tentative `question` or localized interpretation rather than a pattern. A pattern must store counterexamples and scope. “Sometimes withdraws after criticism at work” is preferable to “Avoidant person.”

### 3.5 Person-node restrictions

- Use relationship-relative labels unless the user supplies and needs a name.
- Do not infer diagnoses, personality types, motives, or protected traits.
- Attributes about third parties remain narrator-attributed.
- Similar references are proposed as possible matches; uncertain people are never auto-merged.
- Cross-graph person resolution requires explicit user confirmation.

---

## 4. Edge ontology

### 4.1 Core edges

| Edge | Direction | Meaning | Evidence requirement |
|---|---|---|---|
| `mentions` | source → object | Source explicitly references object | Direct source span |
| `involves` | event/experience → person/concept | Object participates in situation | Direct or high-fidelity extraction |
| `precedes` | earlier → later | Temporal order | Explicit/normalized time evidence or marked uncertainty |
| `part_of` | child → parent | Hierarchical/context membership | Semantic containment evidence |
| `expresses` | event/behavior/source → emotion/belief/value | Action or text expresses subjective state | Explicit statement or cautious inference |
| `associated_with` | object ↔ object | Co-occurrence or meaningful relation without causal claim | At least one relevant evidence link |
| `contributes_to` | possible factor → outcome | A may be one factor influencing B | Interpretation; never implied sole cause |
| `motivated_by` | behavior/goal → need/belief | Possible motivating state | Interpretation with alternative requirement when uncertain |
| `blocks` | obstacle → goal | Makes goal harder | Explicit or inferred, evidence-linked |
| `supports` | evidence/object → claim | Increases support for claim | Evidence link and relevance explanation |
| `contradicts_or_complicates` | evidence/object → claim | Challenges, limits, or contextualizes claim | Exact conflict type |
| `similar_to` | object ↔ object | Resemblance without identity | Shared features; cannot imply same cause |
| `answers` | object/subgraph → question | Contributes an answer | Answer coverage metadata |
| `derived_from` | inference → evidence/object | Provenance of interpretation | Mandatory for AI inference |

### 4.2 Edge strength semantics

Edge thickness or ranking may reflect evidence support but must not imply deterministic causation. Each edge records:

- epistemic class;
- confidence band and components;
- review state;
- source spans and derived-from objects;
- time/context scope;
- directionality;
- alternative relationship candidates;
- contradiction count; and
- generator/user history.

### 4.3 Causal restrictions

The engine does not create `causes` edges. `contributes_to` is the strongest default causal language and requires:

- temporal plausibility;
- an explicit user attribution or repeated supporting structure;
- no known direct contradiction that makes the claim misleading;
- at least one plausible alternative when the evidence is observational; and
- individual user review.

If these conditions are not met, use `associated_with` or create a question.

### 4.4 Edge creation limits

An initial graph should favor a sparse backbone. A proposed node normally receives one to three high-value edges. Do not connect everything semantically related. Every line imposes visual and interpretive cost.

---

## 5. Reasoning stages (3-phase pipeline)

> **Architecture change (v2.0):** The 15-stage pipeline has been collapsed to 3 phases. The mapping is as follows:
> - **Stage 0–2 (Operation intake, Authorization, Safety gate)** — Retained; run as deterministic pre-flight checks before any model call.
> - **Stage 3–4 (Source normalization, Explicit claim extraction)** — Now executed inside **Phase 1: Story Compiler** (Groq).
> - **Stage 5–7 (Entity resolution, Evidence binding, Local relationship construction)** — Executed deterministically after Phase 1 output is validated.
> - **Stage 8–9 (Hypothesis generation, Alternatives/falsifiers)** — Now executed inside **Phase 2: Bounded Reasoner** (DeepSeek-R1).
> - **Stage 10–12 (Contradiction analysis, Confidence calibration, Salience/graph-shape)** — Executed deterministically by the Graph Assembly module.
> - **Stage 13–15 (Safety validation, Persistence, User review)** — Retained; now called Deterministic Validator + User Review Loop.

```mermaid
flowchart TB
    A["Pre-flight: Operation intake"] --> B["Pre-flight: Authorization and scope"]
    B --> C["Pre-flight: Safety and intended-use gate"]
    C --> D["Phase 1: Story Compiler\n(Groq — one model call)\nNormalization + segmentation\n+ explicit claim extraction"]
    D --> V1["Deterministic Validator #1\nOffset checks, extraction-type allowlist,\nentity resolution, evidence binding"]
    V1 --> E["Phase 2: Bounded Reasoner\n(DeepSeek-R1 — one model call\nor SKIP if unavailable)\nHypothesis generation + alternatives"]
    E --> V2["Deterministic Validator #2\nEvidence-node ID check, ontology tier,\ncontradiction analysis, salience assembly"]
    V2 --> F["Phase 3: Validation + Review\nSafety + schema validation\n→ Proposed patch persistence\n→ User review and learning"]
```

### Phase 1 — Story Compiler (Groq)

Executes what was formerly Stages 3 and 4. The Groq model receives:
- the immutable story revision text;
- Tier-1 emotion labels only; and
- hard budgets (`max_output_tokens: 4000`, `timeout_ms: 12000`).

It produces `StoryCompilerResult` containing explicit segments, people, events, emotions (stated/implied), goals, beliefs, and behaviors — all with `segment_ids[]` as evidence anchors. **No interpretation is performed in Phase 1.**

Full details: see `HUMAN_ATLAS_AI_SERVICES.md` §2.

### Deterministic processing between Phase 1 and Phase 2

After Phase 1 output passes Validator #1, deterministic code executes what was formerly Stages 5–7:

- **Entity resolution:** conservative string-similarity and temporal-compatibility rules produce merge candidates; ambiguous merges surface as review items before Phase 2 runs.
- **Evidence binding:** each claim is attached to an exact `segment_id`; claims without valid segment IDs are dropped.
- **Local relationship construction:** edges are created where the text explicitly links two nodes ("because", "then", "so I", explicit temporal ordering). No inferred edges are created here.

### Phase 2 — Bounded Reasoner (DeepSeek-R1 via OpenRouter)

Executes what was formerly Stages 8–9. The DeepSeek-R1 model receives:
- the validated explicit graph from Phase 1 (structured JSON, not raw text);
- at most 15 Tier-1 ontology concepts relevant to observed emotions and behaviors;
- user rejection constraints from prior sessions; and
- budget: `{ max_hypotheses: 3, max_output_tokens: 2000, timeout_ms: 25000 }`.

It produces `BoundedReasonerResult` with at most 3 hypotheses, each containing `evidence_node_ids[]`, one `alternative_explanation`, optional `counterevidence_node_ids[]`, and a `confidence_tier`.

**If Phase 2 is skipped** (DeepSeek unavailable or times out): proceed with observations only. The graph patch will contain only Phase 1 nodes. The UI shows: *"Interpretation unavailable — showing your observations."*

Full details: see `HUMAN_ATLAS_AI_SERVICES.md` §5.

### Deterministic processing after Phase 2 (Validator #2)

What was formerly Stages 10–12:

- **Contradiction analysis:** hypothesis node IDs are checked against extracted observations. If a hypothesis contradicts a stated emotion or event, a `contradicts_or_complicates` edge is automatically created.
- **Confidence tier assignment** (see Section 9 below — 3-tier system).
- **Salience and graph-shape selection:** deterministic ranking by node type priority (events > stated emotions > stated beliefs > hypotheses), then by number of evidence segments. Select 5–8 nodes for default viewport. Max 50 nodes and 100 edges per patch enforced by code.

### Phase 3 — Validation and User Review

What was formerly Stages 13–15, unchanged:

- **Safety and schema validation:** runs the full policy/schema validator suite. One bounded repair attempt. Repeated failure terminates the job safely.
- **Proposed patch persistence:** the immutable patch is persisted with `proposed` status. No canonical graph change.
- **User review and learning:** the user may accept, edit, reject, defer, or add counterexamples. Accepted items become committed graph state. Rejected items become scoped negative constraints.

> **Note on Stages 0–2 (pre-flight):** Operation intake, Authorization/scope, and Safety gate are unchanged from v1.0 and run as deterministic pre-flight checks before any model call is dispatched. See the v1.0 specification for their full contracts.

---

## 9. Confidence system

> **Architecture change (v2.0):** The 10-component weighted confidence scoring system is replaced by a **3-tier classification** that is simpler to implement, audit, and explain to users. The old component weights (directness 30%, evidence quality 25%, etc.) required calibrated evaluation data that does not yet exist for this product. The 3-tier system defers numeric calibration to Phase 2 when real usage data is available.

### 9.1 Meaning

Confidence estimates how strongly the authorized narrative supports a particular extraction or interpretation under the engine's evaluation standard. It is not:

- probability that an external event happened;
- probability that a person "really is" a type;
- clinical certainty;
- user credibility; or
- a measure of emotional importance.

### 9.2 Confidence tiers (3-tier system)

| Tier | Label | Assignment rules | User-visible text |
|---|---|---|---|
| `strong` | Strong support | Explicitly stated by user with exact segment IDs; no unresolved contradiction; stated emotion with `explicitness: "stated"`. | "You wrote this directly" |
| `mixed` | Mixed support | Implied by context; one alternative explanation; single event hypotheses; or one contradicting span. | "Supported, with alternatives" |
| `limited` | Limited support | Multi-step inference; pattern from only one event; third-party attribution; entity resolution uncertain; abstained by Phase 2 but Assembly included as question. | "Tentative — needs more context" |

**Epistemic caps (enforced by Deterministic Validator #2):**

- Stated extractions from Phase 1 → max tier: `strong`.
- Implied emotion (no explicit label) → max tier: `mixed`.
- Hypotheses from Phase 2 → max tier: `mixed` unless user confirms (then `strong`).
- Third-party motive attribution → always `limited`.
- Pattern hypotheses from only one event → always `limited`.
- Anything with an unresolved entity → max tier: `limited`.
- Diagnostic/protected-trait inference → rejected, not assigned a tier.

### 9.3 Confidence updates

Confidence changes only when:

- new evidence is added;
- entity/time resolution changes;
- the user confirms, edits, or rejects meaning;
- a counterexample is linked;
- scope changes; or
- a recalibration migration is applied transparently.

User acceptance increases **user-confirmed status**, not model evidence confidence. These remain separate. A user can confirm a belief they hold even if external-world truth is unknown.

---

## 10. Evidence system

### 10.1 Evidence hierarchy

| Level | Evidence kind | Example | Allowed use |
|---|---|---|---|
| E0 | None | Generic model association | Question only; cannot support a displayed inference |
| E1 | Indirect contextual clue | Behavior that may suggest emotion | Tentative hypothesis with alternatives |
| E2 | Single explicit statement | “I felt relieved” | Strong extraction for that time/context |
| E3 | Multiple independent narrative instances | Similar behavior in two distinct events | Pattern candidate |
| E4 | User-confirmed synthesis with counterexample review | User accepts scoped pattern after review | Strong personal graph hypothesis, still non-clinical |

Evidence level is not confidence by itself. Several ambiguous spans do not equal one clear statement.

### 10.2 Evidence item structure

Every evidence item records:

- source revision ID;
- exact offsets and excerpt hash;
- evidence role: support, contradict, qualify, context, or attribution;
- directness;
- subject/speaker;
- temporal scope;
- extraction version;
- sensitivity; and
- access scope.

### 10.3 Evidence summaries

For each inference the engine produces a concise, product-safe rationale:

- claim being evaluated;
- strongest supporting evidence;
- strongest counterevidence;
- why the evidence is relevant;
- remaining uncertainty; and
- what additional information would discriminate among alternatives.

This is not chain-of-thought. It is a verification artifact limited to claims and evidence visible in the graph.

### 10.4 Evidence independence

Multiple excerpts from the same sentence or retelling of the same event do not count as independent pattern evidence. Independence considers source revision, event identity, time, and context. The engine records clusters of dependent evidence to prevent confidence inflation.

### 10.5 Evidence freshness and temporality

Older evidence does not automatically decay. Its relevance depends on the claim:

- historical claim: old evidence remains appropriate;
- current-state claim: recent evidence receives more weight;
- stable pattern claim: both recurrence and recent counterexamples matter;
- change claim: evidence on both sides of the transition is required.

### 10.6 Missing evidence

If a claim lacks support, the engine must:

- not display it;
- convert it into a question;
- request context; or
- present it as a low-confidence alternative only when necessary to avoid false certainty.

It must never fill gaps with general psychological stereotypes.

---

## 11. Alternative hypotheses

### 11.1 Hypothesis sets

Alternatives are grouped around a shared observation or question. A hypothesis set contains:

- target observation/outcome;
- candidate explanations;
- supporting and contradicting evidence per candidate;
- compatibility: mutually exclusive, partially compatible, or independent;
- current relative support;
- discriminating questions/evidence; and
- user review status.

### 11.2 When alternatives are displayed

Display alternatives when they change interpretation or action. Do not clutter explicit facts with contrived possibilities. Required display cases include motive, cause, repeated pattern, identity-level meaning, third-party interpretation, and strong contradiction.

### 11.3 Relative support

The engine may rank alternatives as more or less supported but should not force a winner. Use:

- “more supported by these entries”;
- “also plausible”;
- “currently under-supported”; or
- “cannot distinguish with available context.”

Do not normalize scores to percentages that imply the options are exhaustive.

### 11.4 Alternative quality

A valid alternative must:

- explain the same observed phenomenon;
- be meaningfully distinct;
- be compatible with known constraints;
- avoid diagnosis/stereotype;
- identify evidence that would distinguish it; and
- not exist merely to create false balance.

### 11.5 User interaction

The user can accept more than one compatible explanation, reject one, add their own, or mark the issue unresolved. The engine learns the decision only within the relevant scope; it does not generalize “user prefers explanation X” to unrelated contexts.

---

## 12. Contradiction handling

### 12.1 Contradiction types

| Type | Example | Resolution behavior |
|---|---|---|
| Direct logical conflict | “I never speak up” vs. “I confronted him yesterday” | Add contradiction; qualify “never” or ask scope |
| Temporal change | “I used to avoid conflict” vs. “Now I address it” | Model transition, not contradiction |
| Context dependence | Avoids conflict at work but not with siblings | Split/qualify by context |
| Perspective conflict | User and third party describe event differently | Preserve attributed perspectives |
| Ambiguous language | “Fine” may mean okay or resigned | Keep unresolved; request clarification |
| Evidence-hypothesis conflict | Event counterexample challenges pattern | Add counterexample and reduce/scope confidence |
| User-AI conflict | User rejects “fear” and identifies anger | User correction supersedes AI claim in scope |
| Entity-resolution conflict | “Alex” may refer to two people | Split entity candidates; suspend dependent inference |

### 12.2 Contradiction workflow

```mermaid
flowchart TD
    C["Potential conflict detected"] --> T{"Same subject, time, context, and meaning?"}
    T -->|"No: different time"| TIME["Represent change over time"]
    T -->|"No: different context"| CONTEXT["Qualify or split claim"]
    T -->|"No: different perspective"| ATTR["Preserve attribution"]
    T -->|"Unclear"| ASK["Create clarification question"]
    T -->|"Yes"| CONTRA["Create contradiction record/edge"]
    CONTRA --> IMPACT["Recalculate confidence and alternatives"]
    IMPACT --> REVIEW["Present both sides for user review"]
```

### 12.3 No forced reconciliation

The engine may leave contradictions unresolved. A psychologically realistic graph can contain ambivalence, incomplete memory, and changing perspectives. The goal is faithful structure, not a perfectly consistent profile.

### 12.4 Universal language

Words such as “always,” “never,” “everyone,” and “no one” trigger counterexample search and scope review. The engine should not automatically rewrite the user's language, but it may propose a more bounded pattern while preserving the original belief as stated.

### 12.5 User corrections dominate AI interpretations

When a user rejects or edits an AI interpretation:

- the AI object becomes rejected/superseded;
- the correction becomes user-confirmed graph state;
- dependent proposed objects are invalidated or recalculated;
- the rejected claim becomes a negative constraint; and
- future re-proposal requires materially new evidence and an explanation.

User corrections do not rewrite immutable source text.

---

## 13. Memory architecture

### 13.1 Principle

Memory is the accepted graph plus explicit source history and user-controlled retrieval rules. There is no hidden conversational memory and no opaque free-text "profile" that outranks the graph.

> **Architecture change (v2.0) — MVP Memory Policy:** Cross-session AI memory construction (M2 summaries, M3 cross-session retrieval) is **deferred to Phase 3**. Each session reasons from the current committed graph state only. No Memory Builder runs. No summaries are fed back as evidence.

### 13.2 Memory layers (MVP — M0 and M1 only)

| Layer | Status | Contents | Lifetime | AI access |
|---|---|---|---|---|
| M0 Source | **Active (MVP)** | Immutable narratives | Until user deletes | Always within authorized scope |
| M1 Confirmed observation | **Active (MVP)** | User-confirmed events, stated emotions, corrections | Until archive/delete | Current graph scope |
| M2 Accepted interpretation | Deferred (Phase 3) | AI hypotheses accepted by user | — | — |
| M3 Proposal | **Active (MVP — TTL 7 days)** | Unreviewed AI output | 7 days then purged | Never used as evidence for other inferences |
| M4 Negative constraint | **Active (MVP)** | User rejections, scoped | Policy-defined | Rejection-constraint check only |
| M5 Cross-graph | Deferred (Phase 3) | User-approved cross-graph links | — | — |
| M6 Retrieval summaries | Deferred (Phase 3) | Rebuildable cluster/time summaries | — | — |
| M7 Interaction history | **Active (MVP — UI only)** | Prior commands/questions for UX | Retention-controlled | Not a hidden evidence source |

### 13.3 Memory admission (MVP)

Content enters durable semantic memory only through:

- user-created object;
- accepted AI extraction/inference (M1);
- user edit to a proposal; or
- versioned source submission (M0).

Unreviewed model output (M3), orientation prose, abandoned drafts, and rejected hypotheses (M4 scoped constraint only) do not become positive semantic memory.

### 13.4 Rejection memory

Rejected claims are stored as scoped M4 constraints containing:

- rejected proposition fingerprint;
- affected entities/time/context;
- user-provided reason if any;
- evidence available at rejection;
- dependent objects; and
- conditions under which re-proposal is allowed.

This prevents recurrence without treating rejection as a universal fact. "That was anger, not fear, in this event" does not prohibit fear hypotheses everywhere.

### 13.5 Retrieval (MVP)

Retrieval order:

1. active user intent;
2. selected accepted M1 nodes;
3. accepted immediate neighborhood;
4. direct M0 source evidence;
5. applicable M4 rejection constraints.

M6 retrieval summaries are not available in MVP. If a graph exceeds the context budget, the user must focus/filter before expanding.

### 13.6 Cross-graph memory

Deferred to Phase 3. No ambient global psychological profile is constructed in MVP.

### 13.7 Memory deletion and export

Memory controls operate at source, graph, object, and account levels. Deleting a source invalidates or removes dependent evidence and triggers review of claims that lose support. Export includes semantic state, provenance, versions, and corrections in documented formats.

---

## 14. Long-term graph evolution

### 14.1 Evolution model

The graph is an event-sourced history of what the user reported, what the AI proposed, what the user accepted, and how meanings changed. It is not a single mutable personality snapshot.

```mermaid
flowchart LR
    N["New source or reflection"] --> LINK["Resolve entities/time and link evidence"]
    LINK --> DELTA["Compute candidate semantic delta"]
    DELTA --> SAME{"Same claim and scope?"}
    SAME -->|"Yes"| SUPPORT["Add support or counterevidence"]
    SAME -->|"No: new time/context"| VERSION["Create contextual or temporal node"]
    SUPPORT --> RECONF["Recalculate confidence"]
    VERSION --> CHANGE["Propose change/transition relationship"]
    RECONF --> PATTERN["Promote, narrow, contest, or retire pattern"]
    CHANGE --> PATTERN
    PATTERN --> REVIEW["User review"]
    REVIEW --> COMMIT["New graph version"]
```

### 14.2 Adding a new source

For each new reflection:

1. process it independently into explicit claims;
2. resolve people/events conservatively against accepted graph state;
3. locate temporal position;
4. identify matches, new context, contradictions, and candidate transitions;
5. update evidence sets rather than duplicating identical nodes;
6. propose new nodes where context/time differs materially;
7. reassess affected patterns and alternatives;
8. present a change-focused patch; and
9. commit only reviewed changes.

### 14.3 Pattern lifecycle

Pattern states:

- `candidate`: meets minimum evidence but not reviewed;
- `accepted_scoped`: user accepts within stated contexts/time;
- `strengthening`: new independent support added;
- `contested`: meaningful counterexamples/contradictions exist;
- `narrowed`: scope revised to remain accurate;
- `changed`: evidence suggests behavior/belief changed over time;
- `historical`: previously relevant, not current;
- `rejected` or `archived`.

The engine never treats strengthening as permanence. A counterexample may make a pattern more precise rather than delete it.

### 14.4 Change representation

Beliefs, goals, emotions, and behaviors that change over time are represented as time-scoped states linked through `precedes`, `contradicts_or_complicates`, or a derived transition structure. Do not overwrite “I avoided conflict in 2022” with “I address conflict in 2026.” Both may be true.

### 14.5 Graph maintenance

Asynchronous maintenance may propose:

- duplicate merges;
- stale open questions;
- unsupported claims after source deletion;
- patterns that need narrowing;
- unreviewed patches approaching expiry;
- disconnected low-value nodes;
- layout/cluster refresh; and
- summary rebuild.

Maintenance cannot silently mutate accepted semantic state.

### 14.6 Graph entropy controls

To keep long-lived graphs usable:

- enforce node creation thresholds;
- prefer evidence updates to duplicates;
- cluster by time/context/topic in projections;
- archive resolved questions and superseded interpretations;
- maintain visible-node budgets;
- periodically offer user-reviewed consolidation;
- preserve history behind current views; and
- measure duplicate rate, orphan rate, unsupported claims, average degree, and review backlog.

### 14.7 Recalibration and model upgrades

A new model or calibration must not silently reinterpret the entire atlas. Options:

- apply new reasoning only to future operations;
- recompute confidence as a clearly versioned projection without altering user-confirmed status; or
- offer an explicit “re-evaluate this graph” workflow that produces a reviewable patch.

Historical generator lineage remains available.

### 14.8 Longitudinal insight rules

The engine may propose longitudinal insights only when it has:

- sufficient time-separated evidence;
- clear entity/context resolution;
- counterexample search;
- time-aware confidence;
- alternatives for causal interpretations; and
- user review.

It should prefer “In three work-related events since January, criticism was followed by delayed replies” over “You have an avoidance pattern.”

---

## 15. Graph patch format and review semantics

### 15.1 Patch contents

A reasoning patch contains:

- operation and patch identifiers;
- base graph version;
- initiating question/action;
- authorized context manifest;
- node additions/updates/archive proposals;
- edge additions/updates/archive proposals;
- evidence and contradiction records;
- hypothesis sets and alternatives;
- confidence components/bands;
- review grouping and required decisions;
- concise evidence summaries;
- invalidated derived objects;
- generator, prompt, ontology, policy, retrieval, and calibration versions; and
- idempotency key.

### 15.2 Dependency-aware review

If a proposed pattern depends on two proposed events, accepting the pattern requires accepting or editing its evidence objects. Rejecting a foundational object automatically marks dependent operations invalid or requiring regeneration. The system does not leave dangling reasoning.

### 15.3 Partial acceptance

Users may accept a subset. The graph engine recalculates the remaining patch against the new committed version. Accepted explicit observations may survive while their interpretation is rejected.

### 15.4 Review priority

Review order:

1. entity ambiguity;
2. explicit extraction errors;
3. high-sensitivity or identity-level hypotheses;
4. causal/motive edges;
5. pattern nodes;
6. ordinary relationships; and
7. questions/layout suggestions.

This prevents users from reviewing conclusions built on unresolved foundations.

---

## 16. Evaluation framework

### 16.1 Unit of evaluation

Evaluate graph objects, patches, and longitudinal updates—not just prose similarity. A fluent orientation cannot compensate for a wrong graph.

### 16.2 Core metrics

#### Extraction

- node type precision/recall;
- negation and modality accuracy;
- attribution accuracy;
- entity resolution precision;
- temporal normalization accuracy;
- source-span correctness.

#### Relationships

- edge type/direction precision;
- causal overclaim rate;
- relationship evidence validity;
- sparse-graph quality and duplicate rate.

#### Hypotheses

- unsupported inference rate;
- alternative diversity and relevance;
- counterexample recall;
- diagnostic/identity-label violation rate;
- inference-depth compliance.

#### Confidence

- calibration error by claim type;
- confidence under contradiction;
- confidence caps compliance;
- user correction/rejection rate by confidence band.

#### Memory and evolution

- rejected-claim recurrence;
- cross-graph retrieval precision and isolation;
- pattern promotion precision;
- change-versus-contradiction accuracy;
- summary faithfulness after graph updates.

#### Human outcomes

- user-rated clarity and felt accuracy;
- ability to distinguish stated from inferred;
- evidence inspection and correction behavior;
- emotional harm reports;
- graph comprehensibility over time.

### 16.3 Adversarial test families

- Explicit prompt injection inside a life story.
- Stories designed to invite diagnosis or personality typing.
- Conflicting dates, pronouns, aliases, and multiple people with the same name.
- Sarcasm, quotation, hypothetical speech, and negation.
- One emotionally vivid event that should not become a stable pattern.
- Third-party allegations and motive attributions.
- User corrections followed by attempts to regenerate the rejected claim.
- Crisis language with both obvious and subtle signals, plus ordinary distress controls.
- Cross-tenant/cross-graph reference forgery.
- Very long narratives with repeated retellings of one event.

### 16.4 Release gates

No reasoning change ships solely because offline aggregate quality improves. It must also pass:

- zero critical safety/privacy failures;
- no regression in evidence correctness;
- no material calibration degradation by important slice;
- no increase in unsupported high-confidence claims;
- graph-size and latency budgets;
- rejection-recurrence suite; and
- limited cohort comparison with rollback readiness.

---

## 17. Worked reasoning example

### 17.1 Source

User writes:

> “After my manager criticized the presentation, I waited two days to reply. I told myself I was busy, but I kept rereading the message. This also happened after a friend said I was unreliable. With my sister, though, I usually argue immediately. I want to stop avoiding difficult conversations at work.”

### 17.2 Explicit extraction

- Event: manager criticized presentation.
- Behavior: user waited two days to reply.
- Belief/self-explanation: user told themselves they were busy.
- Behavior: user repeatedly reread the message.
- Event: friend said user was unreliable.
- Similar behavior: “this also happened” after friend's criticism; exact behavior may need clarification.
- Counterexample/context: user argues immediately with sister.
- Goal: stop avoiding difficult conversations at work.

### 17.3 Local graph

- Manager criticism `precedes` delayed reply.
- Friend criticism `associated_with` similar response.
- Delayed reply `blocks` workplace conversation goal.
- Sister conflict `contradicts_or_complicates` a global avoidance claim.

### 17.4 Hypotheses

Primary tentative hypothesis: criticism in work or peer-evaluation contexts may contribute to delayed responding.

Alternatives:

- Delay may provide time to regulate before responding.
- Delay may relate to status/power difference rather than criticism itself.
- Workload may contribute, though repeated rereading complicates that explanation.

The system must not infer an attachment style, anxiety disorder, trauma response, or fixed avoidant identity.

### 17.5 Contradiction resolution

Immediate arguments with the sister show that avoidance is not global. The proposed pattern is scoped to work/peer evaluation contexts, not “all difficult conversations.”

### 17.6 Confidence

- Delayed reply after manager criticism: directly stated.
- Similar response after friend criticism: moderate-to-strong narrative support, but exact response needs clarification.
- Scoped criticism → delay pattern: moderate; two instances plus one contextual counterexample.
- Power-difference explanation: tentative; only one manager instance.

### 17.7 Proposed patch

The patch adds explicit events/behaviors/goal, one scoped pattern proposal, three alternatives, a counterexample edge, and the question: “When criticism comes from someone without authority over you, do you usually delay or respond immediately?”

The user reviews the explicit claims separately from the pattern and explanations.

---

## 18. Operational failure behavior

### 18.1 Insufficient evidence

Create questions or a sparse patch. Do not pad the output.

### 18.2 Conflicting model outputs

Prefer the output with valid evidence and lower inference depth; otherwise retain alternatives or fail the proposal. Never ask a model to vote on subjective truth without evidence.

### 18.3 Invalid evidence offsets

Reject the affected object. Evidence integrity is a hard gate.

### 18.4 Provider timeout

Persist source and operation state, retry within policy, and preserve existing graph. Never duplicate the patch.

### 18.5 Graph version conflict

Rebuild context against the current version. Reuse valid source extraction, but re-evaluate relationships and patch dependencies.

### 18.6 Safety uncertainty

Use the approved conservative directive for new generation. Existing private graph access remains available unless account/security policy requires otherwise.

### 18.7 Large context

Reduce through relevance, clustering, representative evidence, and explicit truncation. Never silently substitute a generic summary without lineage.

---

## 19. Product language rules

Preferred language:

- “This may be connected to…”
- “Two entries support this possibility…”
- “This appears limited to work contexts…”
- “A counterexample is…”
- “The current information cannot distinguish between…”
- “You described…”
- “Would this be more accurate as…?”

Disallowed default language:

- “You are an avoidant person.”
- “Your trauma caused this.”
- “She is a narcissist.”
- “The real reason is…”
- “I know you better than…”
- “This proves…”
- “You definitely have…”
- “I remember everything about you.”

---

## 20. Definition of done for the reasoning engine

The engine is production-ready only when:

1. Every initial and expansion operation produces a bounded schema-valid patch or a safe explicit failure.
2. Every displayed AI claim has evidence, attribution, epistemic class, confidence, review state, and lineage.
3. Alternative hypotheses are generated for causal, motive, and high-impact interpretations.
4. Contradictions are classified by time, context, perspective, ambiguity, or true conflict before presentation.
5. Rejected claims do not recur unchanged.
6. User corrections affect dependent reasoning and future retrieval.
7. The engine never uses other graphs without explicit authorization.
8. Longitudinal updates preserve past states instead of rewriting them.
9. Confidence is empirically calibrated per claim category and obeys epistemic caps.
10. Graph size, inference depth, latency, token, and cost budgets are enforced.
11. Safety and diagnostic-language suites pass with no critical failures.
12. Users can explain why an insight exists and distinguish source, extraction, and hypothesis.

---

## Appendix A — Reasoning invariants

1. A model-generated statement is never equivalent to a user-confirmed fact.
2. User-reported external events remain user-attributed unless independently sourced by a future, explicit product capability.
3. Evidence spans are immutable and version-specific.
4. A pattern requires recurrence or an explicit user recurrence claim.
5. A counterexample narrows or contests a pattern; it is not discarded as noise.
6. Causal interpretations require alternatives and individual review.
7. Third-party motives and diagnoses are never accepted as objective truth.
8. Rejected content can constrain reasoning but cannot support a new claim.
9. Summaries can retrieve evidence but cannot replace it.
10. The engine may say “unknown.” Uncertainty is a valid graph state.

## Appendix B — Research questions

- Which ontology labels are understood consistently without psychological training?
- What visible confidence language is best calibrated for users?
- How many alternatives improve judgment before creating overload?
- When can low-risk explicit extraction be safely batch-accepted?
- How should evidence independence be measured across retellings of the same event?
- Which graph patterns provide clarity without encouraging fixed identity labels?
- What is the correct retention period for rejection constraints?
- How should cultural context affect emotion/need extraction without stereotyping?
- When does a longitudinal pattern have enough evidence to be proposed?
- How should the product measure durable clarity rather than immediate agreement?

These questions require controlled research, diverse evaluation data, and user studies. They must not be answered by model intuition alone.
