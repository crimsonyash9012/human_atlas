# Resume metrics template

Fill every placeholder from one timestamped JSONL run. Do not combine runs or
describe validator-check rejection rates as operation rejection rates.

## LATENCY

"Processed narrative-to-graph patches in median Xms (p95 Yms)
across 50 test cycles; the full path with Layer 2 measured Xms
median versus Yms for the compiler-only path."

## SCALE

"Validated the end-to-end AI-to-graph pipeline across 50 test
cycles spanning 15 source documents of varying length
(200–1000 words), committing N nodes and M edges to a
versioned knowledge graph."

## VALIDATOR RELIABILITY

"Deterministic schema, evidence, ontology, and budget validators
ran P phase checks across 50 AI-proposed patches, including 15
cycles on adversarially structured inputs; T% of evaluated checks
rejected model-derived patches before the user review queue."

## PROVIDER COMPARISON

"In a direct benchmark of three LLM providers (15 calls each,
bypassing fallback), Groq measured Xms median, Google GenAI Yms,
and OpenRouter Zms under identical payloads; observed provider
failure rates ranged from A% to B%."

Report natural pipeline fallback behavior separately from direct benchmark
results. A zero-fallback run is valid and should be stated as such.
