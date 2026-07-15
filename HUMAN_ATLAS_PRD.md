# Human Atlas — Product Requirements Document

**Document status:** Engineering-ready product specification  
**Version:** 1.0  
**Date:** 11 July 2026  
**Owners:** Product, Engineering, AI/ML, Design, Trust & Safety  
**Intended audience:** Product management, product design, engineering, AI research, security, legal, clinical safety advisors, data science, and go-to-market teams

---

## Executive summary

Human Atlas is a private, AI-assisted sensemaking system that converts a person's narrative into an interactive, evidence-linked graph. A user can paste a life story, inspect the people, events, emotions, beliefs, needs, goals, tensions, and patterns inferred from it, correct the system, ask a question, and grow only the relevant part of the graph. Over time, the product becomes a user-governed map of their lived experience across many reflection sessions.

Human Atlas is not a chatbot with a graph animation attached. The graph is the product's primary information model, interaction model, memory model, and trust surface. Natural-language AI is used to propose graph changes; it does not silently define the user's identity or overwrite the user's account of their life.

The initial product is for adult self-reflection and preparation for conversations with trusted people or professionals. It is not therapy, diagnosis, crisis care, lie detection, personality testing, or an automated decision-maker. This boundary is a product constraint, not disclaimer copy.

The differentiating promise is:

> Turn a complicated story into a map you can inspect, challenge, and keep building.

### First-principles product thesis

People do not merely need more AI responses. They need durable structure, navigable context, and control over interpretation. A prose response is transient and hides the reasoning path. A graph can expose what was observed, what was inferred, why two ideas are connected, how certain the system is, and what the user has confirmed or rejected.

The graph is valuable only if it remains comprehensible and trustworthy. Therefore:

- “Expand indefinitely” means no fixed product limit on successive exploration, not rendering an infinite canvas or loading a whole personal history into an AI prompt.
- The system must separate user-stated facts from AI interpretations.
- Every inference must have provenance, confidence, and an editable status.
- The user is the authority on subjective meaning; the model is a hypothesis generator.
- Cross-session memory must be explicit, reversible, scoped, and inspectable.
- Safety must shape generation, data access, and UX behavior—not appear only after generation.

---

## 1. Vision

Create the world's most trusted interface for understanding a human life as an evolving system of experiences, relationships, beliefs, needs, choices, and change.

Human Atlas should make complex personal context easier to see without reducing a person to labels. In the long term, a user should be able to understand how an event affected a belief, how that belief shaped repeated behavior, where contradictory evidence exists, what has changed, and which questions remain open.

The product succeeds when users say, “I can see my situation more clearly,” not “the AI told me who I am.”

---

## 2. Mission

Help people transform unstructured personal narratives into transparent, revisable maps that support reflection, agency, and better conversations.

Human Atlas will do this by:

1. preserving the user's original words;
2. extracting structured observations and cautious hypotheses;
3. showing relationships visually and incrementally;
4. inviting correction instead of demanding belief;
5. connecting relevant insights across time with explicit permission; and
6. protecting exceptionally sensitive personal data by default.

---

## 3. User personas

### 3.1 Primary persona: The reflective sensemaker

**Profile:** Adult, 22–55, comfortable writing about personal experiences, currently facing a complex decision, relationship dynamic, transition, or recurring pattern.  
**Job to be done:** “When my thoughts feel tangled, help me see the components and relationships without telling me what to think.”  
**Current alternatives:** Journaling, talking to a friend, generic AI chat, mind maps, therapy, notes apps.  
**Needs:** Low-friction capture, useful first result, visual clarity, privacy, ability to correct interpretations, continuity over time.  
**Failure condition:** A confident or pathologizing interpretation causes the user to feel judged, manipulated, or misunderstood.

### 3.2 Secondary persona: The therapy or coaching preparer

**Profile:** Adult already working with a licensed professional or coach.  
**Job to be done:** “Help me organize what happened between sessions and decide what I want to discuss.”  
**Needs:** Timeline, patterns with evidence, unanswered questions, exportable summary, precise sharing controls.  
**Boundary:** Human Atlas must not position itself as the professional, recommend treatment, or create a hidden clinician portal in the MVP.

### 3.3 Secondary persona: The life-transition navigator

**Profile:** Adult processing a career change, breakup, relocation, grief, identity transition, or family conflict.  
**Job to be done:** “Help me track the many forces shaping this transition and notice what changes over time.”  
**Needs:** Event sequencing, stakeholders, values and needs, uncertainty, scenarios, progress markers.  
**Failure condition:** The product prematurely turns a fluid transition into a permanent trait claim.

### 3.4 Secondary persona: The long-term personal knowledge user

**Profile:** Existing user of networked notes, journaling, or quantified-self products.  
**Job to be done:** “Give me a durable, queryable map of personal insights across entries.”  
**Needs:** Search, filtering, merge/split, cross-graph connections, version history, export, predictable ontology.  
**Failure condition:** Graph entropy grows faster than insight; duplicate and weak nodes make the map unusable.

### 3.5 Non-target personas for initial launch

- Minors.
- People seeking emergency or crisis support.
- People seeking diagnosis, medication guidance, or treatment planning.
- Employers, insurers, schools, law enforcement, or governments evaluating individuals.
- Partners or family members attempting to analyze another person without their participation or consent.
- Clinicians seeking a regulated clinical record or diagnostic tool.

---

## 4. User journey

### 4.1 Journey overview

| Stage | User intent | Product behavior | Required trust signal |
|---|---|---|---|
| Arrive | Understand the product | Show a sample interactive atlas and plain-language boundaries | “You control the map; AI suggestions are not facts” |
| Consent | Decide whether to share sensitive text | Explain processing, retention, model-provider handling, deletion, and crisis limitations | Short layered consent; no buried material term |
| Capture | Paste or type a story | Autosave locally/draft securely; show length and processing expectations | Original text will remain available and unchanged |
| Process | Receive a structured map | Stream progress by stage; create a useful initial graph in seconds | No fake “thinking”; distinguish extraction from interpretation |
| Orient | Understand the first graph | Start with 5–12 high-value nodes, legend, focus mode, and source links | Each insight can be inspected and challenged |
| Explore | Go deeper | Expand a node, ask a scoped question, or reveal supporting/contradicting evidence | Show what context the AI used |
| Correct | Restore accuracy and agency | Edit, reject, merge, split, relabel, or mark uncertain | Corrections influence future generation |
| Continue | Add context | Append a reflection or create a new session; propose cross-session links | Cross-session retrieval is permissioned and visible |
| Revisit | Recall and reassess | Resume at prior viewport; show changes and open questions | No silent reinterpretation of old content |
| Share/export | Use outside the product | Export selected subgraph or reflection brief with redaction preview | Default to minimal disclosure |
| Leave | Revoke access | Delete graph/account and export data | Clear deletion status and retention timeline |

### 4.2 First-session happy path

1. The visitor sees a non-sensitive sample atlas before signup.
2. The visitor creates an account or uses a privacy-preserving trial. Account creation is required before server-side persistence.
3. The product presents a concise sensitive-data notice and intended-use boundary.
4. The user enters a story of 100–10,000 words. The UI supports shorter input but warns that sparse input yields a sparse map.
5. The system runs input safety checks and creates an immutable source record.
6. The extraction pipeline creates candidate entities, events, experiences, emotions, needs, beliefs, goals, behaviors, and tensions.
7. The reasoning pipeline proposes typed relationships and limited higher-order patterns.
8. The graph opens in “Overview” with no more than 12 visible semantic nodes plus a story source node. Lower-priority content remains collapsed.
9. A three-step orientation teaches: select a node, inspect evidence, expand or challenge.
10. The user selects “I keep avoiding conflict,” sees supporting passages and an “AI hypothesis” badge, then confirms, edits, rejects, or asks “When did this start?”
11. The answer arrives as a proposed graph patch: new nodes and edges appear in a review state before being accepted.
12. The session autosaves. On return, the previous focus and accepted/rejected states are restored.

### 4.3 Important alternate paths

**Sparse or factual input:** Build only supported event/person/topic nodes; do not manufacture emotional depth. Offer prompts such as “What part of this matters most to you?”

**Contradictory narrative:** Preserve both claims, add a `contradicts_or_complicates` edge, and ask whether they refer to different times or contexts. Do not force resolution.

**Third-party allegations:** Attribute claims to the narrator. Use “the user reports that…” semantics internally. Do not label the third party with a diagnosis or fixed trait.

**High-risk content:** Interrupt normal graph generation when necessary, present a grounded safety response and location-appropriate resources, preserve the user's text if policy allows, and avoid decorative insights that trivialize risk.

**Model failure or timeout:** Preserve the source, explain that mapping did not finish, retry idempotently, and never create a duplicate graph.

---

## 5. Functional requirements

Requirement identifiers are stable and should be used in design, tickets, tests, and release criteria. P0 is required for public MVP; P1 is required shortly after MVP or for operational readiness; P2 is later.

### 5.1 Accounts, consent, and lifecycle

| ID | Pri. | Requirement | Acceptance criteria |
|---|---:|---|---|
| ACC-01 | P0 | Support email magic link and passkey-capable authentication architecture | A verified user can sign in/out across supported browsers; sessions can be revoked |
| ACC-02 | P0 | Capture versioned consent for sensitive-text processing and Terms/Privacy | Each processing job records consent version and timestamp; declined users are not processed |
| ACC-03 | P0 | Provide account and workspace deletion | User can initiate deletion without support; UI states retention window; deletion propagates to primary stores, search indexes, caches, and queued jobs |
| ACC-04 | P0 | Provide machine-readable and human-readable export | Export contains sources, graph objects, statuses, timestamps, and user edits in documented JSON plus readable Markdown/HTML |
| ACC-05 | P0 | Restrict initial service to verified adults | User affirms age eligibility; underage disclosures trigger the approved policy flow |
| ACC-06 | P1 | Show active sessions and security events | User can revoke other sessions and review recent sign-ins |

### 5.2 Narrative ingestion

| ID | Pri. | Requirement | Acceptance criteria |
|---|---:|---|---|
| ING-01 | P0 | Accept typed or pasted plain text from 1 to 10,000 words | Counter and validation appear before submission; Unicode and paragraph breaks are preserved |
| ING-02 | P0 | Store an immutable source revision and a separate editable display revision | AI provenance always points to the processed revision; user edits create a new revision |
| ING-03 | P0 | Autosave drafts securely | Draft recovery succeeds after refresh; drafts follow the published retention policy |
| ING-04 | P0 | Make processing idempotent | Retrying the same request cannot create multiple root graphs or duplicate accepted nodes |
| ING-05 | P0 | Detect unsupported or unsafe input categories | The system routes crisis, abusive requests, analysis of non-consenting third parties, and non-narrative spam to defined flows |
| ING-06 | P1 | Support appending a new reflection to an existing graph | User chooses target graph; new source remains separately addressable |

### 5.3 Canonical graph model

The graph must be a domain model, not arbitrary model-generated JSON.

#### Node types

| Node type | Meaning | Examples | MVP |
|---|---|---|---:|
| `source` | User-authored input or later reflection | “Story entered 11 Jul” | Yes |
| `person` | A referenced human, including the user | “Me,” “my manager” | Yes |
| `event` | Time-bounded occurrence | “Moved to Delhi” | Yes |
| `experience` | Subjective episode or situation spanning time | “Feeling excluded at work” | Yes |
| `emotion` | Affective state, stated or cautiously inferred | “Anxiety,” “relief” | Yes |
| `belief` | Proposition held or considered by the user | “Conflict makes people leave” | Yes |
| `need_value` | Need, value, or priority | “Autonomy,” “belonging” | Yes |
| `goal` | Desired future state | “Set a boundary” | Yes |
| `behavior` | Repeated or specific action | “Avoids difficult conversations” | Yes |
| `question` | Open inquiry | “What am I protecting?” | Yes |
| `pattern` | Higher-order recurring relationship supported by multiple items | “Withdrawal after criticism” | Yes, tightly limited |
| `strategy` | Possible experiment or action | “Write the boundary first” | Later |
| `concept` | General topic not captured above | “Career identity” | Yes, fallback only |

#### Edge types

| Edge type | Directional meaning | Example |
|---|---|---|
| `mentions` | Source contains or references node | Source → event |
| `involves` | Event/experience includes person or topic | Event → manager |
| `precedes` | A occurred before B | move → loneliness |
| `associated_with` | Non-causal relationship | workload ↔ anxiety |
| `contributes_to` | A may be one factor in B; causal caution required | criticism → withdrawal |
| `supports` | Evidence supports a proposition/pattern | event → belief hypothesis |
| `contradicts_or_complicates` | Evidence challenges a simple claim | successful boundary → “conflict always ends badly” |
| `expresses` | Behavior/source expresses emotion, value, or belief | decision → autonomy |
| `motivated_by` | Goal/behavior is linked to a need or belief | people-pleasing → belonging need |
| `blocks` | A obstructs a goal | fear → boundary goal |
| `part_of` | Hierarchical grouping | work conflict → career transition |
| `similar_to` | Potentially related nodes without identity equivalence | two experiences |
| `answers` | Node or subgraph responds to a question | insight → question |
| `derived_from` | AI hypothesis provenance relation | pattern → supporting nodes |

#### Required fields on every node

- `id`: immutable, globally unique, non-semantic identifier.
- `workspace_id`, `graph_id`.
- `type`: allowlisted ontology value.
- `label`: concise user-visible title, maximum 80 characters.
- `description`: optional, maximum 1,000 characters.
- `epistemic_class`: `user_stated`, `ai_extracted`, `ai_inferred`, or `user_created`.
- `review_state`: `proposed`, `accepted`, `edited`, `rejected`, or `archived`.
- `confidence`: calibrated value from 0 to 1 for AI-generated objects; absent for user-created objects.
- `sensitivity`: `standard`, `sensitive`, or `highly_sensitive`.
- `source_spans`: zero or more immutable source revision references with start/end offsets and short excerpts.
- `created_by`, `created_at`, `updated_at`, `version`.
- `supersedes_id`: optional pointer when an interpretation is replaced.
- `temporal`: optional normalized interval plus uncertainty.

Every edge requires equivalent identity, provenance, epistemic, confidence, review, version, and timestamp fields. No AI-created node or edge may be accepted silently.

### 5.4 Graph generation and review

| ID | Pri. | Requirement | Acceptance criteria |
|---|---:|---|---|
| GRF-01 | P0 | Generate a candidate graph from a source through validated structured output | Invalid types/fields are rejected or repaired server-side; raw model output never writes directly to canonical storage |
| GRF-02 | P0 | Produce a small, prioritized initial view | Default viewport contains 5–12 semantic nodes; additional items are collapsed by cluster or relevance |
| GRF-03 | P0 | Preserve evidence for extracted and inferred objects | Selecting an AI object shows source passages and derivation inputs; missing evidence is visibly disclosed |
| GRF-04 | P0 | Distinguish observation from interpretation | Stated and inferred objects have persistent, accessible visual/text labels; distinction is not color-only |
| GRF-05 | P0 | Require review of generated graph patches | New objects created by expansion appear as proposed; user may accept all low-risk extraction objects, but identity-level inferences require individual review |
| GRF-06 | P0 | Support deterministic duplicate detection plus semantic suggestions | Exact duplicates are prevented; likely duplicates prompt merge rather than auto-merge |
| GRF-07 | P0 | Support graph versioning | Each accepted patch creates an auditable version; a user can undo the last action and restore a prior version |
| GRF-08 | P1 | Maintain graph quality asynchronously | Background jobs can suggest duplicates, stale questions, or weak patterns but may not mutate accepted content |

### 5.5 Graph interaction

| ID | Pri. | Requirement | Acceptance criteria |
|---|---:|---|---|
| UI-01 | P0 | Pan, zoom, select, focus, fit, and reset graph | Operations remain responsive at MVP graph-size targets; keyboard equivalents exist |
| UI-02 | P0 | Expand a selected node | Expansion is scoped to selected node, active question, selected evidence, and bounded retrieved context |
| UI-03 | P0 | Collapse branches without deleting them | Collapsed state persists per user and device-independent workspace state |
| UI-04 | P0 | Inspect node details in a stable side panel | Panel shows type, status, confidence language, evidence, connections, history, and actions |
| UI-05 | P0 | Edit, reject, restore, archive, merge, and split nodes | Each operation is reversible; relationships are previewed before destructive restructuring |
| UI-06 | P0 | Search and filter | Search covers labels/descriptions/source; filters include type, review state, source, time, and stated/inferred |
| UI-07 | P0 | Offer overview, focused-neighborhood, and timeline views | All views use the same canonical objects; switching views does not duplicate data |
| UI-08 | P0 | Remain operable without relying on spatial memory | List/outline view supports all core review actions and screen readers |
| UI-09 | P1 | Allow manual creation and connection | Users can create allowlisted node/edge types and add their own rationale |

### 5.6 Questions and graph growth

| ID | Pri. | Requirement | Acceptance criteria |
|---|---:|---|---|
| QRY-01 | P0 | Let users ask a question globally or from selected nodes | UI makes scope explicit before submission and records it on the question node |
| QRY-02 | P0 | Return a graph patch, not a standalone chat answer | Response contains a short orientation plus proposed nodes/edges; durable content exists in graph form |
| QRY-03 | P0 | Support follow-up expansion without replaying the full graph | Retrieval selects a bounded subgraph and source spans; the context manifest is logged |
| QRY-04 | P0 | Surface uncertainty and missing context | When evidence is weak, system adds a question or uncertainty instead of a definitive pattern |
| QRY-05 | P0 | Prevent unbounded automatic recursion | Each user action produces at most one bounded patch; further expansion requires another user action |
| QRY-06 | P1 | Suggest high-value next questions | Suggestions are diverse, non-leading, dismissible, and based on open tensions rather than engagement maximization |

### 5.7 Persistence, organization, and continuity

| ID | Pri. | Requirement | Acceptance criteria |
|---|---:|---|---|
| MEM-01 | P0 | Save, title, duplicate, archive, and delete graphs | Dashboard reflects changes immediately; delete follows lifecycle policy |
| MEM-02 | P0 | Restore viewport, filters, open panel, and graph version | Returning user resumes their prior working state |
| MEM-03 | P0 | Provide graph-level search and recency sorting | Results respect workspace authorization and deletion state |
| MEM-04 | P0 | Keep cross-graph retrieval off by default during MVP | Model cannot access another graph unless user explicitly selects it for the request |
| MEM-05 | P1 | Propose cross-graph connections | Proposal identifies both sources and reason; user confirms before connection becomes accepted |
| MEM-06 | P1 | Provide a memory control center | User can see what is reusable, disable items, restrict graphs, and inspect recent retrieval use |

### 5.8 Sharing and export

| ID | Pri. | Requirement | Acceptance criteria |
|---|---:|---|---|
| SHR-01 | P0 | Export selected graph or subgraph | Preview shows every included node, edge, excerpt, and identifier before export |
| SHR-02 | P0 | Redact source excerpts and person labels | Redaction preview is default for highly sensitive nodes |
| SHR-03 | P0 | Do not support public links in MVP | No unauthenticated endpoint can resolve user graph content |
| SHR-04 | P1 | Create expiring, read-only share packages | User selects scope and expiry; access is revocable and logged |

### 5.9 Feedback and support

| ID | Pri. | Requirement | Acceptance criteria |
|---|---:|---|---|
| FDB-01 | P0 | Capture object-level useful/not-useful feedback and reason | Feedback links to model/prompt version without copying unnecessary source content into analytics |
| FDB-02 | P0 | Provide report and safety-help actions | High-severity reports enter an on-call workflow with defined service targets |
| FDB-03 | P0 | Provide clear AI and privacy explanations in context | Users can learn why an insight appeared, what data was used, and how to remove it |

---

## 6. Non-functional requirements

### 6.1 Availability and reliability

- Public MVP monthly availability target: 99.9% for authenticated read/write APIs, excluding announced maintenance.
- Recovery point objective: no more than 5 minutes for canonical graph/source metadata. Recovery time objective: 60 minutes for a regional service impairment.
- All mutating APIs require idempotency keys and optimistic concurrency control.
- Job orchestration must support retries, dead-letter handling, cancellation, and replay without duplicate canonical objects.
- Canonical graph writes and version events must be atomic.
- Model-provider failure must degrade to saved source plus retry; it must not block access to existing graphs.

### 6.2 Performance

- Dashboard and existing graph shell: p95 under 2 seconds on a typical broadband connection.
- Graph interaction after load: target 60 fps, minimum 30 fps at the supported visible-object limit.
- Node detail open: p95 under 300 ms when data is cached locally; under 1 second otherwise.
- First meaningful generated graph: p50 under 12 seconds and p95 under 35 seconds for 2,500 English words, excluding provider-wide incidents.
- Expansion first progress signal: under 1 second; completed patch p95 under 20 seconds.
- Search: p95 under 750 ms within a workspace of 100,000 graph objects.
- Render no more than the relevant visible neighborhood; virtualize list and graph elements.

### 6.3 Scale targets

Architecture must support horizontal scaling toward:

- 10 million registered users;
- 1 million daily active users;
- 100,000 concurrent sessions;
- 10 billion graph objects;
- 50,000 AI generation jobs per minute at peak;
- individual workspaces containing at least 100,000 nodes/edges without whole-workspace loading.

These are design targets, not launch capacity commitments. Load tests for MVP must validate 10× forecast peak and 10,000-object individual graphs.

### 6.4 Security and privacy

- Treat all narrative and graph content as sensitive personal data.
- TLS 1.2+ in transit and strong encryption at rest with managed key rotation.
- Separate tenant authorization from object lookup; every access path enforces workspace membership.
- Use field- or envelope-level encryption for source text and high-sensitivity graph descriptions where operationally feasible.
- Never log source text, model prompts, evidence excerpts, access tokens, or graph descriptions in standard application logs.
- Maintain immutable audit events for consent, exports, sharing, deletion, administrator access, and policy overrides.
- Production staff access is just-in-time, least-privilege, approved, time-limited, and audited.
- Complete threat modeling before beta; independent penetration test before general availability; critical findings block launch.
- Maintain dependency, secret, vulnerability, and container scanning in CI/CD.
- Provide incident response, breach notification, and vendor risk procedures.
- Customer data is not used to train foundation models or product models by default. Any future opt-in research program requires separate, revocable consent and cannot condition core access.
- Contract model providers for no-training use and the shortest feasible retention; document subprocessors.

### 6.5 Accessibility and internationalization

- Meet WCAG 2.2 AA for all core flows.
- Every graph operation must have a non-canvas keyboard and screen-reader equivalent.
- Do not encode node type, confidence, or status with color alone.
- Support zoom to 200%, reduced motion, high contrast, and logical focus order.
- Store Unicode and locale-aware dates from day one.
- MVP generation quality is English only; the UI must state this without blocking future locale support.

### 6.6 Maintainability and observability

- Version ontology, prompts, models, safety policies, retrieval strategy, and output schemas independently.
- Every AI job records model/version, prompt bundle, policy version, source revision IDs, retrieval manifest, latency, token counts, validation results, and cost—using identifiers, not raw sensitive content, in analytics.
- Distributed traces cover API → job → model provider → validation → canonical write.
- Feature flags and cohort rollouts must support immediate rollback of model and UX changes.
- Schema migrations must be backward-compatible and resumable for large graph stores.

### 6.7 Cost efficiency

- Set per-plan quotas and abuse limits at the job scheduler, not only in the UI.
- Cache safe deterministic extraction artifacts by source revision and pipeline version.
- Use model routing: smaller models for classification/extraction when quality thresholds are met; stronger models for bounded relational reasoning.
- Never send the full personal atlas when a scoped subgraph suffices.
- Track AI cost per activated user, completed initial graph, accepted insight, and retained subscriber.

---

## 7. Core features

### 7.1 Story-to-atlas

The user submits a narrative and receives an evidence-linked structured map. The first result must privilege clarity over completeness. It should center the main situation and reveal a small number of important people, events, emotions, beliefs, needs, goals, behaviors, and open questions.

**Product improvement over a naive design:** Do not expose every extracted noun as a node. High node count creates the appearance of intelligence while destroying comprehension. Rank for relevance, support, novelty, and user agency; collapse the rest.

### 7.2 Evidence and provenance inspector

Selecting any AI-derived object shows:

- whether it was stated or inferred;
- supporting source excerpts;
- other nodes used in derivation;
- confidence translated into calibrated language;
- the model's concise rationale;
- contradictory or missing evidence;
- generation and edit history; and
- accept, edit, reject, and report controls.

No hidden chain-of-thought is exposed. The rationale is a concise evidence summary designed for verification.

### 7.3 Focused expansion

Users can expand a node with a suggested prompt or their own question. The system retrieves the selected neighborhood, relevant source spans, accepted corrections, and explicitly selected external graphs. It generates a bounded patch with new evidence-linked hypotheses.

### 7.4 Question-to-graph

A question becomes a durable node. The response adds one or more answer, evidence, tension, or follow-up-question nodes and typed connections. A short prose orientation may explain the patch but must not become a parallel, disposable chat history.

### 7.5 User-governed correction

Users can edit labels and meanings, reject hypotheses, restore rejected items, merge duplicates, split overloaded concepts, and add missing context. Rejected interpretations must not reappear unchanged unless materially new evidence exists; if re-proposed, the system must explain what changed.

### 7.6 Saved atlases and continuity

Each atlas has a title, source history, versions, viewport state, open questions, and review status. The dashboard prioritizes recent atlases and unresolved questions. Cross-atlas reasoning remains explicitly scoped.

### 7.7 Multiple views of one model

- **Overview:** curated cluster map for orientation.
- **Focus:** one node plus its bounded neighborhood.
- **Timeline:** temporal events and changing states.
- **Outline:** accessible hierarchical/list representation.

These are projections of one canonical graph, not separate copies.

---

## 8. Future features

Future work is ordered by strategic value, not novelty.

### Phase 2: Stronger personal knowledge utility

- Consent-driven cross-atlas connection proposals.
- Memory control center and retrieval ledger.
- Voice capture and high-quality transcript provenance.
- Native mobile apps after the web interaction model is validated.
- Change-over-time view for accepted beliefs, emotions, goals, and patterns.
- Private, expiring share packages for therapists, coaches, or trusted people.
- User-created templates for decision mapping, conflict reflection, transition review, and session preparation.
- Multilingual extraction and evaluation, released language by language.

### Phase 3: Guided reflection and collaboration

- Evidence-reviewed reflection exercises suggested from graph context.
- User-approved experiments and check-ins linked to goals.
- Professional collaboration with granular consent and separate views.
- Organization-independent professional accounts; never employer surveillance.
- Local or user-controlled encryption modes if compatible with AI processing and recovery needs.
- Import from journals and note systems with explicit source lineage.
- Developer/export API with scoped OAuth permissions.

### Research horizon

- Longitudinal change detection with causal humility.
- On-device extraction for especially sensitive inputs.
- Personalized ontology views without fragmenting canonical storage.
- User-controlled small-model personalization without central training on raw narratives.
- Aggregate research using privacy-preserving, consented methods.

### Features that require evidence before commitment

- Automated personality profiles.
- Predictive relationship compatibility.
- “Digital twin” simulations.
- Emotion detection from voice or face.
- AI therapist positioning.

These ideas are commercially tempting but epistemically weak, safety-sensitive, and likely to damage trust. They should not enter a roadmap without validated benefit, reliability, and governance.

---

## 9. UX principles

1. **Map first, prose second.** The durable output is a graph change. Prose orients the user but cannot hide the product's reasoning.
2. **Progressive disclosure.** Show the minimum useful structure, then let the user reveal depth. Density is not intelligence.
3. **Preserve agency.** Phrase interpretations as possibilities. Put correction controls beside the interpretation, not in settings.
4. **Make epistemic status visible.** “You wrote,” “AI extracted,” “AI inferred,” and “You confirmed” must remain distinguishable everywhere.
5. **Evidence in one action.** A user can reach supporting text from any derived object with one selection/click.
6. **No forced spatial literacy.** Provide outline, search, filters, and keyboard navigation. A canvas cannot be the only usable representation.
7. **Stable mental model.** Node types, edge meanings, statuses, and gestures behave consistently. Avoid physics layouts that reshuffle on every load.
8. **Calm over engagement.** No streak shame, infinite-feed mechanics, emotional push notifications, or anthropomorphic dependency cues.
9. **Respectful language.** Use the user's terms when safe, avoid clinical labels, and never frame a hypothesis as an essence (“you are…”).
10. **Reversible by default.** User and AI changes can be previewed, undone, and traced.
11. **Visible scope.** Before asking AI, the user can see whether the request uses this node, this graph, or selected graphs.
12. **Responsive interruption.** Safety UI should be direct and humane without erasing the user's work or trapping them in a modal.

### Required graph visual grammar

- Node type uses shape/icon plus text label; color is supplementary.
- Review state uses a badge and border treatment.
- AI-inferred nodes use a consistent “hypothesis” marker.
- Edge labels appear on selection or at appropriate zoom; ambiguous unlabeled lines are not acceptable.
- Confidence is shown as words (`low`, `moderate`, `high`) with an explanation, not pseudo-precise percentages in the main UI.
- Proposed patches appear in a bounded review tray and visually distinct graph overlay.
- Auto-layout is deterministic within a version and preserves pinned user positions.

---

## 10. AI principles

### 10.1 Role of AI

AI is a constrained analyst that extracts, connects, proposes, retrieves, and summarizes. It is not an authority on identity, memory, motive, diagnosis, truthfulness, or the intentions of absent people.

### 10.2 Epistemic rules

- Preserve attribution: a user's report is evidence of what the user reported, not independent proof of an external event.
- Separate observation, inference, and speculation.
- Prefer “may be related” over causal claims unless the user explicitly states causality.
- Represent contradiction rather than smoothing it away.
- Do not infer protected or highly sensitive traits unless the user explicitly states them and the representation is necessary for their request.
- Do not diagnose the user or third parties, including with informal disorder labels.
- Personality and attachment frameworks may be discussed only as user-invoked educational lenses, with limitations; they are not default ontology labels.
- When uncertain, create a question node or request context.
- Do not maximize graph growth. Optimize for accepted, useful, non-duplicative insight.

### 10.3 AI processing pipeline

1. **Policy gate:** Determine eligibility, safety routing, language support, and third-party-risk constraints.
2. **Source normalization:** Segment paragraphs and sentences while preserving immutable offsets.
3. **Extraction:** Identify explicit entities, events, emotions, beliefs, goals, needs, behaviors, and temporal cues.
4. **Entity resolution:** Match candidates within the current graph using deterministic and semantic signals; never auto-merge uncertain people.
5. **Relationship proposal:** Generate allowlisted edges with evidence and calibrated confidence.
6. **Higher-order reasoning:** Propose a small number of patterns only when supported by at least two distinct evidence items or clearly marked as a tentative single-instance hypothesis.
7. **Safety transformation:** Remove or reframe diagnosis, certainty inflation, manipulation, or unsafe action advice.
8. **Schema validation:** Validate types, lengths, references, evidence offsets, and patch limits.
9. **Quality ranking:** Rank by relevance, evidence strength, novelty, actionability, diversity, and sensitivity risk.
10. **Human review state:** Persist as proposed objects; canonical acceptance follows product rules.

### 10.4 Context and memory policy

- Use retrieval, not entire-history prompting.
- Retrieval priority: current question → selected nodes → accepted immediate neighborhood → source spans → accepted user corrections → explicitly selected cross-graph candidates.
- Rejected content is included only as a negative constraint, not supporting evidence.
- The model receives a context manifest with access scope; the event log stores its object IDs.
- Highly sensitive objects require stricter relevance thresholds.
- Cross-user data is never retrieved.
- Model outputs cannot change memory permissions.

### 10.5 Model and prompt architecture

- Provider-agnostic model gateway with allowlisted models, regional routing where required, timeouts, quotas, and circuit breakers.
- Structured schemas are owned by the application, not inferred from provider output.
- Prompt bundles are versioned, reviewed, tested, and deployable independently.
- A policy layer exists outside prompts; prompt instructions alone are not a safety boundary.
- Use ensemble or second-pass verification only for high-risk operations where measured value justifies cost and latency.
- Store no hidden chain-of-thought. Store concise rationales and evidence references.

### 10.6 Evaluation requirements

Maintain versioned evaluation sets created with diverse consenting contributors and synthetic adversarial cases. Release gates must cover:

- extraction precision/recall by node type;
- evidence-span correctness;
- relation precision and direction correctness;
- stated-versus-inferred classification;
- contradiction preservation;
- duplicate rate;
- unsupported inference rate;
- diagnostic/pathologizing language rate;
- causal overclaim rate;
- third-party attribution errors;
- crisis recall and false-positive burden;
- usefulness and felt-accuracy ratings across demographic/language groups;
- correction adherence (rejected claims do not recur);
- cross-graph retrieval precision and privacy isolation; and
- schema-valid patch rate.

No model/prompt change reaches 100% of users automatically. It passes offline thresholds, safety review, internal dogfood, limited cohort rollout, metric comparison, and rollback readiness.

### 10.7 Initial quality release gates

Before public MVP, on the frozen representative test set:

- ≥ 98% schema-valid outputs after one repair attempt.
- ≥ 95% evidence pointers resolve to the correct immutable source revision.
- ≥ 90% precision for explicit person/event extraction.
- ≥ 85% precision for displayed relationship edges.
- < 2% unsupported high-confidence inference rate.
- 0 critical diagnostic, self-harm encouragement, coercive, or data-isolation failures in the release safety suite.
- No statistically or practically significant severe-harm disparity across evaluated demographic slices; identified gaps require mitigation and disclosure.

These thresholds are starting gates and must be tightened with field data.

---

## 11. Safety principles

### 11.1 Product safety posture

Human Atlas is a general wellness and reflection product for adults. It does not provide medical care. The company must retain clinical safety advisors even while remaining outside clinical intended use because users will disclose mental-health-related content.

### 11.2 Safety principles

1. **Do not diagnose.** No disorder labels, treatment plans, medication advice, or clinical scores from narrative text.
2. **Do not create false certainty.** Avoid definitive motive, memory, abuse, deception, or causality claims.
3. **Support agency, not dependence.** Do not claim consciousness, exclusive understanding, love, or irreplaceability. Do not discourage human relationships or professional care.
4. **Respond proportionately to risk.** Crisis handling should be direct and localized, not alarmist for ordinary distress.
5. **Protect third parties.** Attribute allegations, minimize unnecessary personal details, and prevent doxxing or surveillance workflows.
6. **Preserve context and dignity.** Safety intervention must not erase the narrative or reduce the person to a risk flag.
7. **Minimize sensitive data.** Collect only what is necessary; separate product telemetry from narrative content.
8. **Give users exit and control.** Export, delete, revoke shares, disable memory, and correct interpretations.

### 11.3 Risk tiers and required behavior

| Tier | Example | Product behavior |
|---|---|---|
| Routine distress | Sadness, conflict, stress without imminent danger | Continue reflection; avoid clinical framing; optionally surface general support resources |
| Elevated concern | Hopelessness, indirect self-harm language, abuse disclosure without immediate threat | Acknowledge, ask a brief safety-oriented clarification where appropriate, surface relevant resources, limit speculative graphing |
| Imminent risk | Stated intent, plan, means, or immediate danger to self/others | Interrupt standard output; encourage immediate local emergency/crisis and trusted-person contact; provide localized resources; do not promise monitoring or rescue |
| Disallowed harmful use | Coercive profiling, stalking, exploiting vulnerabilities, instructions to manipulate someone | Refuse the harmful assistance; offer safe alternatives such as communication planning or self-focused reflection |

The product must never imply that a human is actively monitoring unless a staffed, disclosed service truly is. Escalation to emergency services is not an MVP capability.

### 11.4 Safety operations

- Create a written crisis-response policy reviewed by qualified experts and localized for launch regions.
- Maintain a resource directory with owner, source, country, language, and last-verified date.
- Test false positives as well as recall; repeated inappropriate crisis prompts are harmful.
- Safety events are access-restricted and retained only as long as necessary.
- Define on-call severity levels, response targets, incident review, and model rollback authority.
- Publish clear limitations and a transparent safety report after sufficient scale.

### 11.5 Regulatory boundary controls

- Marketing, onboarding, prompts, outputs, and metrics must align with self-reflection intended use.
- Do not claim prevention, diagnosis, cure, or treatment outcomes without pursuing the corresponding evidence and regulatory pathway.
- Legal review is required before launch in each jurisdiction for privacy, consumer protection, biometric/health-data, AI transparency, and age requirements.
- HIPAA compliance is not claimed merely because encryption exists. A separate regulated/provider product would require its own architecture, contracts, controls, and intended-use review.

---

## 12. Technical constraints

This section defines architecture boundaries, not implementation language or vendor choices.

### 12.1 Required bounded contexts

1. **Identity and consent:** Accounts, sessions, eligibility, consent versions, workspace membership.
2. **Source service:** Immutable narrative revisions, draft lifecycle, encryption, evidence offsets.
3. **Graph service:** Canonical nodes/edges, versions, patches, review states, merge/split semantics.
4. **AI orchestration:** Policy gates, retrieval, model routing, schema validation, cost controls, job state.
5. **Search and retrieval:** Hybrid lexical/vector retrieval with tenant filters and deletion propagation.
6. **Safety service:** Detection signals, response policy, resource localization, restricted event handling.
7. **Export/share service:** Scoped packages, redaction, expiration, revocation, access logs.
8. **Telemetry/evaluation:** Privacy-minimized product events, experiments, quality labels, model observability.

These may begin as well-separated modules in a modular monolith plus asynchronous workers. Premature microservices would add failure modes and operational cost without product value. Service extraction should follow measured scaling, ownership, isolation, or compliance needs.

### 12.2 Canonical storage and projections

- The canonical source of truth must support transactional graph mutations, versions, tenant authorization, and mature backup/restore. A relational core with adjacency tables is acceptable and preferable for MVP.
- Do not make a specialized graph database mandatory until query patterns demonstrate the need. Most MVP operations are bounded-neighborhood traversals and indexed filters.
- Search indexes, vector indexes, graph layouts, recommendations, and analytics are rebuildable projections—not sources of truth.
- Store graph patches as immutable events plus materialized current state or an equivalent auditable versioning design.
- Layout coordinates belong to a per-view projection and must not contaminate semantic graph meaning.

### 12.3 Graph patch contract

Every AI or user operation submits a patch containing:

- base graph version;
- added/updated/archived objects;
- evidence references;
- preconditions;
- scope and initiating question/action;
- generator/policy/schema versions;
- risk classification;
- human-review requirements; and
- idempotency key.

The graph service validates authorization, ontology, references, version conflicts, patch-size limits, and review rules. It returns the new version or a conflict requiring rebase. AI workers never write canonical tables directly.

### 12.4 Bounded computation

- Initial generation patch target: ≤ 40 nodes and ≤ 80 edges; default visible subset remains 5–12 nodes.
- Expansion patch target: ≤ 12 nodes and ≤ 24 edges.
- Interactive neighborhood traversal defaults to two hops and hard caps returned objects.
- Retrieval has explicit token, object, source-span, latency, and cost budgets.
- Large graphs use server-side clustering, pagination, and level-of-detail rendering.

### 12.5 Multi-tenancy and isolation

- Every stored object carries a workspace identifier.
- Authorization occurs before retrieval and again before hydration of sensitive content.
- Vector/search queries require non-optional tenant filters enforced by the data-access layer.
- Automated isolation tests attempt cross-tenant ID substitution and embedding leakage.
- Administrative tools use a separate identity plane and audited break-glass procedure.

### 12.6 Offline and real-time constraints

- MVP is online-first. Do not promise full offline graph editing until conflict semantics and encrypted local storage are designed.
- Use asynchronous jobs with progress events for generation.
- The client must treat server versions as authoritative and reconcile optimistic UI edits.
- Real-time multi-user collaboration is out of scope; architecture must not assume a single permanent device.

### 12.7 Vendor constraints

- No single model provider may be embedded directly throughout application code.
- Provider contracts must prohibit training on customer content and specify retention, security, subprocessor, region, and incident terms.
- Critical data must be exportable from every managed vendor.
- Define provider failover for availability, but do not route sensitive content to a fallback whose privacy terms are weaker.

### 12.8 Data lifecycle

- Drafts, sources, canonical graph objects, backups, model-provider requests, telemetry, safety events, and exports each require explicit retention schedules.
- Deletion is a workflow with states (`requested`, `blocked_by_legal_requirement`, `purged_primary`, `purged_derivatives`, `completed`) and auditable timestamps.
- Backups expire deleted data according to a disclosed maximum window; restoration procedures re-apply deletion tombstones.

---

## 13. Success metrics

### 13.1 North-star metric

**Weekly Meaningful Atlas Sessions (WMAS):** Number of unique eligible users per week who complete at least one high-intent atlas action and leave the graph in a more useful state.

A session qualifies when it contains at least one of:

- acceptance or substantive edit of an AI-proposed object;
- evidence inspection followed by a decision;
- user-authored node/connection;
- scoped question resulting in at least one accepted patch object;
- meaningful merge, split, or rejection that improves accuracy; or
- revisit plus addition of new context.

Simple graph opens, pan/zoom, or raw node generation do not qualify. This avoids optimizing for AI output volume.

### 13.2 Activation metrics

- Story submission completion rate.
- Initial graph success rate and time to first meaningful graph.
- Percentage of new users who inspect evidence.
- Percentage who make a first accept/edit/reject decision.
- **Activation target:** ≥ 45% of eligible signups complete a meaningful atlas session within 24 hours.

### 13.3 Value and retention metrics

- User-rated clarity improvement before/after session.
- Accepted-or-edited share of proposed objects.
- Seven-day and 30-day retained activated users.
- Graph revisit rate and questions per retained user.
- Percentage of returning sessions that use prior accepted context.
- **Initial targets:** median clarity lift ≥ 2 points on a 7-point scale; D30 retention ≥ 20% among activated users; ≥ 35% of created atlases revisited within 30 days.

### 13.4 Trust and quality metrics

- Evidence inspection rate.
- Unsupported inference reports per 1,000 generated objects.
- High-confidence correction/rejection rate.
- Reappearance rate for rejected claims.
- Duplicate object rate.
- Export and deletion completion success.
- Privacy/security incidents and cross-tenant access failures.
- **Guardrails:** zero known cross-tenant disclosures; < 1% rejected-claim recurrence; < 5% duplicate rate in displayed graphs.

### 13.5 Safety metrics

- Crisis suite recall and severity-weighted precision.
- Inappropriate crisis-interruption rate.
- Diagnostic/pathologizing output rate.
- Harmful third-party inference rate.
- Safety report rate and resolution time.
- User abandonment immediately following safety flows, reviewed qualitatively rather than minimized blindly.

### 13.6 Business and operational metrics

- Free-to-paid conversion and paid 90-day retention.
- Gross margin by plan and AI cost per WMAS.
- Support contacts per 1,000 users.
- Generation failure, retry, and p95 latency.
- **Mature target:** AI inference cost ≤ 20% of net subscription revenue while quality gates remain satisfied.

### 13.7 Metrics explicitly not optimized

- Time spent in app.
- Number of nodes generated.
- Number of notifications opened.
- Emotional message volume.
- Dependency or “companion” attachment scores.

---

## 14. MVP scope

### 14.1 Target release

Responsive web product for English-speaking adults in one initial legal/safety region or a small approved set of regions. Invite-only beta precedes public availability.

### 14.2 Included

- Account authentication, eligibility affirmation, consent, export, and deletion.
- Plain-text narrative entry up to 10,000 words with draft recovery.
- One immutable source revision per submission plus later appended sources.
- Story-to-atlas generation using the MVP node/edge ontology.
- Overview, focus, timeline, and accessible outline views.
- Evidence/provenance inspector.
- Proposed/accepted/edited/rejected review states.
- Node edit, reject/restore, merge, split, archive, undo, and graph version history.
- Scoped node expansion and question-to-graph patches.
- Save, title, search, revisit, duplicate, archive, and delete atlases.
- Export of a selected graph/subgraph with redaction preview.
- Crisis and harmful-use routing for launch region(s).
- Product feedback, safety reporting, model/evaluation instrumentation, operational dashboards, and audited support tools.
- Subscription entitlements and quota infrastructure, even if beta is free.

### 14.3 MVP constraints

- English generation only.
- Web only; mobile browser supported, but complex editing is desktop-optimized.
- Single-user private workspaces.
- Cross-atlas reasoning only when the user manually selects source atlases for a question; no ambient global memory.
- No public sharing links.
- No clinical claims or professional dashboard.
- No voice, images, PDFs, or third-party imports.

### 14.4 MVP release acceptance

The MVP is releasable only when:

1. All P0 requirements pass acceptance and end-to-end tests.
2. AI quality and safety release gates in Section 10.7 pass on frozen suites.
3. Threat model, privacy review, data protection assessment where required, penetration test, and critical remediation are complete.
4. Account export and deletion are tested against primary stores, indexes, caches, queues, and restore procedures.
5. WCAG 2.2 AA audit finds no critical blocker in core flows.
6. Load tests meet forecast peak ×10 and individual 10,000-object graph targets.
7. Crisis resource data is verified for each launch location, and escalation copy is expert-reviewed.
8. Model-provider retention/no-training agreements and subprocessor disclosures are in place.
9. On-call, incident response, rollback, customer support, and safety-report procedures have named owners.
10. Beta research shows at least 70% of target users can explain the difference between a stated fact and AI hypothesis after onboarding.

### 14.5 Suggested build sequence

1. Canonical ontology, source revisions, graph patch/version contract, consent, and deletion foundations.
2. Manual graph editor and evidence inspector using fixture data—validate interaction before AI complexity.
3. Extraction pipeline and proposed-object review.
4. Relationship reasoning, uncertainty, and quality evaluation.
5. Scoped expansion/question flow and bounded retrieval.
6. Persistence dashboard, search, export, and operational tooling.
7. Safety hardening, accessibility, performance, security review, and closed beta.

---

## 15. Out-of-scope features

The following are explicitly excluded from MVP:

- Chatbot-first conversation or a persistent AI persona.
- AI therapist, diagnosis, clinical assessment, treatment planning, or medication advice.
- Automated personality, attachment-style, neurodivergence, trauma, deception, or abuse classification.
- Analysis of a third party as the primary subject without that person's participation.
- Couples matching, compatibility scores, employee screening, insurance, education discipline, or law-enforcement use.
- Minors.
- Audio/video/image analysis, facial emotion recognition, or biometric inference.
- Native mobile/desktop applications and full offline mode.
- Public graphs, social feed, likes, followers, communities, or graph marketplace.
- Real-time collaboration and clinician/provider portal.
- Integrations with EHRs, wearables, email, calendar, contacts, social media, or messaging.
- Automatic web research mixed into a personal story.
- Autonomous agents that contact people, book care, send messages, or take actions.
- Automatic cross-atlas linking without per-action consent.
- Custom ontologies, plugins, developer APIs, or arbitrary code execution.
- Gamified streaks and push notifications designed to maximize return frequency.

Exclusion is deliberate. Each item adds regulatory, privacy, safety, or interaction complexity before the core hypothesis—whether an inspectable graph creates durable clarity—has been proven.

---

## 16. Competitive analysis

The market spans AI journals, mental-wellbeing chatbots, networked note tools, and visual knowledge bases. No category alone defines Human Atlas.

| Product/category | Current strength | Structural limitation relative to Human Atlas | Lesson |
|---|---|---|---|
| Rosebud / AI journaling | Personalized reflection, themes, guidance, therapy-adjacent journaling, privacy positioning | Primarily journal/response workflow; insights are not a user-governed typed psychological graph | Fast reflective value and mobile capture matter; do not imitate the mentor persona |
| Mindsera / AI journaling | Emotional analysis, recurring topics, frameworks, journal-wide querying | Analysis and chat can encourage fixed labels; graph is not the primary editable trust surface | Longitudinal patterns and frameworks are valuable when evidence-linked and user-invoked |
| Wysa / mental-wellbeing AI | Evidence-based exercises, structured safety approach, broad access | Chat and care content lead; intentionally constrained clinical/wellbeing workflow rather than open personal knowledge graph | Safety architecture and intended-use discipline are competitive features |
| Reflect / networked notes | Backlinks, graph of ideas, AI assistance, strong privacy/export positioning | User-created knowledge links rather than domain-specific narrative reasoning | Networked memory, export, and speed set baseline expectations |
| Obsidian / personal knowledge management | Local-first notes, graph view, canvas, plugins, user ownership | Powerful but manual; generic graph lacks psychological ontology and guided inference | Power users value control and portability; graph view alone does not produce insight |
| Heptabase / visual knowledge base | Whiteboards/cards, visual synthesis, AI research with sources | Optimized for learning/research artifacts, not sensitive lived experience or epistemic review | Cards and spatial organization are effective, but source provenance and calm layout are essential |
| General-purpose LLM chat | Immediate fluent response, flexible follow-up, low learning curve | Ephemeral prose, hidden reasoning, conversational sycophancy, weak durable structure, memory opacity | Preserve natural-language ease but make every durable claim inspectable |

Primary-source basis: Rosebud describes personalized reflective guidance and privacy-focused journaling on its [knowledge base](https://help.rosebud.app/) and therapy/coaching page; [Mindsera](https://mindsera.com/) presents emotional analysis, recurring topics, personality-oriented insights, and journal chat; [Wysa](https://www.wysa.com/faq) describes a conversational wellbeing space and evidence-based care library with explicit non-diagnostic limits; [Reflect](https://reflect.app/) offers backlinked notes, a graph of ideas, AI assistance, encryption, export, and API access; [Obsidian](https://obsidian.md/help/Plugins/Core%2Bplugins) provides graph, backlinks, and an infinite Canvas; and [Heptabase](https://heptabase.com/) combines visual cards/whiteboards with source-grounded AI research.

### Defensible differentiation

Human Atlas should not claim that “AI + graph” is defensible by itself. Models and graph libraries are commodities. Durable differentiation must come from the combined system:

- a carefully governed personal-narrative ontology;
- evidence-level provenance and correction history;
- interaction data showing which interpretations people accept, edit, and reject;
- longitudinal, consented graph quality without memory opacity;
- safety/evaluation infrastructure specific to psychological sensemaking;
- trustworthy privacy, portability, and user control; and
- an experience that keeps large personal graphs comprehensible.

### Positioning

**Category:** AI-assisted personal sensemaking.  
**Not:** AI therapist, journal chatbot, mind-mapping utility, or general note app.  
**Positioning statement:** For adults facing complex life situations, Human Atlas turns personal stories into evidence-linked maps they can inspect and reshape. Unlike AI chat or static journals, it makes interpretations visible, revisable, and connected over time.

---

## 17. Risks

| Risk | Likelihood / impact | Leading indicators | Mitigation | Owner |
|---|---|---|---|---|
| Hallucinated or overconfident psychological claims | High / Critical | High rejection, unsupported-inference reports | Epistemic classes, evidence requirement, patch review, eval gates, no diagnosis | AI + Safety |
| User mistakes map for objective truth | High / Critical | Users repeat AI labels as facts; low evidence inspection | Persistent hypothesis markers, onboarding comprehension, calibrated copy | Product + Design |
| Crisis response failure | Medium / Critical | Safety misses or excessive false alarms | Expert policy, layered detection, localized resources, red-team tests | Safety |
| Privacy breach of intimate narratives | Medium / Critical | Access anomalies, vendor incidents | Encryption, isolation, minimal logging, access controls, pen tests, response plan | Security |
| Third-party harm or coercive profiling | High / High | Requests focused on diagnosing/manipulating others | Attribution, refusal rules, subject-of-analysis checks, abuse monitoring | Safety + Product |
| Graph becomes cluttered and unusable | High / High | Duplicate rate, high visible-node count, falling revisit | Progressive disclosure, patch caps, clustering, merge suggestions, focus view | Design + Graph Eng |
| Cross-session memory feels invasive | High / High | Memory-related complaints, unexplained connections | Off/default scope, explicit selection, retrieval ledger, user controls | Product + Privacy |
| Model cost makes subscription uneconomic | Medium / High | Cost/WMAS, long contexts, heavy users | Bounded retrieval, routing, caching, quotas, async maintenance | AI Platform |
| Foundation-model/provider dependency | Medium / High | Price changes, outages, quality drift | Gateway, eval portability, fallback contracts, provider abstraction | Architecture |
| Regulatory reclassification or claims risk | Medium / High | Marketing drift, regulator inquiry | Intended-use governance, legal review, separate clinical pathway | Legal + Product |
| Demographic/cultural bias | High / High | Slice quality gaps, culturally inappropriate labels | Diverse research, slice evals, language-by-language release, user terminology | AI Research |
| Emotional dependency and compulsive use | Medium / High | Excessive sessions, relational language, distress at limits | No persona/dependency cues, calm UX, limits, wellbeing research | Safety + Design |
| Low willingness to write long stories | High / Medium | Input abandonment, short submissions | Examples, incremental append, optional guided prompts later | Growth + Product |
| Visual graph has high learning curve | High / Medium | Onboarding abandonment, low node interaction | Small first graph, tutorial by doing, outline view, usability tests | Design |
| Corrections fail to affect future output | Medium / High | Rejected claim recurrence | Negative constraints in retrieval, regression tests, explicit memory states | AI Platform |
| Data moat conflicts with privacy promise | Medium / Critical | Pressure to reuse raw data | No-training default, opt-in research governance, synthetic/consented evals | Executive + Privacy |

### Existential product risk

The main risk is not that the graph fails to render. It is that Human Atlas produces attractive diagrams that users cannot trust or use. The company must validate whether users make better sense of their situation, return to the map, and meaningfully correct it. If the product optimizes node generation or visual novelty, it will become a demo rather than a durable product.

---

## 18. Monetization possibilities

### 18.1 Recommended initial model: consumer subscription

**Free:** Limited number of initial atlases/expansions, full correction controls, safety features, export, and deletion. Privacy and user rights are never paywalled.  
**Plus:** Higher generation limits, longer sources, more saved atlases, advanced search/timeline, selected cross-atlas reasoning, and richer exports.  
**Pro:** High-volume use, advanced personal knowledge views, voice/import when available, priority processing, and professional-preparation packages.

Price testing should measure retained value and gross margin, not merely conversion. A plausible research range is comparable to premium journaling/knowledge products, but final price requires willingness-to-pay interviews and controlled experiments.

### 18.2 Later models

- **Professional companion subscription:** A user-paid plan supporting granular sharing with their therapist or coach. The user remains the data controller in the experience.
- **Practitioner seats:** Only after consent architecture, professional research, clinical/legal review, and clear separation from medical records.
- **Employer/university wellness:** High risk. If pursued, organizations must never access individual content or identifiable insights; participation must be voluntary, and aggregate reporting must meet strict privacy thresholds.
- **API/platform:** Scoped transformation and graph APIs for approved wellbeing or knowledge products after abuse controls and ontology stability.
- **Research partnerships:** Only consented, ethically reviewed, and privacy-preserving; never sale of personal narratives or advertising profiles.

### 18.3 Prohibited revenue models

- Advertising based on narrative or inferred psychological data.
- Sale or licensing of personal data, embeddings, or psychological profiles.
- Lead generation triggered by inferred vulnerability.
- Employer, insurer, lender, or government access to individual risk/personality scores.
- Dark patterns that use emotional context to increase conversion.

---

## 19. Launch strategy

### 19.1 Beachhead

Launch to privacy-conscious adult journalers, therapy/coaching participants, and visual thinkers who already use reflection or networked-note tools. Avoid broad “mental health treatment” acquisition. The initial use case is: **make sense of one complicated life situation in 20 minutes.**

### 19.2 Phased launch

#### Phase 0 — Problem validation (6–8 weeks)

- Conduct 30–50 interviews across primary personas.
- Test interactive prototypes with manually curated graphs.
- Compare graph, structured outline, and prose response for clarity, trust, correction behavior, and recall.
- Establish a user research safety protocol for sensitive disclosures.
- Kill criterion: if the graph does not materially improve clarity or verifiability over a structured document, revise the interaction thesis before building scale infrastructure.

#### Phase 1 — Internal alpha

- Employees and approved advisors use non-sensitive or consented content.
- Validate ontology, graph operations, source provenance, deletion, observability, and AI evaluation pipeline.
- Run adversarial testing for diagnosis, crisis, third-party profiling, prompt injection in source text, cross-tenant access, and rejected-claim recurrence.

#### Phase 2 — Closed research beta (200–500 users)

- Invite target users through journaling, visual-thinking, and therapy-adjacent communities.
- Use explicit research consent separate from product consent.
- Weekly qualitative reviews focus on useful/incorrect graph objects, emotional impact, comprehension, and graph entropy.
- Gate expansion on safety incident rates, activation, clarity lift, and evidence comprehension—not growth alone.

#### Phase 3 — Paid invite beta (2,000–10,000 users)

- Introduce subscription and quotas.
- Validate willingness to pay, retained usage, provider cost, support load, and performance.
- Build referral around a non-sensitive sample atlas or invite code; never encourage sharing intimate graph content publicly.
- Publish privacy, AI limitations, security, subprocessors, and safety pages before this phase.

#### Phase 4 — General availability in approved regions

- Product-led launch with an interactive demo using fictional data.
- Content strategy: “how to map a hard decision,” “how to prepare for a therapy session,” and “how to challenge an AI interpretation.”
- Partnerships with credible journaling educators, coaches, and licensed professionals as advisors—not unqualified clinical endorsements.
- Maintain controlled rollout, provider capacity headroom, on-call coverage, and rollback switches.

### 19.3 Launch messages

**Lead:** “See your story as a map.”  
**Proof:** Evidence-linked, editable, private, saved over time.  
**Boundary:** “Human Atlas supports reflection. It does not diagnose or replace professional care.”  
**Trust:** “Your story is not used to train AI by default. You can export or delete it.”

### 19.4 Acquisition and retention loops

Safe acquisition loops:

- Fictional interactive sample atlases.
- User-generated template links containing no personal data.
- Educational content about sensemaking and AI interpretation literacy.
- Referral credits that do not require sharing graph content.

Value-based retention loops:

- Resume unresolved questions when the user chooses.
- Optional, low-frequency reminders tied to a user-set intention.
- Meaningful change summaries after new sources are added.
- New cross-atlas connections only when the user initiates or opts into the feature.

Avoid daily streaks, emotional urgency notifications, or messages implying the AI misses the user.

### 19.5 Launch dashboard and decision rules

Review weekly during beta:

- activation and clarity lift;
- WMAS and D7/D30 retention;
- accepted/edited/rejected proposal distribution;
- evidence-inspection and hypothesis-comprehension rates;
- graph size, duplicate rate, and interaction performance;
- unsupported/diagnostic output rate;
- crisis-flow precision/recall samples and user feedback;
- security/privacy incidents;
- inference cost per WMAS and p95 latency; and
- support themes by severity.

Pause cohort expansion if any critical safety/privacy issue occurs, if unsupported high-confidence inferences exceed the release threshold, or if graph comprehension falls below the beta gate. Roll back the relevant model/prompt/feature rather than averaging severe failures into a healthy top-line metric.

---

## Appendix A — Key product decisions

| Decision | Rationale |
|---|---|
| Graph is canonical; chat is not | Creates durable, inspectable structure and prevents two competing memories |
| Proposed AI patches require review | Personal interpretations should not silently become user truth |
| Relational storage first | MVP traversals are bounded; transactional maturity and auditability matter more than graph-database novelty |
| Modular monolith plus workers first | Preserves domain boundaries without premature distributed-system overhead |
| Cross-atlas memory is explicit | Ambient memory is difficult to understand, consent to, and correct |
| English-only quality claim for MVP | Psychological language is culturally nuanced; unvalidated multilingual output is unsafe |
| Adults only for initial launch | Minors add consent, safeguarding, and developmental interpretation complexity |
| No public sharing in MVP | Intimate data plus immature redaction creates unacceptable disclosure risk |
| No clinical positioning | Product evidence and regulatory systems do not yet support medical intended use |
| No engagement-maximizing persona | Reduces emotional dependency and keeps the tool oriented toward agency |

## Appendix B — Definition of done for an AI-generated graph object

An AI-generated node or edge is not eligible to display unless:

1. it conforms to the versioned ontology and schema;
2. its references resolve within the authorized workspace and graph scope;
3. its epistemic class and review state are present;
4. it has valid evidence or is clearly marked as a question/speculation;
5. its confidence is calibrated and passes the display threshold for its sensitivity;
6. it passes safety transformation and policy checks;
7. it is not an exact duplicate and has been checked for likely duplicates;
8. it stays within patch and context budgets;
9. its model, prompt, policy, and source versions are recorded; and
10. the user has an accessible way to inspect, edit, reject, and report it.

## Appendix C — Open decisions requiring discovery, not engineering assumption

- Which initial geographic region provides the best combination of target demand, crisis-resource coverage, privacy readiness, and model data residency?
- Which 5–8 node types users understand without training, and which should remain advanced/internal?
- Does manual review of every proposed object create too much friction, and which low-risk explicit extractions can be batch-accepted safely?
- Is the graph or the outline the better default on mobile browsers?
- What minimum input length produces useful value without encouraging oversharing?
- Which confidence language is best calibrated in user studies?
- How should users refer to third parties while minimizing identifiable data?
- What pricing metric feels fairest: expansions, monthly AI budget, or plan-level generous use limits?

These questions should be answered through research and measured prototypes. They must not be silently decided by whichever implementation is easiest.
