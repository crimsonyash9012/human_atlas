# Human Atlas Ontology v1

This directory contains a machine-readable psychological concept ontology for Human Atlas.

## Contents

- `schema.yaml`: field and relation contract.
- `bibliography.yaml`: normalized books and research references.
- `concepts/*.yaml`: 20 domain shards, 25 concepts each, for exactly 500 concepts.

## Design rules

- Stable IDs are semantic only at the domain prefix level; labels may change without changing IDs.
- `parent_concepts`, `child_concepts`, and `related_concepts` contain concept IDs.
- Hierarchy expresses educational grouping, not diagnostic subsumption.
- Cross-links are non-causal unless an explicit relation says otherwise.
- Books and research are referenced by IDs from `bibliography.yaml`.
- Definitions are concise product definitions, not reproductions of source text.
- Concepts must not be applied to users automatically. The reasoning engine may propose a concept only with evidence, uncertainty, alternatives, and user review.
- Manipulation, trauma, attachment, defense, personality, and evolutionary concepts require especially cautious, non-diagnostic use.

## Conversion

Each shard is valid YAML. A build step can load `bibliography.yaml`, concatenate each shard's `concepts` array, verify references and reciprocal hierarchy, and serialize the result to JSON. Runtime systems should consume a validated, versioned compiled artifact rather than parsing these authoring files directly.

## Research basis

The structure follows the ontology principle that concepts need definitions plus explicit assertions/relationships, similar to the [Cognitive Atlas](https://cognitiveatlas.org/about). Terminology was cross-checked conceptually against the APA's broad psychological vocabulary. This is a product ontology, not a substitute for the APA Dictionary, a clinical nosology, or expert assessment.

