# Ontology Embedding Pipeline + VM Deployment Plan

## Background

The `ontology_concept_ids: []` hardcoded empty array in
[`demo-adapters.ts`](file:///Users/yashkumargols/AllProjects/human%20atlas/server/src/infrastructure/demo-adapters.ts#L279)
exists because there is no compiled, in-memory lookup table yet.

Per `HUMAN_ATLAS_AI_SERVICES.md §6`, ontology mapping is now **deterministic code** — dictionary lookup + embedding-distance filter — **not** a model call. This plan implements the full pipeline in three phases.

---

## Phase 1 — Python Embedding Pipeline (runs on Azure VM once)

> [!IMPORTANT]
> This is a **one-time offline job**. It reads the 20 YAML domain files, validates each concept, generates embeddings with `sentence-transformers`, and writes two artifacts that the Node.js server loads at boot.

### What the script produces

| Output file | Description | Est. size |
|---|---|---|
| `ontology/compiled/ontology.json` | All 500 concepts: `{ id, label, domain, tier, definition, aliases, warnings }` | ~800 KB |
| `ontology/compiled/distance_table.json` | `{ concept_id: { concept_id: cosine_distance } }` for all Tier-1 pairs; also stores the raw embedding per concept | ~3–5 MB |

### New file: [`ontology/scripts/build_embeddings.py`](file:///Users/yashkumargols/AllProjects/human%20atlas/ontology/scripts/build_embeddings.py) [NEW]

```
Steps inside the script:
1. Read ontology/manifest.yaml → domain list + tier map
2. For each domain file: parse YAML, validate required fields (id, label, definition, aliases, warnings)
3. Build concept_text = f"{label}: {definition}" for each of 500 concepts
4. Load model: sentence-transformers/all-MiniLM-L6-v2 (22M params, 80 MB, MIT license)
5. Encode all 500 concept_texts → shape (500, 384) float32
6. Compute cosine distance matrix for Tier-1 concepts only (≈125 concepts × 125 = 15,625 pairs)
7. Save ontology.json (concepts list + tier metadata)
8. Save distance_table.json { concept_id → { embedding: float[], tier1_distances: { other_id: float } } }
```

**Dependencies (installed on VM, not shipped in Node image):**
```
pip install pyyaml sentence-transformers numpy
```

**VM run command:**
```bash
cd ~/human-atlas
python3 ontology/scripts/build_embeddings.py \
  --ontology-dir ./ontology \
  --out-dir ./ontology/compiled
```

---

## Phase 2 — Node.js Ontology Index (loads artifacts at boot)

### New file: [`server/src/infrastructure/ontology-index.ts`](file:///Users/yashkumargols/AllProjects/human%20atlas/server/src/infrastructure/ontology-index.ts) [NEW]

This is a pure TypeScript module with **zero new npm dependencies**.

```typescript
// Key public API:
class OntologyIndex {
  // Called once at server boot; reads compiled JSON files into RAM
  static async load(compiledDir: string): Promise<OntologyIndex>

  // Main query path: given a free-text query, return ≤15 Tier-1 concept IDs
  // Algorithm: (1) exact label/alias dict lookup, (2) embedding cosine distance
  // ranking, (3) cap at max 15 per manifest.yaml spec
  mapQueryToConcepts(queryText: string, maxConcepts?: number): string[]

  // Given a list of extracted emotion labels (from Story Compiler output),
  // return matching Tier-1 concept IDs — used to populate ontology_concept_ids
  mapLabels(labels: string[]): string[]
}
```

**Algorithm detail:**

1. **Dict lookup (O(1)):** Normalise query words → check against a pre-built `Map<string, string>` of every label + alias → concept_id.
2. **Embedding distance (O(k)):** For any terms not found by dict, compute a pre-ranked candidate list from the distance table (pre-sorted at load time).
3. **Tier filter:** Only Tier-1 concepts are returned to AI layers (as per manifest.yaml `max_concepts_per_phase2_call: 15`).
4. **Cap:** Hard-cap at 15, matching the architecture spec.

**Memory footprint:** ~5 MB resident (500 concept objects + distance table).

---

### Modified file: [`server/src/infrastructure/demo-adapters.ts`](file:///Users/yashkumargols/AllProjects/human%20atlas/server/src/infrastructure/demo-adapters.ts) [MODIFY]

Replace the hardcoded `ontology_concept_ids: []` on line 279 with a call to the `OntologyIndex`:

```diff
- ontology_concept_ids: [],
+ ontology_concept_ids: this.ontologyIndex
+   ? this.ontologyIndex.mapQueryToConcepts(proposal.proposition)
+   : [],
```

The `OntologyIndex` instance is injected into `DemoWorkflowEngine` via constructor, and loaded in `app.ts` at startup.

---

### Modified file: [`server/src/app.ts`](file:///Users/yashkumargols/AllProjects/human%20atlas/server/src/app.ts) [MODIFY]

Add ontology index loading in both `createDemoDependencies` and `createDependencies`:

```typescript
const ontologyIndex = await OntologyIndex.load(
  process.env.ONTOLOGY_COMPILED_DIR ?? path.join(process.cwd(), "ontology/compiled")
).catch(() => null); // graceful: if artifacts absent, fall back to []
```

Pass it into `DemoWorkflowEngine` and `ProviderModelGateway`.

---

### Modified file: [`server/src/infrastructure/provider-model-gateway.ts`](file:///Users/yashkumargols/AllProjects/human%20atlas/server/src/infrastructure/provider-model-gateway.ts) [MODIFY]

Add an `ontologyIndex?: OntologyIndex` option. When the Bounded Reasoner is invoked, inject the relevant ontology slice into the context payload:

```typescript
// In reason():
if (this.ontologyIndex) {
  payload.ontology_slice = this.ontologyIndex.mapQueryToConcepts(
    JSON.stringify(input.context ?? {})
  );
}
```

This implements the "max 15 Tier-1 concepts passed to Phase 2" constraint from the architecture spec.

---

### Modified file: [`server/src/config.ts`](file:///Users/yashkumargols/AllProjects/human%20atlas/server/src/config.ts) [MODIFY]

Add one new env var:

```typescript
ontologyCompiledDir: optional(env.ONTOLOGY_COMPILED_DIR) ?? "./ontology/compiled",
```

---

## Phase 3 — Azure VM Deployment

### VM details (from `vm_key.pem`)

The `.pem` file is present; we need the VM's public IP. Based on the `.env`:
- `TEMPORAL_ADDRESS=172.190.9.136:7233` — this is the VM's IP.
- SSH user is typically `azureuser` on Azure Ubuntu VMs.

> [!IMPORTANT]
> Before executing, confirm: `ssh -i vm_key.pem azureuser@172.190.9.136 "whoami"`. If the username differs, update accordingly.

---

### 3a — Modified [`server/Dockerfile`](file:///Users/yashkumargols/AllProjects/human%20atlas/server/Dockerfile) [MODIFY]

Add a step to copy the compiled ontology artifacts into the Docker image:

```dockerfile
# In the runtime stage, after copying dist/:
COPY --chown=node:node ../ontology/compiled ./ontology/compiled
ENV ONTOLOGY_COMPILED_DIR=/app/ontology/compiled
```

This means the compiled artifacts are **baked into the image** — no volume mount needed, and the mapping is always consistent with the code version.

---

### 3b — New file: [`server/deploy.sh`](file:///Users/yashkumargols/AllProjects/human%20atlas/server/deploy.sh) [NEW]

A single shell script to orchestrate the full deploy sequence:

```bash
#!/usr/bin/env bash
# Usage: bash server/deploy.sh
# 1. Build TypeScript → dist/
# 2. Rsync server/ + ontology/compiled/ to VM
# 3. SSH into VM: docker build + docker stop old + docker run new
```

---

### 3c — New file: [`server/docker-compose.vm.yml`](file:///Users/yashkumargols/AllProjects/human%20atlas/server/docker-compose.vm.yml) [NEW]

A Compose file for the VM that maps port 4000 → 80 and loads the `.env`:

```yaml
services:
  api:
    build: .
    restart: unless-stopped
    ports:
      - "4000:4000"
    env_file: .env
    environment:
      - NODE_ENV=production
      - ONTOLOGY_COMPILED_DIR=/app/ontology/compiled
```

---

### 3d — Updated `.env` on VM

Add:
```env
ONTOLOGY_COMPILED_DIR=/app/ontology/compiled
CORS_ORIGINS=https://app.humanatlas.ai,http://localhost:3000
```

---

## Execution Order (one-go sequence)

```
Step 1 (local):
  Write ontology/scripts/build_embeddings.py

Step 2 (SSH to VM):
  pip install pyyaml sentence-transformers numpy
  git pull (or rsync ontology/ to VM)
  python3 ontology/scripts/build_embeddings.py
  → Produces ontology/compiled/ontology.json + distance_table.json

Step 3 (local):
  Write server/src/infrastructure/ontology-index.ts
  Edit demo-adapters.ts (replace [])
  Edit app.ts (load OntologyIndex at boot)
  Edit provider-model-gateway.ts (inject ontology slice)
  Edit config.ts (add ONTOLOGY_COMPILED_DIR)
  Update Dockerfile (COPY ontology/compiled)

Step 4 (SSH to VM):
  docker build -t human-atlas-api .
  docker stop human-atlas-api-old || true
  docker run -d --name human-atlas-api --restart=unless-stopped -p 4000:4000 \
    --env-file .env human-atlas-api

Step 5 (verify):
  curl http://172.190.9.136:4000/health
```

---

## Open Questions

> [!IMPORTANT]
> **Q1 — VM username:** Is the SSH user `azureuser` or something else? The `.env` shows the VM IP as `172.190.9.136`. Please confirm `ssh -i vm_key.pem azureuser@172.190.9.136 "whoami"` succeeds before execution.

> [!IMPORTANT]
> **Q2 — Deployment strategy:** Should the compiled artifacts (`ontology/compiled/`) be:
> - **Baked into the Docker image** (simplest, always consistent, larger image size ~5 MB more), or
> - **Uploaded separately as a volume** (artifacts can be refreshed without rebuilding the image)?
>
> The plan above uses option A (baked in). Change to option B if you want to be able to re-run the embedding script and hot-reload without a full redeploy.

> [!NOTE]
> **Q3 — Embedding model:** The plan uses `all-MiniLM-L6-v2` (22 MB, MIT license, no API key). If you prefer a different model (e.g., Google's `text-embedding-004` via API), the script can be adjusted — but that would require an API key and internet access on the VM during the build step.

> [!NOTE]
> **Q4 — Distance table scope:** The plan pre-computes pairwise distances **only for Tier-1 concepts** (~125 × 125 = 15,625 pairs) because only Tier-1 is passed to AI layers. Tier-2 and Tier-3 distances are computed at query time (still O(ms)). If you want all 500 × 500 pre-computed, just say so — it adds ~2 MB to the table.

---

## Verification Plan

### Automated
```bash
# After deploy:
curl http://172.190.9.136:4000/health
# Should return 200 {"status":"ok"}

# Trigger an expansion and confirm ontology_concept_ids is populated:
curl -X POST http://172.190.9.136:4000/v1/graphs/.../expand \
  -H "Content-Type: application/json" \
  -d '{"expansion_type":"causal","target_node_ids":[...]}'
# Expect: node.ontology_concept_ids is a non-empty array of concept IDs like ["emo_anger","def_repression",...]
```

### Manual
1. Confirm `docker logs human-atlas-api` shows `[ontology] Loaded 500 concepts, 125 Tier-1 embeddings`.
2. Add a console log in `OntologyIndex.mapQueryToConcepts` during testing to confirm sub-millisecond lookup time.
