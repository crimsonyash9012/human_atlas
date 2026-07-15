# Human Atlas — JSON Schema Specification

**Version:** 1.0.0  
**Dialect:** JSON Schema Draft 2020-12  
**Canonical bundle:** [`schemas/v1/bundle.schema.json`](./schemas/v1/bundle.schema.json)  
**Status:** Production contract baseline

---

## 1. Contract strategy

Human Atlas uses a compound Draft 2020-12 schema bundle with 15 public entry points and shared definitions. Draft 2020-12 is the current published JSON Schema version and supports bundled schemas and modern array/reference behavior.

All resource objects are closed with `additionalProperties: false`. Future compatibility comes from:

- explicit semantic `schema_version` and `entity_version`;
- stable resource IDs;
- nullable optional fields where absence and unknown differ;
- enum evolution through a new schema version;
- a namespaced `metadata.extensions` object for non-core experiments;
- immutable history and generator lineage; and
- separate canonical resources, projections, and saved views.

Unknown core fields are rejected. Allowing arbitrary fields would hide misspellings and incompatible producer changes. Extensions must use keys beginning with `x-`, such as `x-research.score-v2`.

## 2. Public schema files

| Resource | Entrypoint | Purpose |
|---|---|---|
| Graph | `graph.schema.json` | Committed semantic graph snapshot |
| Node | `node.schema.json` | Typed psychological claim or graph entity |
| Edge | `edge.schema.json` | Typed relationship between graph nodes |
| Story | `story.schema.json` | Narrative source and immutable revisions |
| Timeline | `timeline.schema.json` | Temporal projection of graph nodes |
| Emotion | `emotion.schema.json` | Structured emotion specialization |
| Relationship | `relationship.schema.json` | Multi-person relationship aggregate |
| Concept | `concept.schema.json` | Ontology concept record |
| Chat | `chat.schema.json` | Natural-language graph-command history |
| Expansion | `expansion.schema.json` | Durable graph-expansion workflow |
| Knowledge | `knowledge.schema.json` | Derived retrieval/memory unit |
| Metadata | `metadata.schema.json` | Versioning, tenancy, lifecycle, and extensions |
| Saved Graph | `saved-graph.schema.json` | Saved view or immutable graph snapshot |
| Saved Reference | `saved-reference.schema.json` | User-saved pointer/bookmark/citation |
| Inspector | `inspector.schema.json` | Read projection for inspecting an object |

---

## 3. Shared definitions

### 3.1 ResourceId

A stable opaque string between 1 and 128 characters. It allows UUID, ULID, or namespaced IDs but forbids whitespace and path syntax. IDs never encode mutable labels, tenancy permissions, or database location.

### 3.2 SemVer

A semantic-version string used for schemas, ontologies, prompts, calibrators, and other independently deployable contracts.

### 3.3 Timestamp

An RFC 3339 `date-time`. Persisted timestamps should be normalized to UTC; a relevant human timezone belongs in `Temporal.timezone`.

### 3.4 Actor

| Field | Required | Meaning |
|---|---:|---|
| `actor_type` | Yes | `user`, `ai`, `system`, `import`, or `support`; identifies responsibility category. |
| `actor_id` | No | Opaque actor identifier. It may be null for system actions without a person/service subject. |
| `display_label` | No | Optional display-safe label; never used for authorization. |

### 3.5 Metadata

| Field | Required | Meaning |
|---|---:|---|
| `schema_version` | Yes | Version of the JSON resource contract used by this instance. |
| `entity_version` | Yes | Monotonic version of this entity record, starting at 1. It is distinct from graph semantic version. |
| `workspace_id` | Yes | Tenant boundary. Every read and write must authorize this workspace. |
| `created_at` | Yes | Time the resource was first committed. |
| `updated_at` | Yes | Time the current entity version was committed. |
| `created_by` | Yes | Actor that created the resource. |
| `updated_by` | No | Actor that last changed it, or null when unknown/not applicable. |
| `sensitivity` | Yes | `standard`, `sensitive`, or `highly_sensitive`; controls retrieval, sharing, logging, and staff access. |
| `lifecycle_state` | Yes | `active`, `archived`, `deleting`, or `deleted`. Deleted normally means a tombstone, not readable content. |
| `tags` | No | Up to 50 non-sensitive user-visible or system-approved tags. Tags are not ontology concepts. |
| `extensions` | Yes | Namespaced `x-*` fields for experimental or integrator data. Core semantics must never depend on an unknown extension. |

### 3.6 Temporal

| Field | Required | Meaning |
|---|---:|---|
| `start` | No | Normalized interval start, or null when unknown. |
| `end` | No | Normalized interval end, or null. A point event may use identical logical start/end or only start. |
| `display_text` | No | Original or human-friendly time expression such as “during college.” |
| `precision` | Yes | `exact`, `day`, `month`, `year`, `range`, `relative`, or `unknown`. Prevents false date precision. |
| `timezone` | No | IANA timezone where meaningful. |
| `uncertainty_note` | No | Explanation of temporal ambiguity or approximation. |

### 3.7 EvidenceReference

| Field | Required | Meaning |
|---|---:|---|
| `evidence_id` | Yes | Stable identity of this evidence link. |
| `story_id` | Yes | Owning story/source. |
| `revision_id` | Yes | Exact immutable story revision. Evidence never floats to the latest revision. |
| `segment_id` | No | Normalized paragraph/sentence/segment ID. |
| `start_offset` | No | Inclusive source offset under the revision's declared offset convention. |
| `end_offset` | No | Exclusive source offset. |
| `excerpt_hash` | No | SHA-256 verification hash for the anchored excerpt. |
| `excerpt` | No | Authorized display excerpt. It must be null/omitted in logs and context manifests. |
| `role` | Yes | `supports`, `contradicts`, `qualifies`, `context`, or `attribution`. |
| `directness` | Yes | `direct`, `paraphrased`, or `inferred`. |
| `independence_group` | No | Groups dependent excerpts or retellings so they do not inflate evidence coverage. |

### 3.8 Confidence

| Field | Required | Meaning |
|---|---:|---|
| `band` | Yes | `directly_stated`, `strong`, `moderate`, `tentative`, `contested`, or `unknown`. |
| `raw_score` | Yes | Internal 0–1 support score before caps, or null for user-created objects. It is not external-world probability. |
| `calibration_version` | Yes | Calibrator version, or null where calibration does not apply. |
| `components` | Yes | Ten normalized diagnostic components described below. |
| `epistemic_cap` | No | Rule that limited the final band, such as “single-instance motive inference.” |

`components` contains:

| Field | Meaning |
|---|---|
| `directness` | Closeness to explicit source language. |
| `evidence_quality` | Specificity and relevance of supporting evidence. |
| `evidence_coverage` | Coverage across independent observations. |
| `attribution_clarity` | Confidence about who said, felt, believed, or acted. |
| `entity_resolution` | Reliability of person/event identity resolution. |
| `temporal_clarity` | Reliability of time and order. |
| `cross_context_support` | Support across the contexts claimed by the object. |
| `alternative_pressure` | Strength of plausible competing explanations; higher means more pressure. |
| `contradiction_pressure` | Strength of counterevidence; higher means more pressure. |
| `inference_depth` | Distance from source evidence; higher means more inferential depth. |

### 3.9 Generator

| Field | Required | Meaning |
|---|---:|---|
| `generator_type` | Yes | `human`, `model`, `rule`, `import`, or `migration`. |
| `provider` | No | Approved provider alias, never a credential or account identifier. |
| `model` | No | Logical model alias rather than hard-coded deployment name. |
| `version` | Yes | Generator/prompt/import version. |
| `job_id` | No | Originating durable job, or null. |

### 3.10 Provenance

| Field | Required | Meaning |
|---|---:|---|
| `epistemic_class` | Yes | `user_stated`, `ai_extracted`, `ai_inferred`, `user_created`, or `imported`. |
| `review_state` | Yes | `proposed`, `accepted`, `edited`, `rejected`, or `archived`. |
| `evidence` | Yes | Supporting, contradicting, qualifying, contextual, and attribution evidence. |
| `confidence` | Yes | Calibrated support record. |
| `generator` | Yes | Production lineage. |
| `rationale_summary` | No | Short evidence-verification explanation, never private chain-of-thought. |
| `supersedes_id` | No | Prior interpretation replaced by this object. History remains immutable. |
| `source_scope` | Yes | Story/graph IDs the generation operation was authorized to use. |

### 3.11 ResourceRef

| Field | Required | Meaning |
|---|---:|---|
| `resource_type` | Yes | Discriminator naming the target resource category. |
| `resource_id` | Yes | Target ID. |
| `graph_id` | No | Owning graph where useful for authorization and routing. |
| `version` | No | Immutable version reference, or null for current authorized state. |

---

## 4. Graph schema

The Graph schema is a bounded semantic snapshot, not a saved canvas and not a database page format.

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Stable graph ID. |
| `title` | Yes | User-visible title, 1–200 characters. |
| `summary` | No | Optional short description; null if absent. |
| `version` | Yes | Monotonic committed semantic version. Proposed patches do not increment it. |
| `status` | Yes | `empty`, `generating`, `review_required`, `active`, `archived`, `deleting`, or `failed`. |
| `root_node_ids` | Yes | Entry points for overview/focus rendering, limited to 20. |
| `nodes` | Yes | Inline nodes in this bounded snapshot. Whole-workspace API reads are not implied. |
| `edges` | Yes | Inline edges whose endpoints must resolve in the graph or authorized projection contract. |
| `source_story_ids` | No | Immutable narrative sources contributing to the graph. |
| `ontology_version` | No | Ontology version used for concept links. |
| `metadata` | Yes | Shared tenancy, lifecycle, sensitivity, and version metadata. |

Cross-field invariants enforced outside JSON Schema: node/edge graph IDs match the graph; edge endpoints resolve; root IDs resolve; IDs are unique; and the array represents the stated graph version.

## 5. Node schema

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Immutable node ID. |
| `graph_id` | Yes | Owning graph. |
| `node_type` | Yes | `source`, `person`, `event`, `experience`, `emotion`, `belief`, `need_value`, `goal`, `behavior`, `question`, `pattern`, `strategy`, or `concept`. |
| `label` | Yes | Concise display label, maximum 80 characters. |
| `description` | No | Longer user-visible explanation, or null. |
| `epistemic_payload` | Yes | Structured claim described below. |
| `temporal` | No | Time scope, or null when not temporal. |
| `ontology_concept_ids` | No | Up to 20 ontology links. These are suggestions/accepted mappings, not diagnoses. |
| `attributes` | No | Node-type-specific registered fields. Runtime validation should apply a second schema keyed by `node_type`. |
| `provenance` | Yes | Evidence, confidence, review, and generator lineage. |
| `metadata` | Yes | Shared metadata. |

`epistemic_payload` fields:

| Field | Required | Meaning |
|---|---:|---|
| `subject_ref` | Yes | Person/resource the claim concerns, or null for graph-level concepts. |
| `proposition` | Yes | Full bounded claim behind the short label. |
| `polarity` | No | `affirmed`, `negated`, `uncertain`, or `not_applicable`. Prevents “not angry” from becoming anger. |
| `context` | No | Conditions or scope such as “at work after criticism.” |

## 6. Edge schema

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Immutable edge ID. |
| `graph_id` | Yes | Owning graph. |
| `from_node_id` | Yes | Semantic source endpoint. |
| `to_node_id` | Yes | Semantic target endpoint. |
| `edge_type` | Yes | One allowlisted ontology relation: `mentions`, `involves`, `precedes`, `associated_with`, `contributes_to`, `supports`, `contradicts_or_complicates`, `expresses`, `motivated_by`, `blocks`, `part_of`, `similar_to`, `answers`, or `derived_from`. |
| `label` | No | Optional display clarification. Core meaning remains `edge_type`. |
| `directed` | Yes | Whether endpoint order is semantic. Must agree with edge-type rules. |
| `weight` | No | 0–1 ranking/layout weight, or null. It is not causal probability. |
| `temporal` | No | Time scope of the relation. |
| `provenance` | Yes | Evidence and epistemic state of the relation itself. |
| `metadata` | Yes | Shared metadata. |

## 7. Story schema

### Story

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Stable logical story ID. |
| `title` | Yes | User-visible title. |
| `status` | Yes | `draft`, `submitted`, `processing`, `processed`, `failed`, or `archived`. |
| `current_revision_id` | Yes | Current display revision. Evidence still points to exact historical revisions. |
| `revisions` | Yes | One or more immutable revision records. |
| `graph_ids` | No | Graphs derived from or linked to this story. |
| `consent_receipt_id` | No | Versioned consent authorizing processing, or null for unsubmitted drafts where permitted. |
| `metadata` | Yes | Shared metadata. |

### StoryRevision

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Immutable revision ID. |
| `revision_number` | Yes | Monotonic number within a story. |
| `content_mode` | Yes | `inline` or `object_reference`. |
| `text` | Conditional | Narrative text for inline mode; must be null for object-reference mode. |
| `storage_ref` | Conditional | Opaque encrypted locator for object-reference mode; never a public URL. |
| `language` | Yes | BCP-47-like language tag. |
| `offset_encoding` | Yes | `unicode_code_point` or `utf8_byte`; defines evidence offsets. |
| `content_hash` | Yes | SHA-256 content integrity hash. |
| `word_count` | Yes | Non-negative word count. |
| `created_at` | Yes | Revision creation time. |
| `created_by` | Yes | Actor creating the revision. |

## 8. Timeline schema

### Timeline

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Timeline projection ID. |
| `graph_id` | Yes | Source graph. |
| `title` | Yes | Display title. |
| `items` | Yes | Ordered/projected timeline items. |
| `as_of_graph_version` | Yes | Graph version used to build this projection. |
| `range` | No | Optional overall displayed time range. |
| `metadata` | Yes | Projection metadata and tenant boundary. |

### TimelineItem

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Projection-item identity. |
| `node_id` | Yes | Semantic node being placed. |
| `temporal` | Yes | Normalized time information. |
| `lane` | Yes | Display grouping such as work, family, or relationship. |
| `order_confidence` | Yes | `exact`, `high`, `moderate`, `low`, or `unknown`. |
| `display_priority` | No | Integer 0–100 used to manage density. |

## 9. Emotion schema

Emotion is a typed specialization attached to an `emotion` Node; it does not replace the node or provenance model.

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Emotion-record ID. |
| `node_id` | Yes | Owning emotion node. |
| `emotion_concept_id` | Yes | Ontology concept, such as fear or guilt. |
| `experiencer_node_id` | Yes | Person node attributed with the emotion. |
| `explicitness` | Yes | `explicit`, `implied`, or `inferred`. |
| `valence` | Yes | Continuous -1 to 1 representation; not a moral judgment. |
| `arousal` | Yes | Activation from 0 to 1. |
| `intensity` | Yes | Reported/estimated intensity from 0 to 1, or null when unknown. |
| `regulation_processes` | No | Ontology concept IDs for relevant regulation processes. |
| `eliciting_node_ids` | No | Events/experiences associated with elicitation. Association is not proof of cause. |
| `temporal` | No | Time/context interval. |
| `provenance` | Yes | Evidence and uncertainty, essential for inferred emotion. |
| `metadata` | Yes | Shared metadata. |

## 10. Relationship schema

Relationship represents an ongoing multi-person domain aggregate. It is distinct from Edge, which represents one assertion.

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Relationship-record ID. |
| `graph_id` | Yes | Owning graph. |
| `participant_node_ids` | Yes | Two to twenty unique person-node IDs. |
| `relationship_type` | Yes | `family`, `romantic`, `friendship`, `work`, `caregiving`, `community`, `professional`, or `other`. |
| `custom_type` | No | User language when type is other or needs clarification. |
| `status` | Yes | `current`, `past`, `intermittent`, `uncertain`, or `unknown`. |
| `temporal` | No | Known duration. |
| `quality_concept_ids` | No | Accepted/proposed ontology qualities such as trust; never hidden diagnostic labels. |
| `boundary_node_ids` | No | Graph nodes representing relevant boundaries. |
| `supporting_edge_ids` | No | Edges supporting the aggregate. |
| `provenance` | Yes | Attribution, review, and evidence. |
| `metadata` | Yes | Shared metadata. |

## 11. Concept schema

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Stable ontology concept ID. |
| `label` | Yes | Preferred display name. |
| `domain_id` | Yes | Domain root such as Attachment or Memory. |
| `definition` | Yes | Concise controlled definition. |
| `aliases` | Yes | Alternative names; may be empty. |
| `parent_concept_ids` | Yes | Broader concepts. |
| `child_concept_ids` | Yes | Narrower concepts. |
| `related_concept_ids` | Yes | Non-hierarchical semantic links. No causality implied. |
| `real_world_examples` | Yes | At least one non-diagnostic example. |
| `book_refs` | Yes | At least one bibliography ID for a book. |
| `research_refs` | Yes | At least one research bibliography ID. |
| `warnings` | Yes | Interpretation and safety limitations. |
| `common_misconceptions` | Yes | Commonly confused or overstated meanings. |
| `ontology_version` | Yes | Ontology release owning this record. |
| `metadata` | Yes | Governance/version metadata. |

The shared `Citation` definition provides `id`, `citation_type`, human-readable `citation`, optional DOI, and optional URL for bibliography systems, although Concept stores reference IDs rather than embedding citations.

## 12. Chat schema

Chat is an interface history for graph commands. It is not canonical psychological memory.

### Chat

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Chat/session ID. |
| `graph_id` | Yes | Graph receiving commands/questions. |
| `mode` | Yes | Constant `graph_command`; other chatbot modes are invalid. |
| `turns` | Yes | Ordered user inputs, orientation summaries, and system notices. |
| `status` | Yes | `active`, `closed`, or `archived`. |
| `metadata` | Yes | Shared metadata. |

### ChatTurn

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Turn ID. |
| `sequence` | Yes | Monotonic order starting at 1. |
| `actor` | Yes | User/system/AI actor. |
| `turn_type` | Yes | `user_input`, `orientation`, or `system_notice`. |
| `text` | No | Natural-language command or non-canonical summary. |
| `question_node_id` | No | Durable graph question created by the turn. |
| `expansion_id` | No | Expansion workflow triggered by the turn. |
| `graph_version` | No | Graph version visible when created. |
| `created_at` | Yes | Turn time. |

## 13. Expansion schema

### Expansion

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Durable workflow ID. |
| `graph_id` | Yes | Target graph. |
| `expansion_type` | Yes | Initial graph, story append, node detail, causal, temporal, pattern, contrast, need/value, goal/blocker, cross-graph, or question. |
| `status` | Yes | Workflow stage from queued through ready, failed, or cancelled. |
| `scope` | Yes | Authorized reasoning scope. |
| `question` | No | User question driving the operation. |
| `base_graph_version` | Yes | Version against which the proposal is generated. |
| `context_manifest` | Yes | Exact content-free record of resources selected for reasoning. |
| `proposed_patch` | No | Valid bounded patch, or null before completion/following failure. |
| `failure` | No | Safe failure code/message and retryability, or null. |
| `metadata` | Yes | Shared metadata. |

`scope` contains `scope_type` (`story`, `node`, `selection`, `graph`, or `selected_graphs`) and one or more typed `target_refs`.

### ContextManifest

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Manifest ID. |
| `scope` | Yes | Overall source/selection/graph scope. |
| `items` | Yes | Selected resources with reasons and sensitivity. |
| `manifest_hash` | Yes | SHA-256 integrity hash. |
| `created_at` | Yes | Manifest creation time. |

Each manifest item has `resource`, `selection_reason`, `sensitivity`, and optional `token_estimate`. Selection reasons distinguish explicit user choice, active question, graph neighbor, evidence, correction, rejection constraint, semantic retrieval, and summary.

### GraphPatch and PatchOperation

GraphPatch fields are `id`, `graph_id`, `base_graph_version`, `status`, `operations`, optional `context_manifest_id`, `created_at`, and `generator`. Its status distinguishes proposed, partially reviewed, committed, rejected, and invalidated patches.

Each PatchOperation contains:

- `operation_id`: immutable operation identity;
- `operation_type`: add, update, archive, restore, merge, split, accept, edit-and-accept, or reject;
- `target_type`: semantic resource kind;
- `target_id`: existing target or null for creation;
- `payload`: operation body, validated again against the target-specific schema;
- `depends_on_operation_ids`: dependency graph for partial review; and
- `review_requirement`: batch allowed, individual required, or system-only.

## 14. Knowledge schema

Knowledge is a derived retrieval unit. It never outranks canonical nodes, edges, stories, or user corrections.

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Knowledge-unit ID. |
| `knowledge_type` | Yes | `accepted_claim`, `graph_summary`, `cluster_summary`, `temporal_summary`, `correction`, `rejection_constraint`, or `ontology_link`. |
| `canonical_refs` | Yes | One or more canonical resources supporting the unit. |
| `content` | Yes | Derived retrieval text. It cannot introduce claims absent from canonical references. |
| `status` | Yes | `active`, `stale`, `superseded`, or `rejected`. |
| `valid_for_graph_version` | No | Graph version for which a summary is valid. |
| `invalidation_keys` | No | Object IDs whose mutation makes the knowledge stale. |
| `provenance` | Yes | Evidence, generation, review, and confidence. |
| `metadata` | Yes | Shared metadata. |

## 15. Saved Graph schema

SavedGraph stores user view state or an immutable snapshot without changing graph semantics.

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Saved-item ID. |
| `graph_id` | Yes | Canonical graph. |
| `graph_version` | Yes | Version referenced or captured. |
| `title` | Yes | Saved-view title. |
| `description` | No | Optional note. |
| `save_mode` | Yes | `live_view` follows current graph; `immutable_snapshot` preserves a version. |
| `snapshot` | No | Embedded Graph for immutable snapshots, or null for live views. Application validation enforces this conditional. |
| `view_state` | Yes | View projection described below. |
| `metadata` | Yes | Shared metadata. |

`view_state` fields:

| Field | Required | Meaning |
|---|---:|---|
| `view_type` | Yes | `overview`, `focus`, `timeline`, or `outline`. |
| `viewport` | Yes | `center_x`, `center_y`, and positive `zoom`. |
| `selected_node_id` | No | Selected node on save. |
| `focused_node_ids` | No | Focus roots. |
| `collapsed_node_ids` | No | User-collapsed branches. |
| `filters` | Yes | Node types, review states, epistemic classes, and optional search text. |
| `positions` | Yes | Per-node x/y coordinates and `pinned` flag. |
| `layout_algorithm` | Yes | Logical algorithm name. |
| `layout_version` | Yes | Reproducible layout version. |

## 16. Saved Reference schema

| Field | Required | Meaning |
|---|---:|---|
| `id` | Yes | Saved-reference ID. |
| `target` | Yes | Typed Human Atlas resource pointer. |
| `reference_type` | Yes | `bookmark`, `citation`, `evidence`, `cross_graph_link`, or `external_resource`. |
| `label` | Yes | User-visible label. |
| `note` | No | User annotation. |
| `external_url` | No | External URI where applicable; never fetched automatically by the reasoning engine. |
| `access_scope` | Yes | `private` or `shared_package`. Public access is intentionally absent. |
| `metadata` | Yes | Shared metadata. |

## 17. Inspector schema

Inspector is a read-only projection assembled for one selected object.

| Field | Required | Meaning |
|---|---:|---|
| `target` | Yes | Inspected resource. |
| `as_of_graph_version` | Yes | Graph version backing the projection. |
| `display` | Yes | Safe title, optional subtitle/description, object type, and badges. |
| `provenance` | Yes | Full epistemic and generator state. |
| `evidence` | Yes | Authorized evidence details. |
| `alternatives` | No | Alternative hypothesis references. |
| `contradictions` | No | Contradiction/counterexample references. |
| `connections` | Yes | Related object references. |
| `history` | Yes | Version/action history. |
| `actions` | Yes | Allowed UI actions with enabled state. |
| `metadata` | Yes | Projection metadata and authorization boundary. |

`display` contains required `title` and `object_type`, optional `subtitle` and `description`, and unique display `badges`.

Each history entry contains `version`, `action`, `actor`, `occurred_at`, and an optional safe `summary`.

Each action contains an action enum (`accept`, `edit`, `reject`, `restore`, `archive`, `merge`, `split`, `expand`, `show_evidence`, or `report`), `enabled`, and optional `disabled_reason`. The server computes actions from authorization and state; the client never grants capability to itself.

---

## 18. Validation beyond JSON Schema

JSON Schema validates structure. Domain services must additionally enforce:

- tenant authorization and lifecycle state;
- ID uniqueness and referential integrity;
- graph version preconditions and idempotency;
- reciprocal ontology hierarchy;
- evidence offsets and excerpt hashes;
- edge direction and endpoint-type rules;
- node-type-specific `attributes` schemas;
- confidence caps and review requirements;
- no rejected claim used as supporting evidence;
- no cross-graph access outside explicit scope;
- patch dependency validity and size limits;
- conditional SavedGraph snapshot rules;
- source storage access and deletion tombstones; and
- safety/intended-use policy.

## 19. Compatibility policy

- Patch release: descriptions, examples, and non-semantic corrections only.
- Minor release: optional fields or enum values added only when all consumers use tolerant version negotiation; otherwise publish a new entry schema.
- Major release: removals, renamed fields, changed meaning, tightened constraints that invalidate existing data, or altered identity semantics.
- Producers declare schema version in Metadata and publish only instances valid under that version.
- Consumers reject unsupported major versions, preserve recognized extensions, and never guess semantics for unknown core fields.
- Stored canonical entities retain the schema version under which they were created; migrations create a new entity version and audit record.

## 20. Security and privacy rules

- Story text, node descriptions, evidence excerpts, chat text, knowledge content, and inspector descriptions are sensitive payloads and must never enter ordinary logs.
- Resource IDs do not grant access.
- `workspace_id` must be checked before hydration, search, vector retrieval, and serialization.
- `storage_ref` is opaque and must not be exposed as a public object-store path.
- `extensions` cannot bypass schema, authorization, evidence, or safety rules.
- External URLs in SavedReference are inert references; the AI must not fetch them without a separate user-authorized ingestion flow.
- Inspector actions are server-authoritative.
- Deleted/deleting lifecycle states block normal reads even while physical deletion continues.

