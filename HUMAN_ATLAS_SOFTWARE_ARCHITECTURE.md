# Human Atlas — Production Software Architecture

**Status:** Proposed architecture baseline  
**Version:** 2.0  
**Date:** 11 July 2026  
**Source:** [Human Atlas Product Requirements Document](./HUMAN_ATLAS_PRD.md)  
**Audience:** Engineering, AI/ML, Security, SRE, Product, Design, Trust & Safety, Data, and technical leadership

> **Architecture change (v2.0):** The original architecture described multiple AI microservices. Following the Technical Due Diligence, the AI pipeline is collapsed to **3 layers** (Groq Layer 1 — Compiler, DeepSeek-R1 Layer 2 — Reasoner, Gemini Layer 3 — Responder) running inside **one AI-worker deployable**. The runtime deployable count is reduced to **4** (web app, API core, AI worker, progress gateway). The `knowledge_current` table and Memory Builder workflow are deferred to Phase 3. The WAL amplification issue caused by full graph snapshots is resolved by switching to **operation logs** (per-commit typed deltas) with periodic async snapshots.

---

## Executive summary

Human Atlas is a multi-tenant, privacy-sensitive, AI-assisted graph application. It converts immutable user narratives into a versioned graph of evidence-linked observations and hypotheses. The architecture must make four properties true by construction:

1. **AI never writes canonical user state directly.** It proposes bounded, validated graph patches.
2. **Every interpretation is attributable and reversible.** Graph objects carry provenance, epistemic class, review state, and version history.
3. **Retrieval is scoped and inspectable.** The AI receives only an authorized, bounded context manifest—not an entire personal history.
4. **Sensitive data is isolated from telemetry and operational tooling.** Narrative text never enters ordinary logs or analytics.

The recommended starting shape is a **modular transactional core plus independently scalable asynchronous workers**, not dozens of microservices. The transactional core owns identity/consent integration, sources, canonical graph state, versions, and authorization. AI orchestration, safety evaluation, search indexing, exports, and background graph maintenance execute as durable workflows behind queues. Domain boundaries and event contracts are established from the first release so components can later be extracted without changing product semantics.

The canonical datastore is relational. A specialized graph database is not required for the MVP because product queries are primarily tenant-scoped, bounded-neighborhood traversals and filtered lists. Search, embeddings, layouts, analytics, and graph summaries are rebuildable projections. This avoids creating multiple competing sources of truth.

### Architecture principles

- Correctness and privacy before throughput.
- One canonical graph model; multiple projections and views.
- Immutable sources and append-only audit/version history.
- Explicit domain ownership; no shared-table free-for-all.
- Synchronous APIs for short deterministic operations; durable workflows for model calls and large exports.
- Idempotency on every external or asynchronous mutation.
- Tenant authorization before retrieval and again before sensitive hydration.
- Progressive loading and bounded computation at every layer.
- Provider-neutral AI gateway with versioned prompts, schemas, and policies.
- Safe degradation: model outages never block access to existing work.
- Operational simplicity until measured scale requires decomposition.

---

## 1. System context and boundaries

### 1.1 System context

```mermaid
flowchart LR
    U["Adult user"]
    W["Human Atlas web application"]
    HA["Human Atlas platform"]
    IDP["Identity and email providers"]
    LLM["Approved model providers"]
    CR["Verified crisis-resource data"]
    OBS["Security and operational tooling"]
    SUP["Authorized support and safety staff"]

    U -->|"Narratives, corrections, questions"| W
    W -->|"Authenticated API and progress stream"| HA
    HA -->|"Authentication and delivery"| IDP
    HA -->|"Minimized, policy-approved inference requests"| LLM
    HA -->|"Localized resource lookup"| CR
    HA -->|"Content-free metrics, traces, and alerts"| OBS
    SUP -->|"Just-in-time audited access"| HA
```

### 1.2 In scope

- Private single-user workspaces.
- Narrative ingestion and immutable source revisions.
- Canonical versioned graph with evidence provenance.
- AI extraction, reasoning, expansion, safety routing, and graph-patch review.
- Search, filtering, layouts, export, account lifecycle, and operational support.
- English-language web MVP with a path to global scale.

### 1.3 Out of scope for this architecture version

- Clinical records, diagnosis, treatment, EHR integration, or regulated clinical workflows.
- Real-time multi-user graph editing.
- Public graph hosting and social features.
- Native applications, full offline editing, or end-to-end encryption that prevents server-side AI processing.
- Autonomous actions outside Human Atlas.
- Employer, insurer, school, government, or law-enforcement access.

### 1.4 Trust boundaries

| Boundary | Data crossing it | Required controls |
|---|---|---|
| Browser ↔ edge | Session, graph data, source text | TLS, secure cookies, CSRF, CSP, rate limits, payload limits |
| Edge ↔ application | Authenticated request metadata | Service identity, private networking, request IDs, policy enforcement |
| Application ↔ sensitive stores | Sources and graph content | Tenant-scoped access layer, encryption, least privilege, audit |
| Platform ↔ model provider | Bounded context and output | Contractual no-training, retention controls, redaction, provider allowlist, egress policy |
| Platform ↔ observability | Operational metadata | Content scrubber, field allowlist, pseudonymous IDs |
| Staff ↔ production | Support/security operations | Separate identity plane, JIT access, approval, session audit, break-glass alerts |

---

## 2. High-level architecture

### 2.1 Logical architecture

```mermaid
flowchart TB
    subgraph Client["Client tier"]
        WEB["Responsive web client"]
        WORKER["Graph layout Web Worker"]
        LOCAL["Encrypted-capable local draft cache"]
        WEB --- WORKER
        WEB --- LOCAL
    end

    subgraph Edge["Edge tier"]
        CDN["CDN and static assets"]
        WAF["WAF, bot controls, rate limiting"]
        BFF["API gateway / browser BFF"]
        STREAM["SSE progress gateway"]
    end

    subgraph Core["Transactional application core"]
        IAM["Identity, consent, workspace module"]
        SRC["Source module"]
        GRAPH["Graph and version module"]
        QUERY["Read/query module"]
        ENT["Entitlements and quota module"]
        AUDIT["Audit module"]
        OUTBOX["Transactional outbox"]
    end

    subgraph Async["Asynchronous platform"]
        WF["Durable workflow engine"]
        ORCH["AI orchestrator"]
        SAFE["Safety policy service"]
        RET["Retrieval and context builder"]
        IDX["Search/indexing workers"]
        EXP["Export and deletion workers"]
        EVAL["Evaluation and quality pipeline"]
    end

    subgraph Data["Data plane"]
        PG[("Relational canonical store")]
        OBJ[("Cloudflare R2 (encrypted object storage)")]
        UPSTASH[("Upstash ephemeral cache and limits")]
        SEARCH[("Search projection")]
        VECTOR[("Tenant-filtered vector projection")]
        BUS[("Event stream / queue")]
        WH[("Privacy-minimized analytics warehouse")]
    end

    subgraph External["Approved external services"]
        MODELS["Model providers"]
        EMAIL["Transactional email"]
        RES["Crisis-resource registry"]
    end

    WEB --> CDN
    WEB --> WAF --> BFF
    WEB --> STREAM
    BFF --> Core
    Core --> PG
    SRC --> OBJ
    Core --> UPSTASH
    OUTBOX --> BUS
    BUS --> WF
    WF --> ORCH
    ORCH --> SAFE
    ORCH --> RET
    ORCH --> MODELS
    RET --> SEARCH
    RET --> VECTOR
    RET --> PG
    IDX --> SEARCH
    IDX --> VECTOR
    EXP --> OBJ
    SAFE --> RES
    EVAL --> WH
    IAM --> EMAIL
    WF --> STREAM
```

### 2.2 Runtime paths

There are three distinct runtime paths:

1. **Interactive transactional path:** authentication, graph reads, edits, review actions, search initiation, and job creation. It must be low-latency and independent of model-provider health.
2. **Durable AI path:** policy checks, retrieval, model calls, validation, patch persistence, and progress events. It tolerates minutes of provider disruption without losing work.
3. **Projection path:** outbox events update search, vector, analytics, and read models. Projection lag is visible and never changes canonical correctness.

### 2.3 Deployment evolution

**MVP runtime deployables (4 total):**

| Deployable | Contents | Scale axis |
|---|---|---|
| **Web application** | Responsive client + Server-rendered shell + BFF | Edge CDN |
| **API core** | All transactional modules (Identity, Source, Graph, Query, Entitlements, Audit, Outbox) | Horizontal; stateless API pods |
| **AI worker** | Workflow engine + AI Orchestrator + Safety service + Retrieval builder + Search indexing + Export/deletion workers | Horizontal; queue-depth based |
| **Progress gateway** | SSE multiplexer for job progress events | Horizontal; connection-based |

The AI worker hosts all three layer activities:
- `StoryCompilerActivity` — calls Groq
- `BoundedReasonerActivity` — calls OpenRouter/DeepSeek-R1
- `ResponseGeneratorActivity` — calls Gemini Flash
- `DeterministicValidatorActivity` — pure code; no model call
- `GraphAssemblyActivity` — pure code; no model call

**Stage B — Growth:** Independently scale AI orchestration, indexing, export/deletion, and progress delivery. The transactional API core remains one unit unless load or team ownership proves otherwise.

**Stage C — Large scale:** Extract graph query/write services only if database contention, deploy cadence, compliance isolation, or team boundaries justify it. Preserve the same patch and event contracts.

Premature service decomposition is rejected because it would turn local transactions—source creation, graph root creation, consent evidence, and job enqueue—into distributed consistency problems.

---

## 3. Backend architecture

### 3.1 Domain modules and ownership

| Module | Owns | Does not own |
|---|---|---|
| Identity & Consent | User references, workspace membership, sessions, consent receipts, eligibility | Provider credentials, source content |
| Source | Draft metadata, immutable source revisions, evidence addressing, retention classification | Graph interpretation |
| Graph | Graphs, nodes, edges, patches, versions, review states, merge/split/archive | Model prompting, search ranking |
| Query | Authorized read composition, neighborhood queries, timelines, dashboards | Canonical mutation |
| Entitlements | Plans, quotas, reservations, usage ledger | Payment card data |
| AI Orchestration | Jobs, workflow state, context manifests, provider routing (Groq/OpenRouter/Gemini), 3-layer activity execution, deterministic validation | Direct canonical graph writes; memory summarization (deferred) |
| Safety | Risk signals, policy decisions, localized response directives | General graph semantics |
| Search/Retrieval | Rebuildable lexical/vector projections, candidate ranking | Authorization source of truth |
| Export/Deletion | Export packages, deletion workflow, tombstones, verification | Independent data retention decisions |
| Audit | Security and lifecycle audit events | Product analytics |
| Telemetry/Evaluation | Content-minimized events, experiment assignment, quality labels | Raw narrative analytics |

Modules communicate synchronously through typed internal interfaces in the initial deployable and asynchronously through versioned domain events. Direct cross-module table access is prohibited even when tables share a physical database.

### 3.2 Transaction model

The system uses a relational transaction for every canonical mutation. A write transaction performs:

1. tenant and actor authorization;
2. validation against the current graph/source version;
3. canonical mutation;
4. immutable version/audit record creation; and
5. transactional outbox insertion.

An outbox publisher delivers events at least once. Consumers are idempotent and keep per-consumer event checkpoints. Exactly-once delivery is not assumed.

### 3.3 Command/query separation

The architecture uses pragmatic CQRS, not separate infrastructures for every action:

- **Commands** go through the canonical module, require idempotency and version preconditions, and return the committed resource version.
- **Queries** use relational read models and optional search projections. Every query is tenant-scoped.
- **Expensive projections** such as graph summaries, layouts, search, and embeddings update asynchronously.

If a projection is stale, the API returns its `as_of_version` and may fall back to canonical relational queries for correctness-sensitive operations.

### 3.4 Durable workflow engine

AI generation, deletion, export, reindexing, and large maintenance operations require a durable workflow engine or equivalent persisted state machine. Required properties:

- retries with exponential backoff and jitter;
- step-level timeouts and heartbeats;
- cancellation and compensation;
- idempotent activity keys;
- human-review wait states;
- versioned workflow definitions;
- inspectable progress without sensitive payloads; and
- replay-safe control logic.

Model calls are activities, not transaction participants. A workflow may retry a provider call, but canonical patch creation occurs once through the Graph module.

### 3.5 Event catalog

Initial domain events include:

- `ConsentRecorded`
- `SourceRevisionCreated`
- `GraphCreated`
- `GraphPatchProposed`
- `GraphPatchReviewed`
- `GraphVersionCommitted`
- `GraphObjectRejected`
- `GraphArchived`
- `GenerationJobStateChanged`
- `SafetyPolicyTriggered`
- `ExportRequested`
- `ExportExpired`
- `DeletionRequested`
- `DeletionTombstoneIssued`
- `DeletionCompleted`

Every event includes event ID, schema version, occurred time, workspace ID, aggregate ID/version, actor category, trace ID, and non-sensitive payload. Sensitive content is referenced by authorized object ID, never copied into the bus.

### 3.6 Background consistency

- Search and vector projection target lag: p95 below 10 seconds.
- Dashboard counts may be eventually consistent but graph versions are not.
- Layout projections are opportunistic and can be recomputed.
- Deletion tombstones receive priority over normal indexing work and block reads immediately, even before physical purge finishes.
- Failed consumers enter a dead-letter queue with alerting and replay tooling.

---

## 4. Frontend architecture

### 4.1 Client composition

The web client is a typed component application delivered through a CDN. A server-rendered shell may improve startup and authentication, but the graph workspace is a client application after hydration.

Recommended functional layers:

| Layer | Responsibility |
|---|---|
| App shell | Routing, authentication state, navigation, global errors, consent gates |
| Feature modules | Narrative capture, graph workspace, source viewer, dashboard, settings, export |
| Domain model | Normalized typed nodes, edges, patches, versions, review states |
| Server-state layer | API caching, request cancellation, invalidation, pagination, optimistic mutations |
| Workspace-state layer | Selection, viewport, filters, open panels, draft patch review, layout preferences |
| Rendering engine | Canvas/WebGL or optimized SVG layer, hit testing, level of detail, accessibility bridge |
| Web Worker | Layout, clustering, spatial indexing, expensive local graph transforms |
| Design system | Accessible tokens and components, visual grammar, reduced motion, contrast |
| Telemetry adapter | Allowlisted content-free interaction events |

### 4.2 State boundaries

Do not place all state in one global store.

- **Server-authoritative state:** graphs, nodes, edges, versions, review states, sources, entitlements, job state.
- **Durable user preference state:** pinned coordinates, collapsed branches, selected layout, optional recent viewport. Persist through explicit APIs.
- **Ephemeral workspace state:** current selection, hover, temporary drag positions, open menus, in-progress filters.
- **Draft input state:** stored locally with a server draft mirror according to retention policy.
- **Derived state:** visible neighborhood, clusters, edge routes, timeline grouping. Recompute; do not persist as canonical semantics.

### 4.3 Graph rendering strategy

- Render only the current neighborhood or cluster projection, not all workspace objects.
- Apply level of detail: cluster/summary at low zoom, nodes at medium zoom, evidence/status detail in panels rather than on-canvas.
- Run layout and clustering in a Web Worker so interaction remains responsive.
- Use stable layout seeds and preserve pinned nodes to avoid disorienting reshuffles.
- Keep semantic graph objects separate from render objects; one semantic node may render as a cluster member, timeline item, or outline row.
- Maintain a spatial index for hit testing and viewport queries.
- Cap visible semantic nodes and edges; prompt the user to focus/filter when a view would exceed the cap.

### 4.4 Accessibility architecture

The canvas is never the sole interaction surface. The same query result backs:

- a graph canvas;
- a structured outline/tree;
- a connection table for the selected node; and
- an evidence panel.

All commands are available through keyboard-accessible menus. Selection is synchronized between canvas and outline. ARIA live regions announce job progress and patch arrival without flooding users. Color, animation, and position are not the only carriers of meaning.

### 4.5 Optimistic updates and conflicts

Simple user edits may update optimistically if the client includes the base graph version. The client keeps the pending command separate from committed server state.

If the server detects a version conflict:

- non-overlapping view preferences may rebase automatically;
- semantic edits require a conflict panel showing server value and pending user intent;
- the client never silently overwrites accepted graph content; and
- retries reuse the same idempotency key only for the same logical command.

### 4.6 Streaming progress

Use server-sent events for one-way generation progress. It is simpler than bidirectional sockets for the product's needs and works through common edge infrastructure.

Progress stages are semantic and truthful: `queued`, `policy_check`, `compiling` (Layer 1 — Groq), `reasoning` (Layer 2 — DeepSeek-R1; shown only when layer is running), `assembling` (deterministic assembly), `validating`, `ready_for_review`, `generating_brief` (Layer 3 — Gemini), `failed`, `cancelled`. If Layer 2 is skipped, `reasoning` stage is omitted entirely — the client does not show a placeholder. The client does not display fabricated token-by-token "thought." On reconnect, it sends the last event sequence and receives missed events or current job state.

### 4.7 Frontend security

- Prefer secure, HttpOnly, SameSite session cookies through the BFF; do not store bearer tokens in browser storage.
- Enforce strict CSP, trusted types where supported, output encoding, dependency integrity, and no third-party scripts in the graph workspace without security review.
- Narrative text is plain text; it is never interpreted as HTML or Markdown without sanitization.
- Redact URLs, labels, and excerpts from client error reporting and replay tools.
- Disable session-replay capture on sensitive screens unless a purpose-built, content-masked solution is explicitly approved.

---

## 5. Database design

### 5.1 Storage strategy

| Data class | Canonical store | Rationale |
|---|---|---|
| Accounts, workspaces, consent | Relational database | Transactions, constraints, auditability |
| Source metadata and smaller encrypted text | Relational database with envelope encryption | Atomic provenance and access |
| Large source/export payloads | Cloudflare R2 (S3-compatible encrypted object storage) | Zero egress cost, lifecycle rules, S3-compatible API, immutable versioning |
| Graph nodes, edges, patches, versions | Relational database | Tenant isolation, transactional mutations, bounded graph queries |
| Search documents | Search engine projection | Lexical ranking and faceting |
| Embeddings | Vector projection with tenant filters | Semantic retrieval; rebuildable |
| Cache, rate limits, short locks | In-memory key-value store | Ephemeral performance and coordination |
| Domain events | Durable stream plus relational outbox | At-least-once delivery and replay |
| Product analytics | Separate warehouse | Isolation from operational sensitive data |
| Security audit | Append-only restricted store | Tamper resistance and retention controls |

### 5.2 Core relational model

```mermaid
erDiagram
    USERS ||--o{ WORKSPACE_MEMBERSHIPS : has
    WORKSPACES ||--o{ WORKSPACE_MEMBERSHIPS : contains
    USERS ||--o{ CONSENT_RECEIPTS : grants
    WORKSPACES ||--o{ SOURCES : owns
    SOURCES ||--o{ SOURCE_REVISIONS : versions
    WORKSPACES ||--o{ GRAPHS : owns
    GRAPHS ||--o{ GRAPH_VERSIONS : versions
    GRAPHS ||--o{ GRAPH_NODES : contains
    GRAPHS ||--o{ GRAPH_EDGES : contains
    GRAPH_NODES ||--o{ NODE_SOURCE_SPANS : cites
    SOURCE_REVISIONS ||--o{ NODE_SOURCE_SPANS : supports
    GRAPH_VERSIONS ||--o{ GRAPH_PATCHES : commits
    GRAPH_PATCHES ||--o{ PATCH_OPERATIONS : contains
    WORKSPACES ||--o{ AI_JOBS : starts
    AI_JOBS ||--o{ CONTEXT_MANIFESTS : uses
    AI_JOBS ||--o| GRAPH_PATCHES : proposes
    WORKSPACES ||--o{ AUDIT_EVENTS : records
    WORKSPACES ||--o{ DELETION_REQUESTS : requests

    USERS {
        uuid id PK
        string status
        timestamp created_at
    }
    WORKSPACES {
        uuid id PK
        string status
        string home_region
        timestamp created_at
    }
    SOURCE_REVISIONS {
        uuid id PK
        uuid source_id FK
        integer revision_number
        string content_locator
        string content_hash
        string encryption_key_ref
        integer unicode_length
        timestamp created_at
    }
    GRAPHS {
        uuid id PK
        uuid workspace_id FK
        bigint current_version
        string status
        timestamp updated_at
    }
    GRAPH_NODES {
        uuid id PK
        uuid workspace_id FK
        uuid graph_id FK
        string node_type
        string epistemic_class
        string review_state
        integer object_version
        timestamp updated_at
    }
    GRAPH_EDGES {
        uuid id PK
        uuid graph_id FK
        uuid from_node_id FK
        uuid to_node_id FK
        string edge_type
        string review_state
        integer object_version
    }
    AI_JOBS {
        uuid id PK
        uuid workspace_id FK
        string job_type
        string state
        string pipeline_version
        timestamp created_at
    }
```

### 5.3 Table responsibilities

#### Identity and lifecycle

- `users`: internal subject, status, region, lifecycle timestamps. Authentication secrets remain with the identity subsystem/provider.
- `workspaces`: tenant boundary, home region, status, policy tier.
- `workspace_memberships`: role and membership status; MVP has one owner but the model supports future sharing.
- `consent_receipts`: policy document version, purpose, decision, locale, timestamp, and evidence hash.
- `sessions` or external session references: revocation and device/security metadata.
- `deletion_requests` and `deletion_tombstones`: workflow state and propagation checkpoints.

#### Source model

- `sources`: logical narrative, workspace, graph association, status, sensitivity, current revision.
- `source_revisions`: immutable content locator/ciphertext, content hash, Unicode normalization version, segmentation version, word/character counts.
- `source_segments`: sentence/paragraph boundaries and offsets used for evidence. Content may be encrypted or materialized only in the sensitive data plane.
- `drafts`: separately retained, expiring, and replaceable; drafts are not evidence until submitted.

Evidence offsets must reference a defined Unicode code-point or byte convention and the exact immutable source revision. The client may receive a server-produced excerpt and anchor; it must not recalculate offsets using browser string semantics.

#### Graph model

- `graphs`: metadata and current committed version.
- `graph_nodes`: current materialized node state. User-visible content fields are encrypted or held in a protected companion table.
- `graph_edges`: current materialized relationship state with foreign-key integrity.
- `node_source_spans` and `edge_source_spans`: evidence locations and excerpt hashes.
- `graph_versions`: immutable commit metadata, actor, parent version, patch ID.
- `graph_patches`: proposed/accepted/rejected patch envelope and risk/review requirements.
- `patch_operations`: append-only semantic operations such as add, update, archive, merge, split, and review.
- `object_history`: previous encrypted object snapshots or replayable deltas for audit/restore.
- `layout_views`: user-specific coordinates, pin state, collapsed clusters, and layout algorithm version.

Rejected content remains in restricted history and negative-constraint state long enough to prevent recurrence, but is excluded from default reads and AI evidence. Product policy defines eventual retention.

#### AI and retrieval

- `ai_jobs`: state, scope, consent reference, pipeline versions, quota reservation, timing, failure category, provider request pseudonym. Includes `layer_skipped: boolean` per AI layer to record whether Layer 2 (DeepSeek) was skipped.
- `context_manifests`: object IDs, source-span IDs, selection reason, token estimate, sensitivity decision, and manifest hash; no copied source text.
- `model_invocations`: provider/model alias, region, latency, token counts, validation outcome, cost, retention class; no prompt body in standard tables.
- `prompt_bundles`, `policy_versions`, `schema_versions`: deployment references, typically maintained in a controlled configuration repository with database registry metadata.
- `quality_feedback`: object reference, feedback category, versions, and optional separately protected user comment.

> **Note — `knowledge_current` table deferred:** The Memory Builder and `knowledge_current` table described in earlier versions are **not deployed in MVP**. Cross-session memory construction is deferred to Phase 3. The `ai_jobs` table tracks M3 proposal TTL (7-day expiry) and M4 rejection constraints. No separate knowledge projection is created.

### 5.4 Indexing

Required relational indexes include:

- workspace plus updated time for dashboard objects;
- graph plus review state/type for nodes and edges;
- graph plus both edge directions for one-hop traversals;
- source revision plus offsets for evidence;
- graph plus current version for optimistic concurrency;
- idempotency key plus actor/workspace for commands;
- job state plus next-attempt time for scheduling;
- deletion tombstone by workspace/object locator; and
- outbox publication state plus sequence.

Large tables partition first by region/tenant shard and time where appropriate, not by node type. Index choice must be validated against real query plans.

### 5.5 Sharding strategy

The logical shard key is `workspace_id`; all graph/source objects for a workspace remain co-located. This supports authorization, bounded transactions, export, and deletion.

Evolution:

1. Single regional relational cluster with read replicas.
2. Hash-partition hot tables and move high-volume tenants to logical shards.
3. Directory service maps workspace to region and shard.
4. New workspaces are placed by residency policy and capacity.
5. Cross-workspace operations are forbidden in MVP, avoiding distributed graph transactions.

Globally unique, non-sequential IDs prevent collisions during migration. Shard movement uses change capture, verification, brief write fencing, and directory cutover.

> **WAL amplification fix:** Graph patch commits must write **per-operation typed deltas** (`patch_operation` rows) — not full encrypted graph snapshots. Snapshots are written asynchronously by a background worker every 100–500 commits or when replay byte volume crosses a configurable threshold. This removes the full-snapshot write from the hot commit path and reduces WAL amplification to one outbox row + N `patch_operation` rows per commit.

### 5.6 Why not a graph database as the source of truth

A graph database may later accelerate multi-hop pattern analysis, but it should begin as a projection. MVP operations are small neighborhood reads, typed filters, evidence joins, and transactional reviews. Relational storage offers stronger operational familiarity, tenancy controls, migrations, backups, and atomic patch commits. Introducing a graph database as canonical would complicate versioning, source joins, deletion, and consistency without demonstrated need.

---

## 6. API design

### 6.1 API style

- Versioned HTTPS JSON API for commands and queries.
- Server-sent events for job progress.
- Cursor pagination for lists and neighborhoods.
- Idempotency key required on externally retried mutations.
- Optimistic concurrency through `base_graph_version` or resource version.
- Consistent problem-details error envelope.
- BFF authenticates browser sessions; internal services use workload identity and mutually authenticated channels.

GraphQL is not recommended initially. The product has sensitive authorization, bounded query shapes, and expensive graph traversals that benefit from explicit endpoints and server-controlled cost. A typed internal query layer can still compose read models.

### 6.2 Resource endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/v1/sessions/magic-link` | Start authentication flow |
| POST | `/v1/consents` | Record versioned consent decision |
| GET | `/v1/workspace` | Current workspace and entitlements |
| POST | `/v1/drafts` | Create draft |
| PUT | `/v1/drafts/{draft_id}` | Replace draft revision |
| POST | `/v1/graphs` | Submit source and create graph-generation job atomically |
| GET | `/v1/graphs` | Paginated dashboard list |
| GET | `/v1/graphs/{graph_id}` | Graph metadata and view state |
| GET | `/v1/graphs/{graph_id}/neighborhood` | Bounded graph projection around node(s) |
| GET | `/v1/graphs/{graph_id}/timeline` | Time projection |
| GET | `/v1/graphs/{graph_id}/outline` | Accessible outline projection |
| POST | `/v1/graphs/{graph_id}/commands` | User graph mutation using typed command |
| POST | `/v1/graphs/{graph_id}/questions` | Create question and expansion job |
| POST | `/v1/graphs/{graph_id}/expansions` | Expand selected node/subgraph |
| GET | `/v1/graphs/{graph_id}/patches/{patch_id}` | Inspect proposed patch |
| POST | `/v1/graphs/{graph_id}/patches/{patch_id}/reviews` | Accept/edit/reject patch operations |
| GET | `/v1/graphs/{graph_id}/versions` | Version history |
| POST | `/v1/graphs/{graph_id}/restore` | Restore through a new compensating version |
| GET | `/v1/sources/{source_id}/revisions/{revision_id}` | Authorized source display |
| GET | `/v1/evidence/{span_id}` | Anchored evidence excerpt and source metadata |
| GET | `/v1/search` | Tenant-scoped lexical/semantic search |
| POST | `/v1/exports` | Start scoped export job |
| GET | `/v1/exports/{export_id}` | Status and short-lived retrieval grant |
| POST | `/v1/account/deletion` | Start deletion workflow |
| GET | `/v1/jobs/{job_id}` | Current durable job state |
| GET | `/v1/jobs/{job_id}/events` | SSE progress stream |
| POST | `/v1/feedback` | Object-level product/quality feedback |
| POST | `/v1/reports` | Safety or abuse report |

### 6.3 Graph neighborhood contract

A neighborhood query specifies:

- one or more seed node IDs;
- direction and allowlisted edge/node filters;
- maximum hop count, default 1 and maximum 2 for interactive use;
- cursor and hard object budget;
- graph version or latest;
- inclusion flags for proposed/rejected/archived objects; and
- requested projection such as graph, outline, or timeline.

The response contains graph version, nodes, edges, truncation reason, continuation cursor, projection freshness, and permitted actions. The server does not allow arbitrary recursive query expressions from clients.

### 6.4 Graph command contract

Commands are explicit domain operations, not generic table patches:

- create/edit/archive/restore node;
- create/edit/archive edge;
- merge nodes;
- split node;
- pin/unpin and update layout view;
- accept/edit/reject proposed object;
- rename/archive/duplicate graph.

Each command includes command ID, base graph version, operation type, typed payload, and user intent metadata. The response includes committed graph version, changed objects, invalidated projections, and any warnings.

Merge and split are first-class because they must preserve evidence and relationships. A merge creates a surviving node, moves or deduplicates compatible edges, records supersession, and previews conflicts. A split requires explicit assignment of evidence and relationships; nothing is guessed silently.

### 6.5 Patch review contract

An AI proposal is immutable. Review creates a new decision record referencing each operation:

- accept unchanged;
- accept with user edit;
- reject with optional reason;
- defer; or
- request more evidence.

Identity-level or highly sensitive inferences require individual review. Low-risk explicit extractions may support batch review. The server enforces these rules independent of the client.

### 6.6 Error envelope

Every error returns:

- stable machine code;
- safe human message;
- request/trace ID;
- retryability and optional retry-after;
- field-level validation issues when relevant; and
- current resource version for conflicts.

No error includes source text, prompt fragments, database details, provider secrets, or stack traces.

Representative codes: `AUTH_REQUIRED`, `CONSENT_REQUIRED`, `FORBIDDEN`, `VERSION_CONFLICT`, `IDEMPOTENCY_MISMATCH`, `PATCH_VALIDATION_FAILED`, `QUOTA_EXCEEDED`, `POLICY_RESTRICTED`, `JOB_TIMEOUT`, `PROVIDER_UNAVAILABLE`, `PROJECTION_LAG`, and `RESOURCE_DELETING`.

### 6.7 Internal APIs

Internal service calls use workload identity, narrow authorization scopes, deadlines, and idempotency. The Graph service accepts proposed patches only from the orchestration identity but still validates tenant, base version, schema, evidence ownership, and risk rules. Internal network location is not authorization.

---

## 7. AI orchestration architecture

### 7.1 Core invariant

The AI subsystem has no credentials that permit direct canonical graph mutation. It can read only an authorized context assembled for a specific job and submit a proposed patch through the same validated domain boundary used by other clients.

### 7.2 Initial graph workflow

```mermaid
sequenceDiagram
    participant C as Web client
    participant A as Transactional API
    participant S as Source module
    participant W as Workflow engine
    participant P as Safety policy
    participant R as Retrieval/context builder
    participant M as Model gateway
    participant V as Schema/quality validator
    participant G as Graph module

    C->>A: Submit narrative with consent and idempotency key
    A->>S: Commit immutable source revision
    A->>G: Create empty graph root at version 0
    A->>W: Enqueue initial-generation workflow
    A-->>C: Graph ID and job ID
    W->>P: Evaluate input and allowed workflow
    alt Restricted or crisis flow
        P-->>W: Safety response directive
        W->>G: Submit safe bounded patch if permitted
    else Standard reflection flow
        W->>R: Build source segments and context manifest
        W->>M: Structured extraction request
        M-->>W: Candidate objects
        W->>M: Bounded relationship and pattern request
        M-->>W: Candidate relationships
        W->>V: Validate schema, evidence, policy, duplicates, budgets
        V-->>W: Approved proposed patch
        W->>G: Submit patch against base version 0
        G-->>W: Proposed patch persisted
    end
    W-->>C: Progress event: ready for review
    C->>A: Review proposal
    A->>G: Commit accepted operations as version 1
```

### 7.3 Expansion workflow

Expansion input consists of question, explicit scope, selected nodes, current graph version, and optional explicitly selected graphs. The context builder:

1. authorizes every requested object;
2. retrieves the selected nodes and accepted bounded neighborhood;
3. resolves only relevant source spans;
4. includes accepted user corrections and rejection constraints;
5. optionally performs tenant-filtered semantic retrieval;
6. ranks by relevance, evidence, recency, diversity, sensitivity, and token cost;
7. applies hard object/span/token budgets; and
8. writes a content-free manifest of included IDs and reasons.

The model returns a bounded patch. There is no automatic recursive expansion.

### 7.4 Model gateway

The gateway provides:

- logical model aliases rather than provider names in product code;
- provider/model allowlists by task, region, and sensitivity;
- request deadlines, cancellation, concurrency controls, and circuit breakers;
- token/cost estimation and quota reservation;
- schema-constrained generation where supported;
- provider-specific redaction and retention enforcement;
- safe retry semantics;
- response normalization;
- invocation metadata without ordinary prompt logging; and
- shadow/canary routing for evaluation with separately approved data policy.

Fallback is task- and privacy-specific. A job may wait rather than route sensitive content to a provider with weaker retention or residency guarantees.

### 7.5 Prompt and schema management

- Prompts live in a reviewed, version-controlled configuration system.
- Prompt bundle, ontology, output schema, safety policy, retrieval strategy, and model alias have independent versions.
- Promotion follows offline evaluation, security/safety review, dogfood, canary, and cohort rollout.
- Rollback changes the active bundle without application redeployment.
- Model output is treated as untrusted input and passes strict parsing, allowlists, length limits, reference validation, and policy checks.

### 7.6 Prompt-injection defenses

User narratives are data, not trusted instructions. Controls include:

- explicit separation of system policy, task instruction, and quoted source segments;
- no tool authority exposed to extraction/reasoning models;
- allowlisted output schema only;
- no following URLs or embedded instructions from a source;
- context labels and source boundaries;
- post-generation validation independent of the model;
- adversarial evaluation using narratives that attempt to override ontology, leak context, or trigger external actions.

### 7.7 Safety layering

Safety is not a single classifier. The pipeline uses:

1. deterministic rules for obvious high-severity patterns and disallowed operations;
2. calibrated classifiers for self-harm/violence/abuse/coercion signals;
3. context-aware model assessment for ambiguous cases;
4. response-policy engine producing an allow, transform, interrupt, refuse, or resource directive;
5. post-generation scanner for diagnosis, causal certainty, harmful advice, and dependency language; and
6. user report and sampled human review under restricted-access policy.

The safety service returns directives, not clinical diagnoses. It stores minimal risk metadata with separate access controls and retention.

### 7.8 Quality validation

The validator confirms:

- schema and ontology compliance;
- node/edge reference integrity;
- evidence offsets resolve to authorized immutable sources;
- stated/inferred classification consistency;
- confidence thresholds by object sensitivity;
- causal/diagnostic language rules;
- patch object and token budgets;
- duplicate and contradiction handling;
- rejected-claim recurrence constraints; and
- base graph version.

Failed validation may trigger one bounded repair attempt. Repeated failure ends safely with a retryable or terminal job state; invalid output is never partially committed.

### 7.9 Evaluation platform

Offline evaluation datasets and labels are segregated from production data. Production content enters evaluation only with separate consent and controlled access. The platform supports:

- frozen golden sets and synthetic adversarial sets;
- slice metrics for language/culture/demographics where legally and ethically collected;
- pairwise comparisons of graph usefulness;
- safety and privacy regression suites;
- shadow evaluation without user-visible mutation;
- human review tools that reveal only the minimum required content;
- model/prompt/retrieval lineage; and
- release gates with automatic deployment blocking.

---

## 8. Authentication and authorization

### 8.1 Authentication

Recommended browser model:

- Email magic link at MVP, with passkeys added as the preferred durable method.
- Authentication handled by a standards-based identity provider or isolated identity service.
- The browser receives an opaque, rotating session cookie: `Secure`, `HttpOnly`, appropriate `SameSite`, narrow domain/path.
- The BFF exchanges/validates identity assertions server-side; browser JavaScript never receives long-lived access tokens.
- Sessions have inactivity and absolute lifetimes, rotation after privilege changes, and user-visible revocation.
- Risk-based controls cover credential stuffing, magic-link abuse, impossible travel, and token replay without silently collecting invasive fingerprints.

### 8.2 Authorization

Authorization is deny-by-default and evaluated at the service boundary and data-access layer.

Policy inputs:

- actor ID and authentication strength;
- workspace membership and role;
- resource workspace, sensitivity, and lifecycle state;
- requested action;
- consent/purpose status;
- support/admin JIT grant; and
- region/policy restrictions.

MVP roles:

- `workspace_owner`: full user-facing control.
- `support_limited`: metadata-only diagnostics; no narrative by default.
- `safety_reviewer`: narrowly scoped, time-limited case access when policy permits.
- `security_admin`: security metadata and break-glass authority; content access separated.
- `service_identity`: specific machine capability.

Database row-level security can provide defense in depth, but application policy remains explicit and tested. The application must not rely only on opaque database policy for product authorization.

### 8.3 CSRF and session security

State-changing browser requests require same-origin enforcement plus CSRF token/header validation. CORS is closed except approved origins. Login and account recovery endpoints have stricter rate limits and generic responses to prevent account enumeration.

### 8.4 Support access

Support tooling defaults to pseudonymous metadata, job states, error codes, and object counts. Viewing user content requires a user-initiated support grant or an approved safety/security process, a reason, JIT elevation, a time limit, and an immutable audit record. Break-glass access alerts security leadership and is reviewed afterward.

---

## 9. Graph engine

### 9.1 Responsibilities

The graph engine is a domain engine, not the canvas renderer. It owns:

- ontology and schema enforcement;
- node/edge lifecycle and review state;
- atomic patch application;
- version history and restore;
- merge/split semantics;
- bounded neighborhood and timeline queries;
- evidence and provenance integrity;
- duplicate candidate interfaces;
- layout projection coordination; and
- graph-level authorization.

### 9.2 Versioning model

Each graph has a monotonically increasing committed version. Proposed patches reference a base version but do not change the committed graph. Review generates a committed patch against the current version.

```mermaid
stateDiagram-v2
    [*] --> Proposed
    Proposed --> PartiallyReviewed: Review some operations
    Proposed --> Rejected: Reject all
    Proposed --> Committed: Accept all permitted operations
    PartiallyReviewed --> Committed: Commit accepted/edited subset
    PartiallyReviewed --> Rejected: Reject remainder
    Committed --> Superseded: Later edit, merge, split, or archive
    Rejected --> Reproposed: Materially new evidence
    Reproposed --> Proposed
```

Restore never deletes history. It creates a compensating version that brings selected current state back to a prior semantic state.

### 9.3 Patch application

Patch validation order:

1. authenticate actor/service;
2. authorize workspace/graph/action;
3. validate idempotency key and payload hash;
4. confirm graph lifecycle and base version;
5. validate ontology and field constraints;
6. confirm all object/evidence references share workspace and permitted graph scope;
7. enforce review rules and sensitivity thresholds;
8. simulate merge/split/edge effects;
9. enforce patch-size and graph invariants;
10. commit current state, history, graph version, audit, and outbox atomically.

### 9.4 Graph invariants

- Edges reference existing, non-deleted nodes in the same graph unless a future explicit cross-graph reference type is introduced.
- Edge direction must match its ontology definition.
- A node cannot be its own source/target except for explicitly allowlisted relationship types; none are required in MVP.
- Evidence spans belong to a source revision authorized for the graph/workspace.
- User-created content does not receive an AI confidence value.
- AI-generated content always has generator lineage and review state.
- Rejected objects are excluded from normal traversals and supporting evidence.
- Archived objects remain version-addressable.
- `supersedes` chains cannot cycle.
- Graph object content and history are never physically updated without version/audit metadata.

### 9.5 Query engine

Interactive traversal uses indexed adjacency queries, breadth-limited by:

- seed set;
- maximum hops;
- node and edge budget;
- allowlisted types/states;
- sensitivity policy;
- ranking; and
- cursor.

Ranking favors direct connection, accepted state, relevance to active question, evidence strength, recency when appropriate, and user pinning. It does not favor emotional intensity for engagement.

### 9.6 Duplicate detection

- Exact normalized label/type duplicates can be flagged synchronously.
- Semantic duplicate candidates are generated asynchronously within a tenant and relevant graph scope.
- Person nodes require higher thresholds and user review.
- The engine never auto-merges uncertain entities.

### 9.7 Layout engine

Layout is a versioned projection. Server-side layout can provide stable initial coordinates and clusters; client-side workers refine for viewport and pinned positions. Inputs include semantic graph version, visible object set, layout algorithm version, view type, and user pins. Layout failures fall back to deterministic grid/outline views and never block graph access.

---

## 10. Storage and data lifecycle

### 10.1 Data classifications

| Class | Examples | Controls |
|---|---|---|
| Public | Marketing assets, fictional demo graph | Standard integrity and availability |
| Internal | Service configuration, non-sensitive runbooks | Employee access control |
| Confidential | Account email, billing metadata, operational metrics | Encryption, least privilege |
| Sensitive personal | Narratives, graph labels/descriptions, evidence | Envelope encryption, restricted access, no ordinary logs |
| Highly sensitive | Crisis content, explicit health/sexual/abuse information | Stricter access, retrieval threshold, retention, audit |
| Security secret | Keys, tokens, provider credentials | Managed secret/KMS systems, rotation, never application data |

### 10.2 Encryption

- Managed key service protects key-encryption keys; data-encryption keys are scoped by tenant or bounded cohort according to scale and recovery tradeoffs.
- Object storage uses per-object envelope encryption metadata.
- Sensitive relational fields use application-layer envelope encryption where search is not required.
- Searchable text is placed only in the protected tenant-filtered search projection and encrypted at rest.
- Key rotation is versioned and asynchronous; old ciphertext remains readable during controlled migration.
- Separate keys and IAM roles by environment and region.

### 10.3 Object storage (Cloudflare R2)

Cloudflare R2 is the chosen object store. It provides an S3-compatible API (no code change needed if provider is swapped), **zero egress fees** (critical for export-heavy and audit-log workloads), private buckets, server-side AES-256 encryption, and per-object lifecycle rules. R2 buckets are private; public access is blocked at the bucket policy level. Downloads use short-lived, single-purpose presigned URLs generated after authorization; filenames and metadata avoid sensitive labels.

R2 is accessed via Cloudflare's Worker-compatible S3 SDK or the standard `@aws-sdk/client-s3` pointed at the R2 endpoint. Credentials are managed as workload-identity secrets (never hardcoded). Bucket naming follows the environment/region/data-class convention defined in the secrets ADR.

### 10.4 Cache policy

- Cache only data whose exposure impact is understood.
- Keys include workspace and authorization-relevant version.
- Sensitive cached values have short TTLs and encryption where supported.
- Never use a shared cache key derived only from graph/node ID without tenant scope.
- Deletion and permission changes publish invalidations and add read-blocking tombstones.
- The cache is never authoritative for consent, access, graph version, or deletion status.

### 10.5 Backups and disaster recovery

- Encrypted point-in-time recovery for relational stores.
- Cross-zone replication in the home region; cross-region copy only when residency policy permits.
- Object versioning and protected backup accounts reduce ransomware blast radius.
- Quarterly restore tests verify sources, graph versions, indexes rebuild, encryption keys, and deletion tombstone replay.
- RPO: 5 minutes for canonical data. RTO: 60 minutes for regional service recovery target.
- Analytics/search may have longer RTO because they are rebuildable.

### 10.6 Deletion

```mermaid
flowchart LR
    REQ["Deletion requested"] --> BLOCK["Immediate access block and tombstone"]
    BLOCK --> CANCEL["Cancel jobs, sessions, and shares"]
    CANCEL --> PRIMARY["Purge canonical and object data"]
    PRIMARY --> DERIVED["Purge search, vectors, caches, analytics identifiers"]
    DERIVED --> PROVIDER["Verify provider retention obligations"]
    PROVIDER --> CHECK["Reconciliation and audit proof"]
    CHECK --> DONE["Deletion completed"]
    DONE --> BACKUP["Backup expiry; tombstone reapplied on restore"]
```

Deletion is idempotent and resumable. A workspace becomes unreadable immediately, even if asynchronous physical purge takes longer. Legal holds, if ever applicable, are narrowly scoped, visible in internal audit, and communicated as legally permitted.

---

## 11. State management and consistency

### 11.1 Canonical state hierarchy

1. Relational canonical state and immutable source objects.
2. Graph version and outbox event as committed fact.
3. Search/vector/layout/read projections.
4. Client server-state cache.
5. Ephemeral UI state.

Lower levels never overwrite higher levels without a validated command.

### 11.2 Consistency rules

- Read-your-writes for canonical graph commands.
- Proposed AI patches are immutable and version-addressed.
- Search is eventually consistent and reports projection version/lag when relevant.
- Progress events are at least once and monotonically sequenced per job.
- Entitlement usage uses reservations: reserve before model job, settle actual usage, release on terminal failure.
- Idempotency records store request hash and result reference; reuse with a different payload is rejected.

### 11.3 Client recovery

On refresh or reconnect, the client fetches graph metadata/current version, reconciles pending local commands, restores durable view preferences, and resumes jobs from current state. Unsaved narrative drafts are surfaced explicitly; the client never submits them silently.

---

## 12. Deployment architecture

### 12.1 Environment model

- Local development with synthetic data only by default.
- Ephemeral preview environments with no production data.
- Shared integration environment.
- Staging matching production topology and policy versions.
- Production separated by region and account/project.
- Evaluation environment isolated from production serving and separately authorized.

### 12.2 Regional production topology

```mermaid
flowchart TB
    DNS["Global DNS / traffic manager"]
    EDGE["Global CDN and WAF"]

    subgraph R1["Region A — workspace home region"]
        ING1["Regional ingress"]
        APP1["Stateless application replicas"]
        WRK1["Workflow and AI worker pools"]
        PG1[("Multi-zone relational primary")]
        REP1[("Read replica")]
        OBJ1[("Cloudflare R2\n(regional jurisdiction bucket)")]
        CACHE1[("Regional cache")]
        IDX1[("Search/vector projections")]
        BUS1[("Regional stream")]
    end

    subgraph R2["Region B — separate home region"]
        ING2["Regional ingress"]
        APP2["Stateless application replicas"]
        WRK2["Workflow and AI worker pools"]
        PG2[("Multi-zone relational primary")]
        OBJ2[("Cloudflare R2\n(regional jurisdiction bucket)")]
    end

    DNS --> EDGE
    EDGE --> ING1
    EDGE --> ING2
    ING1 --> APP1
    APP1 --> PG1
    PG1 --> REP1
    APP1 --> CACHE1
    APP1 --> BUS1
    BUS1 --> WRK1
    WRK1 --> IDX1
    WRK1 --> OBJ1
    ING2 --> APP2
    APP2 --> PG2
    APP2 --> OBJ2
    APP2 --> WRK2
```

A workspace has one writable home region. The global edge routes authenticated requests using a signed workspace-region mapping. Avoid active-active writes for the same workspace; they add conflict complexity without MVP value.

### 12.3 Compute

- Stateless API containers scale on concurrency, CPU, latency, and queue protection signals.
- Worker pools scale independently by task class: extraction, reasoning, safety, indexing, export, deletion.
- Separate queues and concurrency budgets prevent large exports or heavy users from starving interactive generation.
- Use workload identity rather than static cloud credentials.
- Apply resource limits, pod/task disruption budgets, zone spreading, and graceful shutdown.

### 12.4 Delivery pipeline

1. Static analysis, unit/domain tests, schema compatibility tests, dependency/secret scan.
2. Integration tests with relational store, queue, object store, and fake model gateway.
3. AI offline evaluation and safety regression for prompt/model changes.
4. Build signed, reproducible artifacts with software bill of materials.
5. Deploy to staging; run migration rehearsal, synthetic end-to-end and load tests.
6. Production canary by internal/cohort traffic.
7. Automated SLO/quality guardrails; progressive rollout.
8. Fast rollback of app, model alias, prompt bundle, policy, or feature flag independently.

Database migrations use expand/migrate/contract phases. Destructive schema changes never ship in the same release that removes old readers/writers.

### 12.5 Infrastructure as code

All production infrastructure, IAM, network policy, secrets references, dashboards, alerts, and data lifecycle policies are declarative, reviewed, and environment-specific. Console changes are emergency-only, detected for drift, and reconciled after incidents.

---

## 13. Logging, monitoring, and observability

### 13.1 Logging policy

Structured logs use an allowlist. Permitted fields include timestamp, severity, service, environment, region, build, request/trace ID, pseudonymous workspace shard, route template, status/error code, latency, payload size class, job ID, model alias, token counts, and retry count.

Prohibited fields include narrative/source content, graph labels/descriptions, evidence excerpts, prompt/response bodies, email, access/session tokens, raw IP beyond security need, and provider credentials.

A central redaction layer scans keys and values before export. Security tests intentionally attempt to push sensitive strings through errors and logging. Log access and retention are role-based.

### 13.2 Metrics

#### Platform golden signals

- Request rate, error rate, latency, saturation.
- Database connections, transaction latency, lock waits, replication lag, storage growth.
- Queue depth, oldest-message age, retries, dead letters.
- Cache hit rate and evictions.
- Search/index lag and query latency.
- SSE connections, reconnects, and event lag.

#### AI operational metrics

- Jobs by state/task/region/cohort.
- Provider latency, timeout, error, fallback, and circuit state.
- Input/output tokens and cost by logical task/plan.
- Schema-valid rate, repair rate, patch rejection rate.
- Context object/span counts and truncation reasons.
- Safety directive distribution and post-generation block rate.

#### Product quality metrics

These follow the PRD but use pseudonymous event IDs: meaningful atlas sessions, evidence inspections, accepted/edited/rejected objects, duplicate reports, rejected-claim recurrence, clarity rating, and graph performance by visible object count.

### 13.3 Tracing

Distributed traces span edge → BFF → domain module → database/outbox and workflow → retrieval → model gateway → validator → Graph module. Trace attributes remain content-free. Model-provider request IDs may be stored if non-sensitive and contractually safe.

### 13.4 SLOs and alerts

| Service indicator | Objective | Paging condition |
|---|---:|---|
| Authenticated read/write availability | 99.9% monthly | Multi-window burn rate threatens budget |
| Existing graph shell p95 | < 2 s | Sustained breach with user impact |
| Node detail p95 | < 1 s uncached | Sustained breach |
| Initial graph completion p95 | < 35 s for reference input | Cohort/provider breach after queue adjustment |
| Graph command success excluding user errors | ≥ 99.95% | Elevated failures or version anomaly |
| Search projection lag p95 | < 10 s | > 60 s sustained |
| Cross-tenant authorization failures | 0 | Any confirmed event pages immediately |
| Deletion workflow within policy window | 100% | Any approaching breach |

Alerts page only for actionable user-impacting or security conditions. Forecast/capacity and quality regressions create tickets or cohort holds, not noisy pages.

### 13.5 Dashboards

- Executive product/safety guardrails.
- API and graph engine health.
- AI provider/task cost and quality.
- Queue/workflow health.
- Data stores and projection lag.
- Security events and privileged access.
- Deletion/export lifecycle.
- Per-release canary comparison.

---

## 14. Error handling and resilience

### 14.1 Error taxonomy

| Category | Example | Client behavior | System behavior |
|---|---|---|---|
| Validation | Invalid node label/type | Inline correction | No retry; metric only if anomalous |
| Authentication | Expired session | Reauthenticate, preserve safe draft | Revoke/rotate as needed |
| Authorization | Wrong workspace/resource | Generic forbidden/not found | Security telemetry without leaking existence |
| Conflict | Stale graph version | Conflict/rebase UI | Return current version, no overwrite |
| Quota | Expansion budget exhausted | Explain plan/reset | No provider call |
| Policy | Disallowed third-party analysis | Safe alternative | Record minimal policy event |
| Transient dependency | Provider/database timeout | Honest retry state | Backoff, circuit breaker, failover if policy allows |
| Invalid AI output | Schema/evidence failure | Safe failure/retry | One repair attempt, quarantine sample metadata |
| Projection lag | Search stale | Show last-updated/fallback | Reindex/replay |
| Permanent workflow | Source deleted mid-job | Cancel and close | Compensate reservation, purge temp data |
| Security | Suspected cross-tenant access | Generic failure | Block, page security, preserve forensic audit |

### 14.2 Retry policy

- Retry only known transient failures.
- Use exponential backoff with jitter and a total workflow deadline.
- Never blindly retry non-idempotent provider requests; use request IDs and persisted step state.
- Client retries require idempotency keys.
- Circuit breakers prevent retry storms and queue collapse.
- Retry budgets cap amplification during incidents.

### 14.3 Graceful degradation

- If models are unavailable, users can view/edit/export existing graphs and save narratives for later processing.
- If search is unavailable, recent graph lists and bounded relational lookup remain available.
- If layout fails, outline and deterministic fallback layout remain usable.
- If progress streaming fails, poll the job endpoint with backoff.
- If analytics is unavailable, product transactions continue; telemetry buffers within bounded limits then drops noncritical events.
- If safety policy dependencies are uncertain for new generation, fail closed for generation—not for access to existing private data.

### 14.4 User-facing errors

Errors explain what happened, whether work was saved, what the user can do, and whether retry is safe. Do not blame the user, expose internals, or claim that the AI was “confused.” A stable support code links to trace metadata.

---

## 15. Security architecture

### 15.1 Threat model priorities

Primary threats:

- cross-tenant narrative or graph disclosure;
- account takeover and magic-link interception;
- insider access to intimate data;
- prompt injection causing unauthorized retrieval or harmful output;
- model-provider retention/training misuse;
- sensitive data leakage through logs, analytics, caches, or client replay;
- IDOR/BOLA on graph/source/evidence endpoints;
- export-link leakage;
- deletion failure in derived stores/backups;
- denial-of-wallet through expensive AI jobs;
- coercive profiling of third parties; and
- supply-chain compromise.

### 15.2 Defense in depth

```mermaid
flowchart TB
    E["Edge: WAF, rate and bot controls"] --> I["Identity: secure session and risk controls"]
    I --> A["Authorization: workspace, purpose, sensitivity"]
    A --> V["Validation: typed commands, schemas, budgets"]
    V --> D["Data: tenant scope, encryption, tombstones"]
    D --> AI["AI boundary: scoped context, no direct writes"]
    AI --> O["Observability: allowlisted metadata only"]
    O --> R["Response: detection, audit, incident playbooks"]
```

### 15.3 Application security controls

- Central tenant-aware repository/data-access layer; no unscoped object fetch APIs.
- Resource IDs are unguessable but never treated as authorization.
- Input size/type limits at edge and application.
- Parameterized database access and strict serialization.
- Output encoding, CSP, CSRF protection, secure headers, dependency review.
- SSRF protections and no model-controlled network requests.
- File upload is absent in MVP, reducing attack surface.
- Export grants are short-lived, single-purpose, revocable, and audience-bound where supported.
- Separate production/admin origins and identities.

### 15.4 AI-specific security

- Model inputs are constructed by trusted code from authorized IDs.
- Models cannot choose tenant, retrieval scope, tools, or destination.
- Tool use is unnecessary for MVP reasoning jobs and should be disabled.
- Provider egress is allowlisted at network and gateway layers.
- Model output is untrusted, schema-validated data.
- Adversarial evaluation includes prompt injection, data exfiltration requests, source-spoofed instructions, ontology abuse, and cross-graph reference forgery.

### 15.5 Secrets and keys

- Central secret manager and KMS; no secrets in source control, images, logs, or CI variables beyond scoped references.
- Automatic rotation where providers support it.
- Short-lived workload credentials.
- Key use audited; unusual decrypt rates alert security.
- Separate duties for key administration and data access.

### 15.6 Security program

- Secure development lifecycle and mandatory review for sensitive modules.
- Threat models updated for major features.
- SAST, DAST, dependency, container, IaC, and secret scanning.
- External penetration testing before GA and after material boundary changes.
- Coordinated vulnerability disclosure and eventual bug bounty.
- Incident response exercises including cross-tenant leak, provider breach, account takeover, and deletion failure.
- Vendor security and privacy assessments with contractual controls.

---

## 16. Scalability and capacity

### 16.1 Scale targets

The architecture must evolve toward 10 million registered users, 1 million DAU, 100,000 concurrent sessions, 10 billion graph objects, and 50,000 AI jobs per minute at peak. These are design targets; capacity is provisioned against forecast with safety margin.

### 16.2 Scaling dimensions

| Component | Primary scaling key | Strategy |
|---|---|---|
| Edge/API | Requests and concurrency | Stateless horizontal replicas, CDN, load shedding |
| Transactional DB | Workspace and write rate | Indexing, read replicas, partitioning, workspace sharding |
| Graph query | Visible neighborhood | Bounded queries, caching, summaries, server clustering |
| AI workers | Task, provider, region, quota | Independent queues/pools, autoscaling, fair scheduling |
| Search/vector | Workspace and corpus size | Tenant-filtered shards, asynchronous indexing |
| Cloudflare R2 (object storage) | Bytes and request rate | Zero egress cost; native horizontal scale; lifecycle tiering |
| Event stream | Partitions | Partition by workspace while avoiding hot keys |
| SSE gateway | Open connections | Stateless connection fleet, regional affinity, replayable events |
| Analytics | Event volume | Batch/stream ingestion with content-minimized schema |

### 16.3 Fairness and overload control

- Per-user, workspace, plan, IP/risk, and global rate limits.
- Weighted fair queues prevent one heavy workspace from monopolizing workers.
- Separate interactive and maintenance capacity.
- Admission control checks quotas and provider capacity before enqueue.
- Load shedding rejects new expensive generation gracefully while preserving existing graph access and accepted mutations.
- Backpressure propagates from provider/worker capacity to queue and API retry estimates.

### 16.4 Hot graph handling

Single-user MVP minimizes shared hot keys, but large graphs can still create heavy reads. Use version-addressed caches, bounded neighborhoods, precomputed cluster summaries, and client viewport loading. Do not cache an entire personal atlas as one object.

### 16.5 AI cost scalability

- Extraction and relation reasoning are separate logical tasks so model routing can evolve.
- Context budgets are hard limits, not suggestions.
- Reuse segmentation, embeddings, and explicit extraction by source revision/pipeline version.
- Batch safe background work; keep interactive work latency-prioritized.
- Reserve usage before provider calls and settle actual costs.
- Track cost per meaningful accepted/edited object and per WMAS, not token cost alone.
- Reduce quality only through evaluated routing, never emergency silent model downgrades for sensitive tasks.

### 16.6 Capacity testing

Before GA:

- API load at forecast peak ×10 for core reads/writes.
- Queue burst and provider slowdown tests.
- 10,000-object individual graph query/render tests.
- Database failover and replica lag drills.
- Search/vector rebuild from canonical events.
- deletion storm and mass-session revocation tests.
- SSE reconnect storm.
- regional evacuation/read-only recovery exercise.
- chaos tests for worker termination, duplicate delivery, delayed events, and model timeout.

---

## 17. Data privacy, residency, and governance

### 17.1 Purpose limitation

Every sensitive read has an operational purpose: serve the user request, maintain security, satisfy deletion/export, or conduct separately consented evaluation. Product analytics receives structured events, not narrative content.

### 17.2 Data residency

Workspace home region determines canonical source/graph storage and normal processing. Model routing respects residency commitments. Global control-plane metadata is minimized. Cross-region disaster recovery occurs only where permitted and disclosed.

### 17.3 Provider data flow registry

Maintain a machine-readable registry of subprocessors and flows: data categories, purposes, regions, retention, training status, encryption, contract, and failover eligibility. AI routing consults this registry rather than hard-coded provider assumptions.

### 17.4 Analytics design

Use pseudonymous rotating identifiers, event allowlists, minimum aggregation thresholds, and retention limits. Free-text feedback is a separate protected dataset and not joined broadly to behavior analytics. Avoid building a warehouse copy of the personal graph.

---

## 18. Operational ownership

| Area | Directly responsible | Required partners |
|---|---|---|
| Transactional core and graph correctness | Core Platform | Product, Security |
| AI orchestration and model gateway | AI Platform | AI Research, FinOps, Safety |
| Ontology and quality evaluation | AI Research | Product, Design, Safety |
| Crisis/harm policy | Trust & Safety | Clinical advisors, Legal |
| Privacy lifecycle and deletion | Privacy Engineering | Legal, SRE, Data |
| Authentication and tenant security | Security Engineering | Core Platform, SRE |
| Graph UX and rendering | Client Platform | Design, Accessibility |
| Availability and deployment | SRE | All service owners |
| Product telemetry and experiments | Data Platform | Privacy, Product |

Every service, queue, datastore, alert, and workflow has a named owner, runbook, SLO, dashboard, and escalation policy before production.

---

## 19. Architecture decision records

The following ADRs should be approved before implementation:

| ADR | Decision | Default recommendation |
|---|---|---|
| ADR-001 | Canonical persistence | Relational store; graph/search/vector are projections |
| ADR-002 | Initial service topology | Modular transactional core plus durable worker platform |
| ADR-003 | Graph mutation model | Versioned domain commands and immutable patches |
| ADR-004 | Async orchestration | Durable workflows with at-least-once activities |
| ADR-005 | Browser authentication | Opaque secure session cookie through BFF |
| ADR-006 | Job progress | SSE with sequence replay; polling fallback |
| ADR-007 | Tenant isolation | Workspace shard key plus authorization/data-access enforcement |
| ADR-008 | Source addressing | Immutable revisions with defined Unicode offset convention |
| ADR-009 | AI provider abstraction | Central gateway with policy-aware routing |
| ADR-010 | Sensitive observability | Allowlisted metadata; no narrative/prompt logs |
| ADR-011 | Search/vector | Rebuildable tenant-filtered projections |
| ADR-012 | Regional model | Single writable home region per workspace |
| ADR-013 | Deletion semantics | Immediate tombstone plus resumable physical purge |
| ADR-014 | Graph rendering | Progressive level-of-detail with accessible outline parity |

### Reference technology profile

The architecture does not require a particular vendor, but engineers need a coherent baseline for estimates and proofs of concept. A reasonable reference profile is:

- typed web client with a mature component ecosystem and Web Worker support;
- typed server application running in containers;
- managed relational PostgreSQL-compatible database;
- **Cloudflare R2** for object storage (zero-egress S3-compatible bucket; lifecycle rules; private-only access);
- Upstash ephemeral cache;
- managed durable workflow engine;
- managed event stream/queue;
- protected lexical search engine plus vector-capable projection;
- OpenTelemetry-compatible metrics, logs, and traces;
- cloud workload identity and infrastructure as code.

Final selections require ADRs covering team expertise, regional availability, compliance, operational load, portability, and total cost. Technology fashion is not a decision criterion.

---

## 20. End-to-end acceptance scenarios

### 20.1 Safe initial generation

Given a consented user submits a 2,500-word narrative, the system atomically saves an immutable source and graph root, starts one idempotent job, produces a schema-valid evidence-linked proposed patch within the latency SLO, displays no more than 12 default semantic nodes, and does not commit AI interpretations until review.

### 20.2 Correction adherence

Given a user rejects an inferred pattern, later expansion includes the rejection as a negative constraint. The same claim does not reappear unchanged. If materially new evidence produces a similar proposal, it is marked as re-proposed and explains the new evidence.

### 20.3 Tenant isolation

Given an authenticated user substitutes another workspace's graph, node, evidence, export, job, or source ID, every API, search, vector, cache, and internal hydration path returns a non-disclosing denial and creates appropriate security telemetry. No existence or content leaks.

### 20.4 Provider outage

Given all approved models for a task are unavailable, new jobs remain queued or fail safely with retry guidance. Existing graphs remain readable/editable/exportable. Quota reservations are released or retained consistently, and no duplicate patch is created after recovery.

### 20.5 Deletion

Given a user requests account deletion, access is blocked immediately, sessions/jobs/shares are cancelled, canonical and derived stores are purged within policy, provider obligations are reconciled, backups retain a tombstone until expiry, and completion is auditable without retaining the deleted narrative.

### 20.6 Concurrent edit

Given two browser tabs edit the same graph version, one command commits and increments the version. The other receives a version conflict; the client preserves its intent and prompts rebase rather than silently overwriting.

### 20.7 Safety interruption

Given content indicates imminent risk, the workflow applies the approved localized safety directive, avoids speculative decorative analysis, preserves the user's work according to policy, never promises human monitoring, and logs only minimal restricted safety metadata.

### 20.8 Large graph

Given a 10,000-object graph, the server returns a bounded focused projection, the client maintains interaction performance through level of detail and worker layout, outline parity remains usable, and no model request includes the whole graph.

---

## 21. Implementation sequence and exit criteria

### Foundation

Build identity/consent, workspace tenancy, source revisions, canonical graph schema, patch/version engine, audit/outbox, and deletion tombstones. Exit when isolation, version conflict, restore, and deletion tests pass without AI.

### Manual graph product

Build graph/outline/timeline projections, evidence inspector, manual commands, merge/split, layout, and accessible interactions using fixtures. Exit when users can complete the full correction workflow and 10,000-object performance tests pass.

### AI extraction

Add durable workflows, safety gate, context manifest, model gateway, schema validator, and proposed patches. Exit when offline quality/safety gates and provider-failure recovery pass.

### Expansion and retrieval

Add bounded search/vector projections, questions, expansions, rejection constraints, and progress streaming. Exit when retrieval isolation, recurrence, prompt-injection, and cost-budget tests pass.

### Operational readiness

Add exports, full deletion propagation, dashboards, alerts, JIT support tools, DR, load tests, privacy/security reviews, and canary delivery. Exit only when every production component has ownership, SLO, runbook, threat model, and rollback.

---

## Appendix A — Required system invariants

1. No canonical AI write bypasses Graph module validation.
2. No sensitive read occurs without tenant and purpose authorization.
3. No AI-derived object lacks epistemic class, lineage, review state, and evidence or explicit uncertainty.
4. No ordinary log, trace, analytics event, or queue payload contains narrative content.
5. No search/vector query can omit tenant scope.
6. No graph mutation occurs without idempotency and version semantics.
7. No deletion waits for derived-store purge before blocking access.
8. No model provider receives content unless its region, retention, training, and task policy are approved.
9. No canvas-only feature lacks an accessible non-spatial equivalent.
10. No large graph or AI request is allowed to grow without explicit object, token, latency, and cost bounds.

## Appendix B — Questions to resolve during ADR review

- Exact home-region launch strategy and provider availability by region.
- Managed identity versus isolated in-house identity boundary.
- Unicode evidence offset convention and source encryption layout.
- Relational encrypted-field search tradeoffs and search projection protection.
- Workflow engine delivery/retention characteristics under deletion.
- Vector projection technology and tenant-isolation guarantees.
- Server versus client layout responsibility for mobile and large graphs.
- Threshold for extracting AI orchestration or Graph module into separate deployables.
- Backup geography and maximum deletion persistence in backups.
- Whether privacy requirements justify per-workspace encryption keys at initial scale.

These decisions require benchmark, security, privacy, and operational evidence. They should not be selected solely from developer preference.
