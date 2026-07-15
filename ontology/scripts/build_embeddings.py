#!/usr/bin/env python3
"""Offline ontology embedding pipeline.

Reads the 20 YAML domain files under ontology/concepts/, validates every
concept against ontology/schema.yaml's required fields, embeds each concept
with a local sentence-transformers model, and writes two compiled JSON
artifacts that the Node.js server loads once at boot
(server/src/infrastructure/ontology-index.ts):

  ontology/compiled/ontology.json        -- concept metadata (id, label,
                                             domain, tier, definition,
                                             aliases, warnings)
  ontology/compiled/distance_table.json  -- per-concept embeddings plus a
                                             pre-sorted Tier-1 x Tier-1
                                             cosine-distance table

This is a one-time (or on-demand) offline job. It is never imported by the
running API; the API only reads its JSON outputs.

Usage:
    python3 ontology/scripts/build_embeddings.py \\
        --ontology-dir ./ontology \\
        --out-dir ./ontology/compiled

Dependencies (install where this script runs; never shipped in the Node
image):
    pip install -r ontology/scripts/requirements.txt
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import yaml

REQUIRED_CONCEPT_FIELDS = [
    "id",
    "label",
    "domain",
    "definition",
    "aliases",
    "parent_concepts",
    "child_concepts",
    "related_concepts",
    "real_world_examples",
    "book_refs",
    "research_refs",
    "warnings",
    "common_misconceptions",
]

DEFAULT_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
TIER1_KEY = "tier_1_core"


class OntologyValidationError(ValueError):
    """Raised when a domain file or the manifest fails validation."""


def _numpy():
    # Imported lazily so `--validate-only` runs (CI, pre-flight checks) don't require numpy/torch.
    import numpy as np

    return np


def load_yaml(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as handle:
        return yaml.safe_load(handle)


def load_manifest(ontology_dir: Path) -> dict:
    manifest_path = ontology_dir / "manifest.yaml"
    if not manifest_path.exists():
        raise OntologyValidationError(f"manifest not found: {manifest_path}")
    return load_yaml(manifest_path)["ontology"]


def domain_tier_map(manifest: dict) -> dict[str, str]:
    """Tiers are declared per-domain in manifest.yaml, not per-concept."""
    mapping: dict[str, str] = {}
    for tier_name, tier_info in manifest["tier_classification"].items():
        for domain_id in tier_info.get("domains", []):
            if domain_id in mapping:
                raise OntologyValidationError(f"domain {domain_id!r} is assigned to more than one tier")
            mapping[domain_id] = tier_name
    return mapping


def load_concepts(ontology_dir: Path, manifest: dict, tier_by_domain: dict[str, str]) -> list[dict]:
    concepts: list[dict] = []
    seen_ids: set[str] = set()

    for domain_entry in manifest["domains"]:
        domain_id = domain_entry["id"]
        file_path = ontology_dir / domain_entry["file"]
        if not file_path.exists():
            raise OntologyValidationError(f"domain file not found: {file_path}")

        tier = tier_by_domain.get(domain_id)
        if tier is None:
            raise OntologyValidationError(f"domain {domain_id!r} has no tier assignment in manifest.yaml")

        payload = load_yaml(file_path)
        domain_concepts = payload.get("concepts", [])
        expected_count = domain_entry.get("concept_count")
        if expected_count is not None and len(domain_concepts) != expected_count:
            raise OntologyValidationError(
                f"{file_path}: expected {expected_count} concepts, found {len(domain_concepts)}"
            )

        for concept in domain_concepts:
            missing = [field for field in REQUIRED_CONCEPT_FIELDS if field not in concept]
            if missing:
                raise OntologyValidationError(
                    f"{file_path}: concept {concept.get('id', '<unknown>')!r} is missing fields: {missing}"
                )
            concept_id = concept["id"]
            if concept_id in seen_ids:
                raise OntologyValidationError(f"duplicate concept id: {concept_id!r}")
            if concept["domain"] != domain_id:
                raise OntologyValidationError(
                    f"{concept_id!r}: domain field {concept['domain']!r} does not match file domain {domain_id!r}"
                )
            seen_ids.add(concept_id)
            concepts.append(
                {
                    "id": concept_id,
                    "label": concept["label"],
                    "domain": domain_id,
                    "tier": tier,
                    "definition": concept["definition"],
                    "aliases": concept.get("aliases", []),
                    "warnings": concept.get("warnings", []),
                }
            )

    expected_total = manifest.get("concept_count")
    if expected_total is not None and len(concepts) != expected_total:
        raise OntologyValidationError(f"expected {expected_total} total concepts, found {len(concepts)}")

    return concepts


def build_concept_text(concept: dict) -> str:
    return f"{concept['label']}: {concept['definition']}"


def cosine_distance_matrix(embeddings: "np.ndarray") -> "np.ndarray":
    np = _numpy()
    norms = np.linalg.norm(embeddings, axis=1, keepdims=True)
    norms[norms == 0] = 1e-12
    normalized = embeddings / norms
    similarity = normalized @ normalized.T
    similarity = np.clip(similarity, -1.0, 1.0)
    return 1.0 - similarity


def encode_concepts(concepts: list[dict], model_name: str) -> "np.ndarray":
    # Imported lazily so `--help` and --validate-only runs don't require torch/numpy.
    np = _numpy()
    from sentence_transformers import SentenceTransformer

    print(f"[build_embeddings] loading model {model_name} ...")
    model = SentenceTransformer(model_name)

    texts = [build_concept_text(concept) for concept in concepts]
    started_at = time.time()
    embeddings = model.encode(
        texts,
        batch_size=32,
        show_progress_bar=True,
        convert_to_numpy=True,
        normalize_embeddings=False,
    )
    embeddings = np.asarray(embeddings, dtype=np.float32)
    elapsed = time.time() - started_at
    print(f"[build_embeddings] encoded {len(texts)} concepts in {elapsed:.1f}s (dim={embeddings.shape[1]})")
    return embeddings


def build_ontology_payload(manifest: dict, concepts: list[dict], model_name: str, embedding_dim: int, tier1_count: int) -> dict:
    return {
        "ontology_id": manifest["id"],
        "ontology_version": manifest["version"],
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "model": model_name,
        "embedding_dimension": embedding_dim,
        "concept_count": len(concepts),
        "tier1_concept_count": tier1_count,
        "concepts": [
            {
                "id": concept["id"],
                "label": concept["label"],
                "domain": concept["domain"],
                "tier": concept["tier"],
                "definition": concept["definition"],
                "aliases": concept["aliases"],
                "warnings": concept["warnings"],
            }
            for concept in concepts
        ],
    }


def build_distance_payload(concepts: list[dict], embeddings: "np.ndarray", model_name: str) -> dict:
    tier1_indices = [index for index, concept in enumerate(concepts) if concept["tier"] == TIER1_KEY]
    tier1_ids = [concepts[index]["id"] for index in tier1_indices]
    tier1_embeddings = embeddings[tier1_indices]
    distances = cosine_distance_matrix(tier1_embeddings)
    print(f"[build_embeddings] computed a {len(tier1_ids)}x{len(tier1_ids)} Tier-1 distance matrix")

    tier1_distances: dict[str, dict[str, float]] = {}
    for row, concept_id in enumerate(tier1_ids):
        neighbours = {
            tier1_ids[col]: round(float(distances[row, col]), 6)
            for col in range(len(tier1_ids))
            if col != row
        }
        # Pre-sort ascending by distance so the Node loader can take the
        # top-K nearest neighbours without re-sorting at request time.
        tier1_distances[concept_id] = dict(sorted(neighbours.items(), key=lambda item: item[1]))

    return {
        "model": model_name,
        "embedding_dimension": int(embeddings.shape[1]),
        "tier1_concept_ids": tier1_ids,
        "embeddings": {concept["id"]: embeddings[index].tolist() for index, concept in enumerate(concepts)},
        "tier1_distances": tier1_distances,
    }


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--ontology-dir", default="./ontology", type=Path, help="Root ontology/ directory containing manifest.yaml")
    parser.add_argument("--out-dir", default="./ontology/compiled", type=Path, help="Directory to write ontology.json and distance_table.json")
    parser.add_argument("--model", default=DEFAULT_MODEL, help=f"sentence-transformers model id (default: {DEFAULT_MODEL})")
    parser.add_argument("--validate-only", action="store_true", help="Parse and validate the ontology without loading a model or writing output")
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    ontology_dir: Path = args.ontology_dir.resolve()
    out_dir: Path = args.out_dir.resolve()

    print(f"[build_embeddings] reading ontology from {ontology_dir}")
    manifest = load_manifest(ontology_dir)
    tier_by_domain = domain_tier_map(manifest)
    concepts = load_concepts(ontology_dir, manifest, tier_by_domain)
    tier1_count = sum(1 for concept in concepts if concept["tier"] == TIER1_KEY)
    print(f"[build_embeddings] validated {len(concepts)} concepts across {len(manifest['domains'])} domains ({tier1_count} Tier-1)")

    if args.validate_only:
        print("[build_embeddings] --validate-only set; skipping embedding and file output")
        return 0

    embeddings = encode_concepts(concepts, args.model)

    out_dir.mkdir(parents=True, exist_ok=True)
    ontology_payload = build_ontology_payload(manifest, concepts, args.model, int(embeddings.shape[1]), tier1_count)
    distance_payload = build_distance_payload(concepts, embeddings, args.model)

    ontology_path = out_dir / "ontology.json"
    distance_path = out_dir / "distance_table.json"
    ontology_path.write_text(json.dumps(ontology_payload, indent=2), encoding="utf-8")
    distance_path.write_text(json.dumps(distance_payload), encoding="utf-8")

    print(f"[build_embeddings] wrote {ontology_path} ({ontology_path.stat().st_size / 1024:.1f} KB)")
    print(f"[build_embeddings] wrote {distance_path} ({distance_path.stat().st_size / 1024:.1f} KB)")
    print(f"[build_embeddings] done: {len(concepts)} concepts, {tier1_count} Tier-1 embeddings")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
