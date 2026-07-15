# Human Atlas — Principal Engineer Technical Due Diligence

**Review posture:** Investor-grade technical and product-risk assessment  
**Date:** 11 July 2026  
**Scope reviewed:** PRD, reasoning engine, software architecture, database design, schemas, AI services, prompt library, ontology, frontend UX, security/privacy posture, scalability targets, and operational model

---

## 1. Executive conclusion

Human Atlas has a credible product insight: personal AI should produce a durable, evidence-linked, user-correctable structure rather than an ephemeral chatbot answer. The system is strongest where it treats AI output as proposed graph patches, separates source from inference, preserves contradictions, and makes user correction part of the model.

The current design is not yet implementation-ready or investment-ready as a scaled product plan.

It is over-specified in the wrong places and under-proven in the most important ones:

- The architecture assumes millions of users and billions of nodes before proving that ordinary users prefer a graph to a well-designed structured reflection.
- The 500-concept ontology creates an appearance of scientific authority without concept-level evidence review, cultural validation, or clinical governance.
- The AI pipeline is decomposed into too many logical model services, producing excessive latency, cost, failure surface, and compounding hallucination risk.
- Numerical confidence is more likely to communicate precision than genuine calibration.
- The proposed frontend is a powerful expert tool but too complex for the primary consumer persona.
- The database design has sound fundamentals but duplicates branch state, stores expensive full object revisions, and uses workspace-hash partitioning for global worker queues that need the opposite access pattern.
- Privacy posture is thoughtful in prose but still produces multiple plaintext or semantically revealing derivative copies: model requests, search text, embeddings, exports, and support/evaluation surfaces.
- Safety policy cannot be enforced by prompt text and schema validation alone.

### Investment recommendation

**Conditional proceed, milestone-gated.** Fund a focused de-risking phase, not the full architecture.

The investable thesis is:

> Evidence-linked, editable visual reflection may create more durable clarity and trust than AI chat.

The non-investable thesis is:

> A 500-concept psychological ontology plus a multi-service reasoning engine can reliably map human lives at global scale.

The company should not build toward ten billion graph objects until it demonstrates that the graph creates measurable user value, that people understand its epistemic status, and that high-impact errors remain within an acceptable safety envelope.

### Overall risk rating

| Area | Rating | Diligence conclusion |
|---|---|---|
| Product thesis | Yellow/Green | Differentiated and testable, but graph superiority is unproven |
| Core architecture | Yellow | Good boundaries; excessive pre-scaling and service surface |
| Database | Yellow | Strong canonical model; history/branch/queue design needs correction |
| AI reliability | Red | Pipeline compounds uncertainty; calibration and eval data do not yet exist |
| Psychology/scientific validity | Red | Ontology and inferred constructs are not sufficiently governed |
| UX | Yellow/Red | Excellent expert-workspace thinking; too complex for first-use consumers |
| Security | Yellow | Good intent; derivative data and operational access remain high risk |
| Privacy | Red/Yellow | Product category creates exceptional harm; controls are not yet evidenced |
| Scalability | Yellow | Directionally scalable, but targets and some access patterns are unrealistic |
| Operability | Yellow | Strong observability concepts; too many contracts before runtime learning |

---

## 2. What is genuinely strong

The review should preserve these decisions:

1. **Graph patches, not direct AI writes.** This is the correct canonical boundary.
2. **Immutable source revisions and evidence offsets.** Interpretations can be traced to the exact narrative version.
3. **Epistemic separation.** User-stated, extracted, inferred, confirmed, contested, and rejected are meaningfully distinct.
4. **Contradictions are preserved.** The design avoids flattening human inconsistency into a single profile.
5. **Cross-graph access is explicit.** Ambient personal-memory retrieval is correctly rejected.
6. **Workspace-local data placement.** This aligns authorization, deletion, export, and most query patterns.
7. **Relational canonical store.** Bounded graph traversal does not justify a canonical graph database.
8. **Current state plus immutable commits.** Read speed and audit/history both matter.
9. **Chat is a command interface.** The product avoids an anthropomorphic dependency loop.
10. **Accessibility parity through Outline view.** Canvas-only operation would be unacceptable.
11. **No advertising or psychological-data resale.** This must remain a company-level invariant.

These strengths are enough to justify a focused prototype and closed research beta.

---

## 3. Critical findings

### P0-1: The product is architected before its primary interaction hypothesis is proven

The specifications define billion-object storage, regional shards, twenty AI contracts, branching, collaboration, HNSW, a 500-concept ontology, extensive keyboard commands, and dozens of resource types. None answers the decisive question:

> Does a user gain more clarity, trust, recall, and agency from a graph than from a concise evidence-linked outline?

The graph may be the differentiator, but it may also be a high-cognitive-load visualization that performs worse than structured cards for most users. The current documents assume the conclusion.

**Consequence:** High burn and long build time before product-market evidence; sunk-cost pressure will make the team defend graph complexity rather than learn.

**Required change:** Build a controlled comparison among:

- evidence-linked outline;
- curated graph;
- graph plus outline; and
- grounded prose brief.

Measure clarity lift, correction accuracy, delayed recall, evidence inspection, and willingness to return. The graph remains only if it materially beats or complements simpler representations.

### P0-2: The ontology creates false scientific authority

The ontology contains exactly 500 concepts across twenty domains, including attachment patterns, defenses, manipulation, trauma, evolutionary hypotheses, biases, and personality constructs. The manifest correctly calls it a seed, but runtime architecture treats ontology mappings as product objects.

Problems:

- Book and research references are largely domain-level, not evidence graded per concept.
- Several concepts are theory-dependent, culturally variable, contested, clinical-adjacent, or easily weaponized.
- Uniform “25 concepts per domain” is a content-production constraint, not a scientific taxonomy.
- Hierarchy implies cleaner conceptual boundaries than psychology supports.
- A broad ontology increases label attraction: models select an available concept because it exists.
- Warning copy does not prevent users from treating a graph label as a diagnosis or verdict.

Examples of high-risk default concepts include repression, splitting, gaslighting, love bombing, coercive control, complex trauma, trauma trigger, attachment patterns, grit, learned helplessness, costly signaling, jealousy as an evolved response, and defense mechanisms.

**Consequence:** Psychological harm, third-party labeling, reputational damage, regulatory/consumer-protection exposure, and scientific criticism.

**Required change:** Replace one flat ontology with three governed tiers:

| Tier | Runtime behavior | Example content |
|---|---|---|
| Core descriptive | Default extraction; low inference | People, events, time, stated emotions, goals, behaviors, questions |
| Reflective constructs | Opt-in suggestions with evidence and alternatives | Communication patterns, value tensions, repeated context-specific behavior |
| Restricted theoretical/clinical-adjacent | Never default inferred; user-invoked educational lens or safety-only | Attachment, defenses, trauma, manipulation labels, evolutionary explanations |

Launch with roughly 40–80 core descriptive concepts. Every inference-capable concept needs concept-level literature review, evidence grade, cultural limitations, allowed/disallowed use, minimum evidence, counterexamples, and named expert owner.

### P0-3: The AI pipeline compounds hallucination and destroys the latency target

The initial path logically includes Story Parser, Emotion Extractor, Relationship Extractor, Psychology Mapper, Knowledge Linker, Graph Builder, safety checks, confidence calibration, evidence verification, patch validation, and orientation generation. Some can run in parallel, but several are sequential and each consumes outputs from prior models.

Every model boundary creates:

- serialization and network latency;
- token duplication;
- independent schema failures;
- semantic drift;
- retry amplification;
- version compatibility burden;
- harder debugging; and
- correlated hallucinations that appear independently corroborated.

The PRD target of p50 under 12 seconds and p95 under 35 seconds for a 2,500-word initial story is not credible if the full logical pipeline becomes separate model calls, especially under provider contention and safety/retry paths.

**Required change:** Collapse serving into two model calls for initial generation:

1. **Story compiler:** one structured pass for segments, explicit people/events/emotions/goals/beliefs/behaviors, attribution, time, and evidence.
2. **Bounded reasoner:** one optional pass over validated explicit claims for a maximum of two or three hypotheses, alternatives, and contradictions.

Everything else becomes deterministic code or offline evaluation labels:

- Relationship resolution: deterministic candidates + conservative model classification inside compiler.
- Ontology mapping: dictionary/embedding candidates + bounded mapper inside reasoner.
- Knowledge linking: retrieval + deterministic filters; model rerank only on expansion.
- Graph building: deterministic transformation and salience rules.
- Confidence: external calibrator, not model self-assessment.
- Orientation: deterministic template or faithful small-model summary after patch validation.

Logical evaluation components may remain separate, but production serving should not mirror the full conceptual decomposition.

### P0-4: Confidence is precision theater until calibrated data exists

The schemas require a raw 0–1 score and ten components. Prompts ask the model to score its own directness, evidence quality, coverage, attribution, entity resolution, temporal clarity, cross-context support, alternatives, contradictions, and inference depth.

An LLM self-rating is not calibration. A weighted support formula is not probability. Human users will infer numerical authority even if the UI shows bands.

**Consequence:** Overtrust of psychologically meaningful claims; complex evaluation machinery with no reliable ground truth.

**Required change:** Separate three axes:

- **Evidence status:** directly stated, paraphrased, inferred, or unsupported.
- **Support grade:** strong, mixed, limited, or unknown based on deterministic evidence rules and externally calibrated model error.
- **User status:** unreviewed, confirmed-as-my-view, corrected, rejected, or unresolved.

Store internal calibrated probabilities only after building labeled evaluation sets and measuring expected calibration error by claim type. Do not expose raw percentages. Do not require synthetic component values for user-created objects.

### P0-5: Long-term memory can fossilize errors

The system distinguishes user acceptance from evidence confidence, which is good. It still promotes accepted interpretations into durable knowledge and cross-session reasoning. Users often accept a compelling interpretation because it feels resonant, not because it is accurate.

Repeated retrieval gives accepted hypotheses greater presence and can create self-reinforcing identity narratives. An inference supported by two retellings of the same memory can look longitudinal without independent evidence.

**Required change:** Tier memory:

| Memory tier | Contents | Default retrieval |
|---|---|---|
| M0 Source | Immutable user narratives | Only when relevant and authorized |
| M1 Confirmed observation | User-confirmed events, statements, goals, corrections | Yes within graph |
| M2 Interpretation | Accepted hypotheses explicitly marked as interpretations | Only with evidence and alternatives |
| M3 Proposal | Unreviewed AI output | Never as evidence; expire after review window |
| M4 Negative constraint | Scoped rejections/corrections | Yes, only to prevent recurrence |

Interpretations should be periodically revalidated, narrowed, marked historical, or left unresolved. Cross-session retrieval must always display why the prior item was selected.

### P0-6: Privacy risk is existential, not a feature checklist

The architecture encrypts canonical content but creates or anticipates multiple derivatives:

- decrypted model-provider requests;
- source segments;
- protected full-text search documents;
- embeddings that encode intimate semantics;
- AI evaluation samples;
- support/safety review surfaces;
- exports and share packages;
- summaries and memory records;
- prompt context in transient worker memory; and
- backups and disaster-recovery copies.

Application-side encryption does not protect data while the AI and search systems process it. Embeddings are not anonymous. Content-free logging does not eliminate provider logs, crash dumps, queue payload mistakes, or staff tooling exposure.

**Required change before external beta:**

- Complete a formal data-flow inventory and privacy threat model.
- Contract zero-training and minimal-retention model processing.
- Make cross-graph retrieval, evaluation reuse, sharing, and research separate consents.
- Keep raw narrative out of product analytics and session replay.
- Use short-lived decrypted buffers and tenant envelope keys with audited decrypt operations.
- Store only minimal search fragments; isolate search plane credentials and network.
- Treat embeddings as sensitive personal data with the same deletion/access controls as text.
- No public sharing or collaboration in MVP.
- Make support content access user-granted, JIT, time-limited, and audited.
- Independently test deletion across canonical, search, vector, provider, cache, export, and backup workflows.

One serious disclosure could destroy the company.

---

## 4. Architectural flaws

### 4.1 The architecture is logically clean but operationally over-decomposed

The documents recommend a modular monolith, yet define enough services, schemas, queues, workflow states, and ownership boundaries to encourage early microservices. Twenty request/response AI schemas and forty-one AI definitions are costly to version before behavior stabilizes.

**Fix:** Keep four runtime deployables initially:

1. Web/BFF.
2. Transactional core.
3. AI/workflow workers.
4. Search/index workers.

Maintain internal module contracts, but avoid network boundaries until scale or isolation requires them.

### 4.2 Graph schema encourages oversized inline payloads

The canonical JSON Graph permits up to 100,000 inline nodes and 200,000 edges. A valid schema is not necessarily a safe API payload. Clients and model services may accidentally treat the type as transferable whole-graph state.

**Fix:** Split contracts:

- `GraphMetadata` — no objects.
- `GraphProjection` — hard cap, pagination, truncation reason, as-of version.
- `GraphSnapshotManifest` — object-storage artifact metadata.
- `GraphPatch` — bounded changes.

Never expose a public API that can return an unbounded Graph aggregate.

### 4.3 “Strong typing” is undermined by arbitrary payloads

Node `attributes`, patch-operation `payload`, extensions, and several JSONB database columns allow arbitrary structures. Some extension surface is necessary, but type-specific semantics should not depend on unregistered arbitrary JSON.

**Fix:** Use discriminated node payload schemas per node type and discriminated patch operation schemas. Extensions remain non-canonical annotations. The Graph service rejects any extension used to drive authorization, evidence, confidence, or safety.

### 4.4 Prompt policy is treated too close to a security boundary

The prompt library is careful, but repeated instructions such as “do not diagnose” are probabilistic controls. Models will still emit forbidden or overconfident content, especially under adversarial or emotionally charged narratives.

**Fix:** Add deterministic output policy:

- prohibited label taxonomy;
- third-party and protected-trait rules;
- claim/evidence entailment validator;
- pattern minimum-evidence check;
- causal-language filter;
- required alternative/counterexample check;
- high-risk ontology allowlist by operation; and
- fail-closed review requirement.

Use independent red-team evaluation and sampled expert review. Prompts are defense in depth.

### 4.5 Model/provider abstraction may become lowest-common-denominator design

Provider neutrality is useful, but different providers vary in structured output, retention, regional availability, tool boundaries, and calibration. An abstract “logical model alias” can hide task-specific behavior.

**Fix:** Maintain a provider-neutral gateway but qualify each task/provider/model tuple separately. No automatic fallback to a model that lacks equivalent retention, region, safety, and evaluated quality.

### 4.6 Operational queues are mixed into tenant-hash tables

The database partitions `ai_job`, `outbox_event`, and `deletion_tombstone` by workspace, while scheduler/relay queries scan by status/time across all workspaces. That access pattern fans across every hash partition. The same issue applies to global job and deletion work indexes.

**Fix:**

- Use a managed durable queue/workflow engine for scheduling.
- Keep product job records workspace-sharded for user lookup.
- Maintain a separate shard-local dispatch queue partitioned by availability time, not workspace.
- Outbox relays operate per physical database/shard and range partition by occurrence time.
- Deletion orchestration uses a control-plane queue plus workspace-local tombstone.

### 4.7 Branch-specific current state can multiply storage

`node_current` and `edge_current` include branch in the primary key. The design does not specify whether a new branch copies all current objects or reads through to a base branch. Copying large graphs multiplies storage and index cost. Read-through overlays complicate every query.

**Fix:** Do not launch semantic branching with consumer MVP. When introduced:

- main branch owns materialized current state;
- a working branch stores only changed/new/tombstoned object overlays against a base commit;
- branch reads union base snapshot plus bounded overlay;
- long-lived/high-traffic branches can materialize asynchronously;
- merge produces one ordinary main commit and then archives/squashes the overlay.

### 4.8 Full encrypted object snapshots per revision cause severe write amplification

Every node/edge edit stores current row, full encrypted revision state, commit, operation, evidence changes, outbox, audit, search update, embedding update, and potentially knowledge invalidations. At billions of objects with repeated edits, storage and WAL scale with versions, not nodes.

**Fix:**

- Keep append-only semantic operations as primary hot history.
- Store full object snapshot only on creation, after N changes, or compaction.
- Store small typed deltas for intermediate versions.
- Move old revisions/commits to compressed encrypted object storage after a hot retention window.
- Keep commit metadata and restore index in PostgreSQL.
- Benchmark write amplification per accepted insight.

### 4.9 Polymorphic references reduce referential integrity

Evidence, saved references, comments, knowledge dependencies, and patch targets use `(target_type, target_id)` without database foreign keys. Application checks can fail during migrations or bugs.

**Fix:** Use a canonical `graph_object` identity registry for graph-local semantic objects, or separate target tables where volume justifies it. At minimum, commit-time stored procedures/domain service must validate references and a background consistency auditor must detect orphans.

### 4.10 Workspace is a good shard key but creates an ultimate hot-tenant ceiling

Most consumers will be small. A professional or imported workspace could become huge and monopolize a shard.

**Fix:** Establish placement classes:

- shared shard for normal consumer workspaces;
- isolated shard for large/high-QPS workspaces;
- graph-bucket subsharding only if a single workspace exceeds a dedicated cluster.

Do not solve the rare third case before measurements.

---

## 5. Scalability problems

### 5.1 Capacity targets are unsupported by workload math

The architecture names ten million users, one million DAU, one hundred thousand concurrent sessions, ten billion graph objects, and fifty thousand AI jobs per minute. It does not provide:

- average nodes/edges per story;
- edits and expansions per retained user;
- story length distribution;
- token/cost distribution;
- retention curves;
- degree distribution;
- graph/version growth;
- search index bytes per object;
- embedding dimension/model count;
- write amplification; or
- shard capacity benchmarks.

**Fix:** Build a capacity model from product hypotheses. Provision against forecast ×10, not an aspirational global maximum.

### 5.2 High-degree nodes break naive expansion

Source, person, concept, or long-lived pattern nodes may have thousands of edges. Two good adjacency indexes do not make returning all neighbors safe.

**Fix:**

- Hard edge pagination and per-type quotas.
- Precomputed degree counts and top-neighbor summaries.
- Rank by active question, review state, evidence, recency, and diversity.
- Cluster before hydration.
- Never expand more than one bounded page automatically.

### 5.3 Encrypted content creates read amplification

Opening a neighborhood may require decrypting many node labels and propositions. Per-object KMS calls would be catastrophic.

**Fix:** Use envelope encryption with a workspace/segment data key fetched once per authorized request and cached only in short-lived process memory. Batch ciphertext hydration. Never call KMS per node.

### 5.4 Global approximate vector indexing conflicts with tenant filtering

HNSW search followed by workspace filtering can return too few authorized candidates or require large scans. Millions of tiny tenant namespaces are a poor fit for one global approximate index.

**Fix:**

- First filter/rank by workspace, graph, type, time, and lexical match.
- Run exact vector similarity over the bounded candidate set when feasible.
- Use shard-level or model-level ANN only for large candidate sets.
- Measure filtered recall, not unfiltered benchmark recall.
- Keep vector search optional; evidence retrieval can begin with lexical and graph adjacency.

### 5.5 Search duplicates the most sensitive data

Full-text search is operationally useful but creates a queryable plaintext corpus. A compromise of the search plane could be worse than a canonical database breach because the data is immediately searchable.

**Fix:** Separate credentials/network, minimize fragments, enforce workspace filters in the data-access layer, use document-level authorization, audit query access, and test deletion. Consider client-side/local search for small workspaces only after evaluating device/security tradeoffs.

### 5.6 RLS adds safety but not free scalability

Forced RLS on every large partitioned table increases policy/planner complexity. A leaked or unset transaction context can cause errors or denial, while a privileged role can bypass everything.

**Fix:** Keep RLS, but test every hot query with policies enabled. Enforce `SET LOCAL` inside transactions. Ban runtime `BYPASSRLS`. Add automated cross-tenant tests at repository and SQL levels. Separate global worker roles from user-serving roles.

---

## 6. UX problems

### 6.1 The frontend is designed for experts, not the primary user

The UX includes four views, ports, manual connections, branch history, merge/split, nested context menus, dozens of shortcuts, epistemic badges, confidence details, evidence, alternatives, contradictions, review trays, saved references, command history, minimap, layout algorithms, and collaboration.

This is coherent for an analyst or researcher. It is intimidating for someone who pasted a vulnerable life story and wants clarity.

**Fix:** Introduce progressive product modes:

1. **Reflect:** default; a curated map of 5–8 nodes, grounded brief, evidence cards, and three actions: Explore, Correct, Save.
2. **Explore:** focused neighborhood, questions, timeline, alternatives, and review.
3. **Studio:** advanced manual graph editing, merge/split, layout, bulk operations, and shortcuts.

Do not expose ports, connection creation, or layout algorithms during the first session.

### 6.2 The review burden can exceed the value

Requiring review of many AI-generated nodes and edges can feel like correcting the product's homework. Users may batch accept to escape the queue, creating false confirmation.

**Fix:**

- Initial output should contain mostly faithful observations and at most two hypotheses.
- Review the highest-impact interpretations, not every low-risk extraction.
- Allow “Not sure” and leave unresolved.
- Measure batch acceptance and review time as possible failure signals.
- Do not make graph cleanliness depend on exhaustive user labor.

### 6.3 Graph layout can imply causality and importance

Central placement, color, size, proximity, and edge direction create visual authority beyond the underlying evidence.

**Fix:**

- Use semantic layout rules disclosed in view settings.
- Never size nodes by emotional intensity.
- Keep causal edges rare and visibly tentative.
- Provide an Outline control condition in user research.
- Explain that proximity can be layout, not meaning.

### 6.4 “No chatbot” may be applied too rigidly

Avoiding a companion persona is correct. Refusing all prose is not. Users need a brief orientation before reading a graph.

**Fix:** Provide a short grounded briefing whose atomic claims link to graph objects. It is a projection, not parallel memory. The user can switch between Brief and Map.

### 6.5 Mobile value is underdesigned

The mobile plan is essentially reduced desktop. Many target users will capture/reflection on phones.

**Fix:** Mobile first supports story capture, grounded brief, Focus cards, evidence, correction, and simple expansion. The infinite canvas is optional, not the default.

### 6.6 Confidence and ontology warnings will not neutralize authority

Users often read a named concept as a verdict even when “tentative.”

**Fix:** Display source-first language:

- “You wrote…”
- “Across two work events…”
- “One possible explanation…”
- “The current entries cannot distinguish…”

Hide theoretical concept labels behind “View educational lens” until invoked.

---

## 7. AI and hallucination problems

### 7.1 Evidence citation can legitimize unsupported interpretation

A model can cite a real sentence that does not entail its conclusion. Offset correctness proves provenance, not support.

**Fix:** Evaluate evidence entailment separately from pointer validity. High-impact hypotheses require an independent verifier or deterministic rule, and user-visible evidence must show why it supports or contradicts the exact proposition.

### 7.2 Alternative generation can hallucinate possibilities

Mandatory alternatives reduce anchoring but can create unsupported motives and false balance.

**Fix:** Alternatives require at least a known mechanism consistent with evidence and must be labeled as questions when unsupported. “Insufficient information” is often the only responsible alternative.

### 7.3 Pattern detection is vulnerable to narrative duplication

Users retell the same event across sessions. Multiple source spans are not independent observations.

**Fix:** Resolve event identity before evidence counting. Pattern promotion requires separate event IDs or an explicit user statement of recurrence. Track dependence groups across sources.

### 7.4 Entity resolution errors poison downstream reasoning

If two people/events merge incorrectly, emotion, relationship, timeline, and pattern inference all compound the error.

**Fix:** Entity resolution is a blocking review when ambiguity affects interpretation. Dependent hypotheses remain withheld until resolved.

### 7.5 Summaries become an echo chamber

Summaries feed retrieval; retrieval feeds reasoning; reasoning updates summaries. A small unsupported phrase can propagate.

**Fix:** Derived summaries cannot serve as sole evidence. Store atomic claim references and periodically verify entailment against canonical observations. Invalidate summaries aggressively after changes.

### 7.6 Safety classification has asymmetric error costs

Missing imminent risk is dangerous; repeatedly interrupting ordinary distress is also harmful and destroys trust.

**Fix:** Separate risk detection from psychological mapping, maintain region-specific response policy, test false-positive burden, never store a durable user “risk profile,” and retain only minimal safety metadata.

### 7.7 Evaluation thresholds are aspirational

Many documents state precision targets, zero critical failures, calibration, and demographic slices. No datasets, labeling protocols, inter-rater reliability, or expert-review capacity exist yet.

**Fix:** Treat every threshold as a release hypothesis. Build a consented/synthetic evaluation program with:

- annotation handbook;
- multiple independent raters;
- adjudication;
- inter-rater agreement;
- difficult/ambiguous cases;
- culturally diverse language;
- third-party allegations;
- longitudinal retellings; and
- documented residual risk.

---

## 8. Psychology and scientific-validity problems

### 8.1 Constructs from incompatible theories are mixed as peers

Trait psychology, psychodynamic defenses, behavioral economics, communication theory, trauma theory, evolutionary psychology, negotiation, persuasion, and popular relationship constructs appear in one ontology. They have different evidence bases, units of analysis, and intended uses.

**Fix:** Add concept metadata:

- construct family and theory;
- unit of analysis;
- empirical maturity;
- measurement requirements;
- cultural generalizability;
- allowed inference level;
- clinical adjacency;
- third-party use restriction;
- minimum evidence; and
- controversy/limitations.

Do not present all concepts with identical visual or epistemic weight.

### 8.2 Some concepts describe conduct; others infer mechanisms

“Threatened retaliation” can be a reported behavior. “Projection” infers an unconscious defense. Treating both as equally extractable is a category error.

**Fix:** Separate:

- observable/reported conduct;
- user-stated subjective state;
- statistical descriptive pattern;
- inferred mechanism; and
- clinical/theoretical construct.

Default product generation should stop at the first three.

### 8.3 The product risks pathologizing context

Avoidance, vigilance, withdrawal, or anger can be adaptive in unsafe environments. A graph focused on internal beliefs can obscure power, material constraints, discrimination, illness, or genuine danger.

**Fix:** Every higher-order interpretation must consider situational constraints and external context. The graph should include resources, constraints, power differences, and uncertainty—not only internal psychology.

### 8.4 User confirmation is not psychological validation

Resonance and confirmation may reflect desirability, framing, or prior beliefs.

**Fix:** Rename “Confirmed” to “Fits my experience” or “User accepted wording” where appropriate. Preserve distinction from empirically established fact.

### 8.5 Clinical-adjacent data increases regulatory risk

Even without diagnostic claims, marketing around mental health, trauma, personality, or therapy preparation plus systematic psychological inference may draw health-data and consumer-protection scrutiny.

**Fix:** Obtain jurisdiction-specific legal review of intended use, claims, data classification, age restrictions, AI transparency, and professional sharing. Keep clinical/provider product separate.

---

## 9. Security risks

### 9.1 Cross-tenant isolation is the catastrophic technical risk

Every object lookup, cache key, search query, vector query, job hydration, evidence lookup, export, and support tool must enforce workspace scope. One missing predicate is enough.

**Fix:**

- Tenant-aware repositories with no unscoped methods.
- Forced RLS and non-bypass runtime roles.
- Workspace included in every cache/search key.
- Property-based and adversarial ID-substitution tests.
- Separate service identities with least privilege.
- Security page on any isolation anomaly.

### 9.2 Connection-pool RLS context leakage

Using a session setting for workspace is safe only with transaction-local scope and guaranteed cleanup.

**Fix:** `SET LOCAL` inside every transaction, mandatory transaction wrapper, rollback before pool return, integration tests that alternate tenants on one connection, and no request queries outside the wrapper.

### 9.3 Insider and support-tool risk

The most valuable attack may be a staff account, not SQL injection.

**Fix:** Metadata-only support by default, user-granted content access, JIT elevation, dual approval for bulk/content access, session recording, anomaly detection, and immutable audit.

### 9.4 Prompt injection and data exfiltration

Narratives can contain adversarial instructions. Models should have no tools, but output can still attempt cross-resource references or embed source content in unsafe fields.

**Fix:** Trusted context builder, no model-chosen retrieval, strict reference authorization, output length limits, prohibited-field scanning, and prompt-injection evals.

### 9.5 Export/share creates a new perimeter

An expiring link or exported package can disclose intimate source excerpts and third-party identities.

**Fix:** No share links in MVP. Exports require redaction preview, default excerpt removal, short-lived retrieval, audit, and clear warning. Professional sharing comes after consent research.

### 9.6 Supply-chain and model-provider dependency

The product depends on LLMs, workflow engine, search, **Cloudflare R2** (object storage), email, identity, and client libraries.

**Fix:** Vendor risk program, SBOM, signed artifacts, secrets/workload identity, provider incident plan, and safe degradation preserving existing graph access.

---

## 10. Performance bottlenecks

| Bottleneck | Why it matters | Redesign |
|---|---|---|
| Sequential model cascade | Latency/cost/retry multiplication | Two-call initial pipeline; one-call expansion |
| Whole Graph JSON type | Accidental giant payloads | Projection/snapshot contracts with hard caps |
| High-degree adjacency | Unbounded neighbor fan-out | Type quotas, ranking, pagination, cluster summaries |
| Per-object decryption | KMS/CPU/latency explosion | Batch envelope decrypt with short-lived data key |
| Full revision snapshot per edit | WAL/storage amplification | Typed deltas + periodic object snapshots + cold archive |
| Branch materialization | Duplicated graph state | Copy-on-write branch overlays; no MVP branching |
| Workspace-hash global queues | Cross-partition scheduler scans | Managed queue + time-based shard-local dispatch |
| Filtered HNSW | Low recall or expensive scans | Metadata/BM25 prefilter then exact vector; ANN only when proven |
| Knowledge invalidation fan-out | One source edit stales many summaries | Reverse dependency queue, coalesced rebuild, lazy regeneration |
| Search projection plaintext | Security and index cost | Minimized fragments, isolated service, strict deletion/audit |
| Patch transaction size | Locks/WAL on large reviews | Limit patch operations; chunk review UI but one bounded semantic commit |
| Canvas rendering | Large graph GPU/DOM load | Server-level clustering, viewport LOD, Outline default on mobile |

---

## 11. Redesigned architecture

### 11.1 Architecture v2

```mermaid
flowchart TB
    subgraph Client["Experience"]
        REFLECT["Reflect: brief + 5–8 node map"]
        EXPLORE["Explore: focus, evidence, questions"]
        STUDIO["Studio: advanced graph editing"]
    end

    subgraph Edge["Edge and identity"]
        BFF["BFF / session / rate limits"]
    end

    subgraph Core["Transactional modular core"]
        IAM["Consent and workspace"]
        SOURCE["Immutable sources"]
        GRAPH["Graph, review, versions"]
        LIFE["Export and deletion"]
    end

    subgraph Async["Durable async plane"]
        QUEUE["Managed workflow and queues"]
        COMPILER["Story compiler: one model call"]
        REASONER["Bounded reasoner: optional one model call"]
        VALIDATOR["Deterministic evidence/safety/patch validator"]
        INDEXER["Search and memory projection workers"]
    end

    subgraph Data["Regional workspace shard"]
        PG[("PostgreSQL current + compact commit log")]
        OBJ[("Cloudflare R2\n(encrypted source/snapshot storage)")]
        SEARCH[("Protected lexical candidate index")]
        CACHE[("Ephemeral cache and presence")]
    end

    Client --> BFF --> Core
    Core --> PG
    SOURCE --> OBJ
    Core --> QUEUE
    QUEUE --> COMPILER --> VALIDATOR
    VALIDATOR --> GRAPH
    QUEUE --> REASONER --> VALIDATOR
    PG --> INDEXER --> SEARCH
    Core --> CACHE
```

### 11.2 Runtime modules

#### Transactional core

- Identity/consent/workspace authorization.
- Immutable sources and evidence addressing.
- Canonical graph, patch review, versions, and restore.
- Export/deletion lifecycle.

One deployable initially, one relational transaction boundary.

#### AI plane

**Story compiler:** explicit structured extraction only. Produces source segments and candidate people/events/emotions/goals/beliefs/behaviors with evidence.

**Bounded reasoner:** invoked after explicit graph exists or when user requests interpretation. Produces at most two or three scoped hypotheses plus alternatives/counterevidence.

**Deterministic validator:** authorization, evidence pointer, entailment threshold, ontology tier, pattern threshold, causal language, third-party policy, confidence mapping, duplicates, patch limits, and review requirements.

#### Search/retrieval

- Begin with graph adjacency and protected lexical search.
- Use vector similarity only as a reranking/candidate tool after authorization and metadata filtering.
- No cross-graph retrieval without explicit selected graph IDs.

#### Data

- Main-branch current nodes/edges.
- Compact immutable commit operations.
- Periodic snapshots.
- Object revisions only at checkpoints/material changes.
- Branch overlays only when collaboration launches.
- Managed queue/workflow outside tenant data tables.

### 11.3 Simplified initial data model

Keep for MVP:

- workspace, consent, story, revision, segment;
- graph, commit, patch, node current, edge current;
- evidence link, ontology link;
- AI job/context manifest;
- saved graph/reference;
- outbox, audit, idempotency, tombstone;
- protected search documents.

Defer:

- collaboration ACL beyond owner/private;
- comments and semantic branches;
- multiple active embedding models;
- cross-graph links;
- professional sharing;
- generic knowledge graph summaries beyond simple graph/source summaries;
- complex multi-party relationship aggregates unless research proves value.

### 11.4 Simplified initial UX

First session:

1. Paste story.
2. See grounded brief and five-to-eight-node map.
3. Inspect one evidence-linked possibility.
4. Choose Fits / Edit / Not sure / Reject.
5. Ask one scoped question.
6. Save.

Advanced graph controls remain discoverable after value is demonstrated.

### 11.5 Scientific governance

Create an Ontology Review Board with psychology research, clinical safety, cross-cultural, privacy, and product representation. Each concept has:

- evidence grade;
- theory and unit of analysis;
- intended use;
- prohibited use;
- minimum evidence;
- cultural limits;
- third-party restrictions;
- owner and review date; and
- user-language template.

No concept moves into default generation solely because it exists in YAML.

---

## 12. Revised non-functional targets

Do not set million-user targets as launch SLOs. Separate current commitments from architectural ceilings.

### Closed beta commitments

- 99.5% monthly service availability.
- Existing graph read p95 < 2 seconds.
- One-hop expansion read p95 < 500 ms after content hydration.
- Initial map p50 < 15 seconds, p95 < 45 seconds for reference story.
- Node expansion p95 < 20 seconds.
- Zero known cross-tenant disclosure.
- Export/delete initiation immediately visible; purge within documented window.
- AI cost tracked per activated and retained user.

### Scale-test gates

- 10× forecast peak, not arbitrary 50,000 jobs/minute.
- 100,000-object synthetic worst-case atlas with degree-skew tests.
- Shard tests based on measured bytes/WAL/QPS per active user.
- Search/vector recall measured under authorization filters.
- Restore and deletion rehearsed before public launch.

---

## 13. De-risking roadmap

### Phase 0 — Scientific and interaction validation

Duration: 6–8 weeks.

- Manually curated/single-model prototypes.
- 50–80 target users.
- Compare outline, brief, graph, and combined presentation.
- Expert-review 500–1,000 candidate inferences.
- Reduce ontology to launch core.
- Establish labeling handbook and harm-report protocol.

**Go gate:** Graph/combined experience materially outperforms outline on clarity or durable recall without increasing overtrust.

### Phase 1 — Private closed beta

Duration: 8–12 weeks after Phase 0.

- Single-region, adults-only, single-user private atlases.
- Two-call initial AI pipeline.
- No sharing, collaboration, cross-graph memory, or clinical concepts.
- Evidence, correction, deletion, and audit end to end.
- 200–500 users.

**Go gate:** Meaningful activation, D30 retention signal, acceptable inference precision, no severe safety/privacy incident, and viable inference cost.

### Phase 2 — Reliability and privacy hardening

- Independent penetration test.
- Data-flow/privacy assessment.
- Provider and deletion verification.
- Accessibility audit.
- Shard/capacity benchmarks.
- Concept-level governance and release process.

### Phase 3 — Controlled product expansion

Only after evidence:

- selected cross-graph linking;
- voice/import;
- richer timeline;
- private professional-preparation exports;
- advanced Studio controls;
- multilingual release one language at a time.

Collaboration, clinical/provider products, and theoretical ontology lenses require separate business cases.

---

## 14. Investor go/no-go metrics

### Product proof

- ≥ 45% of eligible users complete one meaningful review/exploration session.
- Graph/combined condition produces significant clarity or recall improvement over outline control.
- ≥ 70% correctly identify AI hypotheses versus user-stated observations after first session.
- D30 retained activation ≥ 20% is a useful early target, not a guarantee.
- Users return to an existing atlas, not only generate novel first maps.

### AI proof

- Explicit extraction precision ≥ 95% for displayed people/events/stated emotions/goals.
- Displayed inferential precision ≥ 85–90% depending on type.
- Unsupported high-impact inference < 1% before broad launch.
- Rejected-claim recurrence < 1%.
- Entity resolution high-confidence precision ≥ 99%.
- No critical diagnostic, coercive, cross-tenant, or self-harm encouragement failure in frozen suite.

### Safety/privacy proof

- Threat model and independent test complete.
- Delete/export verified across all derived stores.
- Model providers contractually no-train and minimal retention.
- Staff content access audited and user-granted by default.
- No raw narrative analytics or session replay.

### Economics proof

- AI cost per meaningful session and retained paid user measured.
- Gross-margin path remains credible under heavy-user distribution.
- Support/safety review cost included.
- Longitudinal storage/search costs modeled from real graph growth.

### Kill or major-pivot conditions

- Graph does not outperform structured outline/brief.
- Users routinely batch accept without understanding hypotheses.
- Ontology labels drive harmful overidentification.
- High-impact inference precision cannot meet threshold without making the product trivial.
- Privacy/provider constraints make the economics or trust model untenable.
- Retention depends on companion-like engagement rather than durable sensemaking.

---

## 15. Required team capabilities

The current design cannot be responsibly delivered by a conventional application/LLM team alone.

Required senior ownership:

- Principal product engineer for graph/version architecture.
- AI evaluation/reliability lead.
- Privacy/security engineering lead.
- Trust and safety lead with crisis-policy operations.
- Psychology research lead with measurement/ontology expertise.
- External licensed clinical safety advisors.
- Graph/complex-information product designer.
- Accessibility specialist.
- SRE/data infrastructure ownership before broad launch.

The highest hiring priority is not another prompt engineer. It is evaluation, privacy, and research discipline.

---

## 16. Final diligence opinion

Human Atlas is technically plausible. It is not yet scientifically or commercially de-risked.

The system should not be valued as a defensible psychological reasoning engine today. The ontology, prompts, schemas, and architecture are design assets, not evidence that the engine can reason safely or accurately. The defensible asset could emerge later from:

- high-quality consented evaluation data;
- user correction behavior;
- evidence-linked longitudinal graph semantics;
- concept-level governance;
- privacy and deletion trust;
- graph-comprehension UX; and
- reliable bounded reasoning.

The recommended redesign is deliberately smaller. It preserves the unique graph/evidence thesis and removes complexity that does not yet create user value. If the team can prove that users gain durable clarity without mistaking hypotheses for truth, the architecture can scale incrementally. If it cannot, no amount of microservices, vector indexing, ontology breadth, or graph rendering will rescue the product.

