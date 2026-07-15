# Human Atlas — Database Architecture

**Version:** 2.0.0  
**Canonical DDL:** [`database/postgresql/001_core_schema.sql`](./database/postgresql/001_core_schema.sql)  
**Primary system of record:** PostgreSQL-compatible relational cluster  
**Object storage provider:** Cloudflare R2 (S3-compatible; zero egress fees; private buckets)  
**Scale objective:** Millions of graphs, billions of graph objects, workspace-local low-latency expansion, complete history, and future collaboration

> **Architecture change (v2.0):** WAL amplification from per-commit full snapshots is resolved — the hot commit path now writes **per-operation typed deltas** only; full snapshots are written async every 100–500 commits to **Cloudflare R2**. Branching (Phase 3) is deferred. The `knowledge_current` table is not deployed in MVP. An `ai_job_dispatch_queue` is added for fan-out isolation.

---

## 1. Executive architecture

Human Atlas should use a relational canonical store, not a graph database as the first source of truth. The workload is dominated by:

- single-workspace authorization;
- graph metadata and dashboard lists;
- one- and two-hop neighborhood expansion;
- typed filters and timelines;
- atomic review of bounded graph patches;
- evidence and source joins;
- version history;
- search/retrieval projections; and
- whole-workspace export/deletion.

These operations fit PostgreSQL well when adjacency is indexed in both directions and queries remain bounded. A specialized graph database may later serve as a rebuildable analytical projection for deep traversals, but making it canonical would complicate transactions, evidence joins, versioning, tenant isolation, deletion, and operational recovery.

The design combines:

1. **workspace-level routing and physical sharding;**
2. **hash partitioning inside each shard;**
3. **append-only commits and object revisions for history;**
4. **branch-specific current-state tables for fast reads;**
5. **transactional outbox events for projections;** and
6. **separate lexical, vector, snapshot, and memory projections.**

```mermaid
flowchart TB
    API["Graph API / transaction boundary"]
    DIR[("Global workspace directory")]

    subgraph Shard["Workspace home shard"]
        META[("Graphs, branches, ACLs")]
        CUR[("Current nodes and edges")]
        HIST[("Commits and object revisions")]
        SRC[("Story and evidence metadata")]
        MEM[("Knowledge projection")]
        OUT[("Transactional outbox")]
    end

    subgraph Derived["Rebuildable data plane"]
        FTS[("Protected lexical search")]
        VEC[("Vector retrieval")]
        OBJ[("Encrypted source/snapshot objects")]
        EXT[("External search/analytics if needed")]
    end

    API --> DIR
    DIR --> Shard
    API --> META
    API --> CUR
    API --> HIST
    API --> SRC
    API --> OUT
    OUT --> FTS
    OUT --> VEC
    OUT --> OBJ
    OUT --> EXT
```

---

## 2. Core design decisions

### 2.1 Workspace is the distribution key

Every private semantic object carries `workspace_id`. A workspace has one writable home region and physical shard. Graphs, sources, branches, nodes, edges, evidence, jobs, memory, saved views, and collaboration data for that workspace remain co-located.

This produces four critical properties:

- common graph operations do not require distributed transactions;
- tenant authorization and database pruning use the same key;
- account export/deletion is a shard-local workflow; and
- a workspace can be moved as one unit when rebalancing shards.

Do not shard by graph ID. A user connecting two of their graphs would then require cross-shard reads and transactions. Do not shard nodes and edges independently; expansion would become a network fan-out.

### 2.2 Event-sourced history, materialized current state

Pure event sourcing makes ordinary reads and expansions depend on replay. Pure mutable rows lose trustworthy history. Human Atlas needs both:

- `graph.commit`, `graph.commit_parent`, `graph.patch_set`, `graph.patch_operation`, `graph.node_revision`, and `graph.edge_revision` preserve history;
- `graph.node_current` and `graph.edge_current` materialize the current state for each branch;
- **periodic encrypted snapshots** cap restoration/replay work — snapshots are written **asynchronously** by a background worker (every 100–500 commits, or when replay byte volume crosses a threshold); and
- one database transaction updates current state, appends **per-operation typed deltas** to `graph.patch_operation`, advances the branch head, and writes outbox events.

> **P0-4 WAL fix:** Full encrypted graph snapshots are **not written inside the hot commit transaction**. Committing one patch write writes: (a) the `patch_operation` rows for that commit, (b) the outbox event, (c) the branch head update. This eliminates the WAL amplification that would result from writing a full snapshot on every commit. Background snapshot workers read from `patch_operation` history and write snapshots asynchronously.

The current tables are disposable only in the sense that they can be rebuilt from history; they remain the authoritative read projection maintained transactionally with the log.

### 2.3 Branch is part of current-state identity

> **Architecture change (v2.0):** Full multi-user branching and merge is **deferred to Phase 3**. In MVP, each graph has exactly one branch: `main`. The branch identity key `(workspace_id, graph_id, branch_id, object_id)` is maintained from day one so the data model supports branching without a migration, but the product does not expose branch creation or merge in MVP.

Current nodes and edges are keyed by:

`(workspace_id, graph_id, branch_id, object_id)`

Every branch has a head commit and monotonic sequence. A commit has one parent normally and two for a merge. Changes created against a stale base sequence are rebased or rejected; they never overwrite silently.

### 2.4 Sensitive text is encrypted outside SQL semantics

Narratives and psychological content are exceptionally sensitive. Canonical tables store:

- application-encrypted `bytea` for labels, propositions, descriptions, comments, and knowledge text;
- object-storage locators and encryption-key references for full narratives and snapshots;
- queryable non-content metadata such as type, review state, time, confidence band, and hashes; and
- content-minimized event/audit records.

Protected search projections contain decrypted search material only under a separately restricted role, retention policy, and deletion workflow. Standard logs never receive it.

### 2.5 JSONB is an extension surface, not the data model

Hot semantic fields are typed columns. JSONB is limited to:

- versioned patch-operation payloads;
- namespaced extensions;
- saved view state;
- search filter projections; and
- content-minimized event/audit metadata.

This keeps indexes predictable and schema evolution explicit. GIN indexes are used selectively for JSONB containment and full-text structures; PostgreSQL documents GIN as an inverted index appropriate for composite values such as documents and JSON keys.

---

## 3. Logical data model

```mermaid
erDiagram
    WORKSPACE ||--o{ STORY : owns
    STORY ||--o{ STORY_REVISION : versions
    STORY_REVISION ||--o{ SEGMENT : contains
    WORKSPACE ||--o{ GRAPH : owns
    GRAPH ||--o{ GRAPH_STORY : uses
    STORY ||--o{ GRAPH_STORY : sources
    GRAPH ||--o{ BRANCH : has
    BRANCH ||--o{ COMMIT : advances
    COMMIT ||--o{ COMMIT_PARENT : links
    BRANCH ||--o{ NODE_CURRENT : materializes
    BRANCH ||--o{ EDGE_CURRENT : materializes
    COMMIT ||--o{ NODE_REVISION : records
    COMMIT ||--o{ EDGE_REVISION : records
    NODE_CURRENT ||--o{ EDGE_CURRENT : endpoint
    STORY_REVISION ||--o{ EVIDENCE_LINK : supports
    NODE_CURRENT ||--o{ ONTOLOGY_LINK : maps
    GRAPH ||--o{ PATCH_SET : proposes
    PATCH_SET ||--o{ PATCH_OPERATION : contains
    GRAPH ||--o{ KNOWLEDGE_CURRENT : derives
    KNOWLEDGE_CURRENT ||--o{ KNOWLEDGE_DEPENDENCY : depends
    GRAPH ||--o{ SAVED_GRAPH : saves
    GRAPH ||--o{ CHAT_SESSION : commands
    CHAT_SESSION ||--o{ CHAT_TURN : contains
```

---

## 4. Schema-area explanations

### 4.1 `catalog`

Small integer catalogs encode node types, edge types, review states, epistemic classes, confidence bands, and sensitivity levels. Billion-row hot tables store two-byte codes instead of repeated text.

Catalog codes are immutable. A label can be deprecated but never reused for different semantics. Services and JSON contracts map codes at the database boundary.

### 4.2 `identity`

`user_account` stores the internal identity subject and lifecycle state. Credentials remain in the identity provider.

`workspace_directory` is the global routing table. It maps workspace to region and physical shard. This table belongs in a highly available control plane and is intentionally not protected by workspace RLS; only routing services may query it.

`workspace_membership` models future owner/editor/commenter/viewer roles. MVP normally has one owner.

`consent_receipt` stores purpose, policy version, decision, locale, and evidence hash. A generation job references consent through source/operation policy rather than copying consent text.

### 4.3 `source`

`story` is the logical narrative and lifecycle record.

`story_revision` is immutable. It records the encrypted object locator, hash, language, offset convention, counts, and author. Evidence always points to an exact revision, never “latest.”

`segment` stores paragraph/sentence/clause anchors. The `(revision_id, start_offset, end_offset)` index supports evidence hydration. Segment text can be encrypted in-row for fast inspection or omitted and loaded from the encrypted source object.

Full stories should not be updated in place. Editing creates another revision and updates `story.current_revision_id` transactionally after the revision exists.

### 4.4 `graph` metadata and commits

`graph.graph` stores dashboard metadata, aggregate counts, status, ontology version, and default branch.

`graph.branch` stores branch head and monotonic sequence. Main is a normal branch. `head_sequence` is the optimistic-concurrency token used by write APIs.

`graph.commit` is the immutable semantic commit envelope. Sequence is unique within a branch. `commit_parent` supports one-parent commits and two-parent merges without storing a mutable parent array.

`patch_set` and `patch_operation` preserve proposed AI/user operations and review decisions separately from committed history. An AI patch can be rejected without polluting the accepted graph.

### 4.5 Current graph state

`node_current` contains the latest object state per branch. Queryable fields support filters, timelines, retrieval, and review. Sensitive label/claim content remains ciphertext.

`edge_current` contains branch-local edges with two composite adjacency indexes:

- outgoing: `(workspace, graph, branch, from_node, state, type, to_node)`;
- incoming: `(workspace, graph, branch, to_node, state, type, from_node)`.

These indexes support fast one-hop expansion from either endpoint. `INCLUDE` columns allow common expansion results to be served with fewer heap reads.

The semantic deduplication index prevents repeated active edges with the same type, endpoints, and content hash.

### 4.6 Object history

`node_revision` and `edge_revision` contain one encrypted canonical object representation per object version and the commit that created it. They are append-only.

> **P0-4 WAL fix:** In addition to node/edge revisions, the system maintains `graph.patch_operation` rows as **typed deltas per commit** (add, update, archive, merge, split, review). These delta rows are the primary replay source. Full snapshots are written async by a background worker and are **never required to be in sync with the hot write transaction**. The commit transaction writes: patch_operation rows + outbox event + branch head update.

Object history supports:

- object inspector history;
- restore through a compensating commit;
- branch creation and merge (Phase 3);
- incident investigation;
- schema migration lineage; and
- rebuilding current tables.

Do not implement "undo" by deleting commits. Restore creates a new commit whose current state matches a previous semantic state.

### 4.7 Evidence and ontology

`evidence_link` is polymorphic over node or edge target because evidence semantics are identical and read patterns benefit from one table. The application validates target existence and graph ownership in the same commit transaction.

Indexes support both object → evidence and source segment → dependent objects. The reverse index is essential when deleting a source or recalculating every claim that depended on one segment.

`node_ontology_link` is normalized rather than an array so concept queries, version changes, and mapping review remain indexable.

### 4.8 Snapshots

`graph.snapshot` points to an encrypted compressed object in **Cloudflare R2**. A snapshot is created periodically—for example, every 100–500 commits or when replay byte volume crosses a threshold—not after every edit.

Snapshots are versioned projections. If corrupted or lost, the system rebuilds them from object history. Restoration loads the newest snapshot at or before the target commit and replays later revisions.

### 4.9 Collaboration

`graph_acl` holds durable graph-specific permissions. Workspace membership gives a ceiling; graph ACL can narrow access.

`comment` supports future review without altering semantic graph state. Comments are encrypted and can resolve independently.

Cursor position, selection, typing, and presence are short-lived and belong in Redis or a real-time service—not PostgreSQL history.

Branching plus optimistic preconditions is sufficient for asynchronous collaboration. Real-time co-editing may later add CRDT/OT for text fields, but graph semantic commits should remain the durable boundary.

### 4.10 AI orchestration

`ai_job` stores durable service state, retry information, usage, and idempotency. It intentionally omits prompt and response bodies. A `layer_skipped` boolean column records whether Layer 2 (DeepSeek-R1) was skipped for a given job.

`ai_job_dispatch_queue` is a lightweight fan-out table: when a job is created, one row per layer activity is inserted. Workers select and lock rows using `SELECT ... FOR UPDATE SKIP LOCKED` (PostgreSQL advisory-lock-free fan-out). This isolates activity scheduling from the main `ai_job` row and prevents lock contention when many jobs arrive simultaneously.

`context_manifest` and its items record which authorized resources entered a job and why. They are content-free and make retrieval auditable.

The workflow engine may have its own persistence, but Human Atlas still needs these product-facing records for user progress, audit, quotas, and deletion.

### 4.11 Memory

> **Architecture change (v2.0):** The `knowledge_current`, `knowledge_dependency`, and `knowledge_revision` tables described in v1.0 are **not deployed in MVP**. Cross-session memory construction is deferred to Phase 3. In MVP:
> - M3 proposals (unreviewed AI output) are tracked as `ai_job` state with a 7-day TTL; purge is handled by the deletion worker.
> - M4 rejection constraints are stored as `patch_operation` rows with `review_state = rejected` and a scoped fingerprint column.
>
> The reverse dependency index for stale-memory invalidation is also deferred. When Phase 3 ships, it will use the `patch_operation` typed-delta history as its upstream source.

### 4.12 Saved graphs, references, and chat

`saved_graph` stores a live saved view or pointer to an immutable snapshot, plus versioned view-state JSON. Canvas coordinates are not semantic graph fields.

`saved_reference` stores private bookmarks, evidence references, citations, cross-graph links, or inert external URLs.

`chat_session` and `chat_turn` store natural-language graph-command history. Turns may reference a durable question node and AI job. Chat text is not accepted memory.

### 4.13 Search and embeddings

`search.document` is a protected rebuildable lexical projection with `tsvector`, B-tree scope index, and GIN filter index. It supports workspace/graph filtering before result hydration.

`search.embedding` stores embeddings for multiple model versions and dimensions. Use exact nearest-neighbor search for small, highly selective workspace/graph candidate sets. Use one partial HNSW index per active model/dimension when approximate search becomes necessary.

pgvector documents that approximate HNSW trades recall for speed, filtering occurs after approximate scanning in many plans, and iterative scans can improve filtered result counts. Therefore:

- always filter by authorized workspace/graph;
- benchmark recall after filters;
- use exact search when the authorized candidate set is small;
- monitor model-specific index size and recall;
- do not mix dimensions in one indexed expression; and
- treat vector results as candidates requiring semantic/evidence verification.

At multi-billion projection scale, a dedicated search/vector platform may become cheaper and easier to operate. PostgreSQL remains canonical; the outbox can rebuild any replacement.

### 4.14 Operations and audit

`outbox_event` atomically records publication intent alongside canonical writes. A relay publishes at least once; consumers deduplicate by event ID.

`idempotency_key` prevents duplicate source submissions, patches, and exports. The same key with a different request hash is rejected.

`audit.event` stores content-minimized security/lifecycle events.

`deletion_tombstone` blocks reads immediately and tracks purge across canonical data, projections, caches, object storage, providers, and backups.

---

## 5. Write transaction

An accepted graph patch commits in one serializable or carefully locked transaction:

```mermaid
sequenceDiagram
    participant API as Graph API
    participant B as Branch row
    participant P as Patch operations
    participant C as Commit/history
    participant S as Current state
    participant O as Outbox

    API->>B: Lock branch; verify head sequence/base commit
    API->>P: Verify decisions and object preconditions
    API->>C: Insert commit and parent
    API->>C: Append node/edge revisions
    API->>S: Upsert accepted current objects
    API->>B: Advance head commit and sequence
    API->>O: Insert domain events
    API-->>API: Commit atomically
```

Recommended concurrency pattern:

1. Start transaction and set workspace RLS context locally.
2. Select branch row `FOR UPDATE`.
3. Compare requested base sequence with branch head.
4. Check each `expected_object_version`.
5. Validate patch dependencies and review requirements.
6. Allocate `sequence = head_sequence + 1`.
7. Insert commit and parent rows.
8. Append immutable revisions.
9. Insert/update current rows with object-version predicates.
10. Update graph counts and branch head.
11. Insert content-free outbox/audit records.
12. Commit.

Do not use advisory locks as the primary correctness mechanism. Branch-row locking provides durable, visible serialization. For independent branches, writes proceed concurrently.

---

## 6. Read and expansion paths

### 6.1 Graph shell

Read `graph.graph` and `graph.branch` by workspace/graph/default branch. Counts and head sequence avoid scanning objects.

### 6.2 One-hop expansion

1. Fetch selected node by full key.
2. Query outgoing and incoming edge indexes with allowed review/type filters and a hard limit.
3. Union endpoint IDs.
4. Fetch neighbor nodes by primary key or batched ID set.
5. Fetch evidence only for selected/visible objects.

The API returns a bounded neighborhood and continuation cursor. It never runs an unrestricted recursive CTE for interactive rendering.

### 6.3 Two-hop retrieval

Use bounded first-hop candidate IDs, rank/filter, then expand only the retained subset. Avoid a general two-hop join whose intermediate result can explode.

### 6.4 Timeline

Use the partial `node_timeline_idx` for accepted/edited nodes with known time. Unknown and relative time items are handled separately in the projection service.

### 6.5 Inspector

Fetch current object, evidence by target index, ontology links, adjacency, and revision history by object ID. Each query is workspace/graph scoped.

### 6.6 Search

Lexical search queries must include workspace scope and should include graph/resource filters when present. Semantic search first generates bounded candidates, then hydrates authorized canonical resources and reranks with evidence.

---

## 7. Partitioning and physical sharding

### 7.1 Two levels

**Level 1: physical shards.** The global directory maps `workspace_id` to one regional PostgreSQL shard. Each shard is an independent highly available cluster.

**Level 2: local hash partitions.** Billion-row tables are declaratively partitioned by `workspace_id`, typically 64 partitions initially and 128 for larger shards. PostgreSQL's declarative partitioning and pruning can improve performance when queries constrain the partition key.

Every primary/unique key on a hash-partitioned parent includes `workspace_id`, as required for uniqueness across partitions.

### 7.2 Why hash, not time, for current graph objects

Current node/edge queries are workspace-local, not time-range queries. Hash partitioning balances active tenants and keeps per-partition indexes smaller.

History/audit/outbox tables may use subpartitioning:

- hash by workspace at the top level;
- range by `created_at` or `occurred_at` inside each hash partition.

Use subpartitioning only when retention, vacuum, or archive operations justify its operational cost.

### 7.3 Large-tenant isolation

A workspace whose size or traffic exceeds thresholds is moved to a dedicated shard. Do not introduce a second shard key within that workspace until measurements prove one workspace cannot fit a cluster; doing so would complicate atomic graph commits.

Migration procedure:

1. create destination workspace slot;
2. bulk copy encrypted canonical rows and object references;
3. stream changes using logical decoding or application dual-write relay;
4. validate counts, hashes, heads, revisions, and tombstones;
5. fence writes briefly;
6. apply remaining changes;
7. update signed directory mapping; and
8. retain rollback window before source purge.

---

## 8. Index strategy

### Required indexes

- Graph dashboard: workspace + update time.
- Commit history: graph + branch + descending sequence.
- Patch review queue: proposed/partial only.
- Node type/state: graph + branch + type + review state.
- Node timeline: accepted/edited nodes with time.
- Edge outgoing and incoming adjacency.
- Evidence target and reverse-source dependency.
- Ontology concept to nodes.
- Knowledge reverse invalidation.
- Search full-text GIN and scope B-tree.
- Job scheduler partial index.
- Outbox unpublished partial index.
- Deletion work queue partial index.

### Index rules

- Every interactive query begins with `workspace_id` and usually graph/branch.
- Partial indexes exclude archived/rejected rows when query patterns permit.
- `INCLUDE` columns target index-only common reads but must be justified by plans.
- Avoid indexing encrypted blobs.
- Avoid a GIN index on every JSONB column; write amplification is substantial.
- Monitor unused indexes and write cost before adding new combinations.
- Create large partition indexes concurrently per child partition.

---

## 9. History, retention, and deletion

### Canonical history

- Accepted semantic revisions are append-only.
- Proposed patch operations may have shorter retention after rejection, subject to correction-recurrence and audit policy.
- Restore is compensating history.
- Schema migration creates migration commits/revisions or an auditable equivalent.

### Operational retention

- AI job operational metadata: bounded retention based on debugging and billing needs.
- Context manifests: enough to explain retrieval, with no source text.
- Outbox: archive/delete after all consumers checkpoint and replay window expires.
- Idempotency keys: expire after safe retry window.
- Search and embeddings: delete/rebuild freely after tombstone application.
- Audit: security/legal retention with strict content minimization.

### Deletion

Mass deletion is a workflow, not a synchronous cascade. The tombstone immediately blocks reads. Workers delete:

1. active jobs, sessions, shares, and caches;
2. search/vector/knowledge projections;
3. graph current/history/patch/evidence records;
4. story metadata/segments and encrypted source objects;
5. saved views/references and collaboration records;
6. outbox/analytics identifiers as policy requires; and
7. workspace identity metadata last.

Foreign keys use restrict/no automatic massive cascade so deletion progress remains resumable and observable. Backup restoration reapplies tombstones before serving traffic.

---

## 10. Row-level security and roles

Tenant tables enable and force RLS using `app.current_workspace_id()`. Each transaction sets the workspace locally after authenticating and authorizing the request.

Required database roles:

- `ha_app`: canonical read/write through approved queries; no `BYPASSRLS`.
- `ha_read`: read-only application projection role; no sensitive decrypted search access unless required.
- `ha_search_worker`: reads authorized encrypted/canonical inputs through a controlled interface and writes protected search projections.
- `ha_outbox_relay`: reads unpublished outbox and marks publication.
- `ha_deletion_worker`: controlled purge privileges plus tombstone access.
- `ha_migration`: schema migration only; not used by runtime.
- `ha_breakglass`: disabled by default, JIT, audited.

RLS is defense in depth, not the only authorization. The application verifies workspace membership, graph ACL, purpose, lifecycle state, and sensitivity before querying.

Connection pools must prevent workspace-setting leakage. Use `SET LOCAL` inside every transaction and reset/rollback before returning a connection.

---

## 11. Availability and recovery

- Multi-zone primary with synchronous or quorum durability appropriate to the provider.
- Read replicas for dashboards, history, and non-read-your-writes queries.
- Point-in-time recovery with target RPO ≤ 5 minutes.
- Target regional RTO ≤ 60 minutes.
- Encrypted object versioning for sources and snapshots.
- Quarterly restore tests validating graph heads, revision hashes, evidence anchors, RLS, and tombstones.
- Search/vector rebuild exercises from outbox/current canonical state.

Do not route a workspace's writes to two active regions. Single-writer home-region semantics avoid graph-commit conflicts and data-residency ambiguity.

---

## 12. Maintenance at billion-row scale

### Autovacuum

Current tables receive updates and need aggressive partition-specific autovacuum/analyze settings. Append-only history needs less vacuum but continued analyze and freeze management. Monitor dead tuples, freeze age, and index bloat by child partition.

### Fillfactor and HOT

Measure update patterns before changing fillfactor. Current nodes/edges may benefit from lower fillfactor if indexed fields change infrequently and ciphertext/version fields update. Immutable revision tables should remain dense.

### Statistics

Increase statistics targets for skewed fields such as node type, review state, and edge type on large partitions. Create extended statistics for correlated filter combinations only after query-plan evidence.

### Connection management

Use transaction pooling carefully because RLS context is transaction-local. Keep database connections bounded; application concurrency and AI job volume must not translate one-to-one to database sessions.

### Capacity signals

Track:

- nodes/edges/revisions per workspace and shard;
- p50/p95/p99 adjacency query latency by degree;
- graph commit lock wait and conflict rate;
- partition/index size and cache hit ratio;
- WAL volume and replica lag;
- autovacuum delay and dead tuples;
- outbox lag and dead-letter count;
- search projection lag;
- vector recall/latency by model and filter selectivity;
- snapshot replay time; and
- deletion age.

---

## 13. Scale evolution

### Phase 1: MVP to early growth

- One regional cluster, 32–64 hash partitions for large tables.
- PostgreSQL lexical search and exact vector search for small candidate sets.
- Branch/current/revision model from day one; branching **not exposed in product** (single `main` branch per graph).
- **Cloudflare R2** for narratives and async snapshots (zero egress; private buckets; S3-compatible presigned URLs for authorized downloads; not per-commit).
- `ai_job_dispatch_queue` for layer activity fan-out.
- **Not deployed in MVP:** `knowledge_current`, `knowledge_dependency`, `knowledge_revision` tables.

### Phase 2: Millions of graphs

- Multiple regional/physical shards routed by workspace directory.
- Dedicated read replicas and worker pools.
- Partial HNSW indexes per active embedding model where benchmarks justify them.
- Hot-workspace isolation and automated shard placement.
- External search projection if PostgreSQL search operations compete with canonical workloads.

### Phase 3: Billions of nodes

- Many workspace shards with automated provisioning/rebalancing.
- History subpartitioning and cold archival.
- Dedicated protected search/vector platform fed from outbox.
- Dedicated shards for exceptional tenants.
- Optional graph-analytics projection for offline multi-hop pattern research.

The canonical mutation and history model remains unchanged across phases.

---

## 14. SQL deployment notes

The core DDL defines partitioned parents first. The ordered `003_provision_core_hash_partitions.sql` migration then creates and verifies 64 matching hash remainders for every co-partitioned tenant table before writes. A modulus change is an explicit data migration; operators must not edit it as an in-place setting.

Deployment order:

1. extensions and schemas;
2. catalogs;
3. global identity/directory;
4. partitioned parents;
5. hash/subpartitions and tablespaces;
6. indexes per partition;
7. RLS/roles/grants;
8. migration verification;
9. application feature enablement.

Before production, test the DDL against the selected PostgreSQL and pgvector versions, managed-provider restrictions, partition count, encryption integration, and representative query plans. PostgreSQL's current documentation provides declarative partitioning, pruning, GIN, covering, partial, and expression indexes; their use must still be benchmarked for Human Atlas workloads.

---

## 15. Acceptance criteria

The database design is ready for implementation when:

1. Every tenant table is workspace-routed and RLS-protected.
2. A patch commit is atomic across commit, revisions, current state, branch head, counts, audit, and outbox.
3. Stale base sequences and object versions cannot overwrite newer state.
4. One-hop expansion meets p95 target on 10,000-object graphs and representative high-degree nodes.
5. History reconstruction matches current-state hashes.
6. Source deletion identifies every dependent evidence and knowledge object.
7. Search/vector results cannot cross workspace or graph authorization.
8. A projection can be deleted and rebuilt from canonical state/events.
9. Workspace export and deletion complete without full-cluster scans.
10. A workspace can be migrated between shards with verified cutover.
11. Backup restore reapplies tombstones before traffic.
12. Collaboration branch/merge conflicts are deterministic and auditable.

---

## 16. Explicitly rejected designs

- **One giant JSON graph row:** creates write contention, expensive rewrites, weak indexing, and impractical version history.
- **Canonical graph database first:** adds transaction/evidence/tenancy complexity without measured need for deep traversals.
- **Node-level random sharding:** makes every expansion a distributed fan-out.
- **Graph-ID sharding:** breaks cross-graph memory and whole-workspace lifecycle operations.
- **Full event replay for every read:** unacceptable expansion latency.
- **Mutable current tables without revisions:** cannot support trustworthy history, restore, or collaboration.
- **Arbitrary JSONB for nodes and edges:** weak typing and unpredictable indexes at billions of rows.
- **Public object-store URLs:** incompatible with sensitive-data authorization and revocation.
- **Automatic cascading account deletion:** long locks, unobservable failure, and difficult resume semantics.
- **Active-active writes for one workspace:** conflict and residency complexity exceeds product value.
- **Full encrypted snapshot on every hot commit:** WAL amplification scales with graph size; use per-operation typed deltas + async snapshot instead.
- **Branching exposed in MVP:** deferred to Phase 3; the data model supports it but the product does not.
