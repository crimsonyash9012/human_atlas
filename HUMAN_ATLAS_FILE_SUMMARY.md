# Human Atlas File Summary

Generated on 2026-07-11.

This repository currently contains 74 files, including this summary. The tables below summarize the 73 existing source/specification files. This is a product and architecture specification workspace for Human Atlas, an AI-powered psychological reasoning engine that converts user life stories into evidence-linked, expandable graphs.

## Executive Map

| Area | Files | Purpose |
| --- | ---: | --- |
| Root product and architecture documents | 9 | Define the product, system architecture, reasoning engine, UX, AI services, prompts, database, schemas, and technical due diligence. |
| Ontology | 24 | Defines a 500-concept psychology ontology across 20 domains with schema, bibliography, manifest, and domain shards. |
| JSON schemas | 17 | Defines strongly typed public resource schemas and a bundled Draft 2020-12 schema contract. |
| AI service schemas | 22 | Defines request and response contracts for ten AI services plus the AI schema bundle. |
| Database DDL | 1 | Defines the PostgreSQL canonical data model for graphs, revisions, evidence, AI jobs, search projections, collaboration, audit, and security. |

## Root Documents

| File | Lines | Summary |
| --- | ---: | --- |
| `HUMAN_ATLAS_PRD.md` | 1092 | Comprehensive product requirements document. Defines the vision, mission, user personas, user journey, functional and non-functional requirements, core and future features, UX principles, AI principles, safety principles, technical constraints, success metrics, MVP scope, out-of-scope features, competitive analysis, risks, monetization, and launch strategy. Establishes the core thesis that Human Atlas should be a user-governed psychological graph, not a chatbot. |
| `HUMAN_ATLAS_SOFTWARE_ARCHITECTURE.md` | 1506 | Production architecture specification. Covers high-level architecture, backend modules, frontend architecture, database strategy, APIs, AI orchestration, authentication, graph engine, storage, state management, deployment, logging, monitoring, error handling, security, and scalability. Uses Mermaid diagrams and positions PostgreSQL as canonical storage with derived search/vector/layout projections. |
| `HUMAN_ATLAS_REASONING_ENGINE.md` | 1499 | Detailed design of the psychological reasoning engine. Defines reasoning stages, graph generation, node expansion, chat-as-graph-command behavior, node and edge types, confidence, evidence, alternatives, contradiction handling, memory, and long-term graph evolution. Its key constraint is that AI proposes evidence-bound graph patches rather than conversational answers. |
| `HUMAN_ATLAS_JSON_SCHEMA_SPEC.md` | 548 | Companion specification for the JSON schema files. Explains every major field and resource contract for graphs, nodes, edges, stories, timelines, emotions, relationships, concepts, chats, expansions, knowledge, metadata, saved graphs, saved references, and inspector state. Also defines compatibility, validation, privacy, and invariants beyond JSON Schema. |
| `HUMAN_ATLAS_AI_SERVICES.md` | 805 | AI service architecture and contracts. Documents ten services: Story Parser, Emotion Extractor, Relationship Extractor, Psychology Mapper, Knowledge Linker, Graph Builder, Node Expansion, Chat Expansion, Memory Builder, and Summarizer. For each service it defines purpose, inputs, outputs, prompt strategy, failure modes, evaluation criteria, and schema location. |
| `HUMAN_ATLAS_PROMPT_LIBRARY.md` | 982 | Full prompt library for Human Atlas. Contains structured JSON-only prompts for global behavior, safety gating, extraction, mapping, graph building, expansion, memory, summarization, confidence calibration, evidence verification, graph patch validation, schema repair, and orientation generation. Prompts emphasize evidence, uncertainty, confidence, alternatives, and hallucination control. |
| `HUMAN_ATLAS_DATABASE_ARCHITECTURE.md` | 630 | Database architecture document. Explains the PostgreSQL-centered design for millions of graphs and billions of nodes, including partitioning, versioning, commit/revision history, evidence, ontology links, AI jobs, memory, saved views, search/embedding projections, collaboration, audit, RLS, and operational constraints. |
| `HUMAN_ATLAS_FRONTEND_UX.md` | 1104 | UX specification for a graph-first interface inspired by Unity Visual Scripting, Notion, and Figma. Defines the application shell, graph canvas, inspector, command bar, saved references, history, keyboard shortcuts, context menus, animation, dark mode, responsive behavior, accessibility, and UX acceptance criteria. |
| `HUMAN_ATLAS_TECHNICAL_DUE_DILIGENCE.md` | 940 | Principal-engineer/investor-style critique. Identifies critical risks in the architecture, scalability, UX, AI, psychology validity, hallucination controls, security, privacy, and performance. Recommends a simplified v2 architecture with reduced AI calls, tiered ontology use, safer confidence semantics, stricter memory layers, and milestone-based validation gates. |

## Ontology Files

The ontology is a machine-readable psychology concept system. The manifest records 500 concepts across 20 domains, with 25 concepts per domain shard. The ontology is explicitly a product seed, not a clinical nosology or diagnostic system.

| File | Lines | Summary |
| --- | ---: | --- |
| `ontology/README.md` | 29 | Explains ontology contents, design rules, conversion approach, and research basis. States that concepts must not be applied automatically and must be used with evidence, uncertainty, alternatives, and user review. |
| `ontology/manifest.yaml` | 50 | Versioned ontology manifest. Lists all 20 domains, file paths, concept counts, validation results, and governance notes. Marks the ontology as a foundational seed requiring subject-matter expert governance. |
| `ontology/schema.yaml` | 44 | Authoring schema for concept records. Defines required fields such as id, label, definition, aliases, hierarchy links, related concepts, examples, books, research, warnings, and misconceptions. |
| `ontology/bibliography.yaml` | 83 | Normalized bibliography references used by ontology concepts. Stores book and research identifiers referenced from concept shards. |

### Ontology Concept Shards

Each concept shard contains approximately 25 concepts and includes definitions, aliases, parent concepts, child concepts, related concepts, examples, books, research, warnings, and misconceptions.

| File | Lines | Domain |
| --- | ---: | --- |
| `ontology/concepts/att_attachment.yaml` | 330 | Attachment concepts and relationship-security patterns. |
| `ontology/concepts/per_personality.yaml` | 330 | Personality traits, dimensions, and explanatory cautions. |
| `ontology/concepts/com_communication.yaml` | 330 | Communication behaviors, signals, and interaction patterns. |
| `ontology/concepts/emo_emotions.yaml` | 330 | Emotion concepts, regulation, interpretation, and affective states. |
| `ontology/concepts/bia_biases.yaml` | 330 | Cognitive biases and common judgment distortions. |
| `ontology/concepts/def_defense_mechanisms.yaml` | 330 | Defense mechanisms and non-diagnostic protective patterns. |
| `ontology/concepts/bec_behavioral_economics.yaml` | 330 | Behavioral economics constructs related to incentives and choices. |
| `ontology/concepts/man_manipulation.yaml` | 330 | Manipulation tactics, coercive dynamics, and high-caution concepts. |
| `ontology/concepts/psu_persuasion.yaml` | 330 | Persuasion principles and influence mechanisms. |
| `ontology/concepts/dec_decision_making.yaml` | 330 | Decision-making processes, tradeoffs, and judgment structures. |
| `ontology/concepts/mem_memory.yaml` | 330 | Memory formation, recall, reconstruction, and memory-related risks. |
| `ontology/concepts/tra_trauma.yaml` | 330 | Trauma-related concepts with strong warnings against diagnosis. |
| `ontology/concepts/lea_learning.yaml` | 330 | Learning principles, reinforcement, feedback, and adaptation. |
| `ontology/concepts/rel_relationships.yaml` | 330 | Relationship dynamics, boundaries, repair, conflict, and trust. |
| `ontology/concepts/mot_motivation.yaml` | 330 | Motivation, goals, drives, needs, and persistence concepts. |
| `ontology/concepts/evo_evolutionary_psychology.yaml` | 330 | Evolutionary psychology concepts with caution about overgeneralization. |
| `ontology/concepts/soc_social_psychology.yaml` | 329 | Social psychology concepts such as norms, identity, conformity, and group effects. |
| `ontology/concepts/ldr_leadership.yaml` | 330 | Leadership, authority, team dynamics, and organizational influence. |
| `ontology/concepts/neg_negotiation.yaml` | 330 | Negotiation concepts including bargaining, interests, concessions, and conflict resolution. |
| `ontology/concepts/mdl_mental_models.yaml` | 330 | Mental models for reasoning, systems thinking, tradeoffs, and interpretation. |

## JSON Schema Files

The `schemas/v1` directory defines the canonical Human Atlas API/event resource contracts using JSON Schema Draft 2020-12. The bundle contains the definitions; the small entrypoint files reference the bundle.

| File | Lines | Summary |
| --- | ---: | --- |
| `schemas/v1/README.md` | 20 | States schema validation status, dialect, canonical ID base, bundle usage, and integration rules. |
| `schemas/v1/bundle.schema.json` | 2486 | Canonical compound schema document containing shared definitions and all public resource definitions. |
| `schemas/v1/graph.schema.json` | 7 | Public entrypoint for the Graph resource. |
| `schemas/v1/node.schema.json` | 7 | Public entrypoint for graph Node resources. |
| `schemas/v1/edge.schema.json` | 7 | Public entrypoint for graph Edge resources. |
| `schemas/v1/story.schema.json` | 7 | Public entrypoint for Story resources and story revisions. |
| `schemas/v1/timeline.schema.json` | 7 | Public entrypoint for timelines and timeline items. |
| `schemas/v1/emotion.schema.json` | 7 | Public entrypoint for emotion observations and emotion metadata. |
| `schemas/v1/relationship.schema.json` | 7 | Public entrypoint for relationship resources. |
| `schemas/v1/concept.schema.json` | 7 | Public entrypoint for ontology concept resources. |
| `schemas/v1/chat.schema.json` | 7 | Public entrypoint for chat and graph-command turns. |
| `schemas/v1/expansion.schema.json` | 7 | Public entrypoint for expansion operations, context manifests, and graph patches. |
| `schemas/v1/knowledge.schema.json` | 7 | Public entrypoint for knowledge links and ontology-grounded references. |
| `schemas/v1/metadata.schema.json` | 7 | Public entrypoint for shared metadata structures. |
| `schemas/v1/saved-graph.schema.json` | 7 | Public entrypoint for saved graph views. |
| `schemas/v1/saved-reference.schema.json` | 7 | Public entrypoint for saved references to graph evidence or insights. |
| `schemas/v1/inspector.schema.json` | 7 | Public entrypoint for inspector panel state and details. |

## AI Service Schema Files

The `ai-services/v1` directory defines request and response schemas for the AI services. AI output is explicitly treated as untrusted until schema validation, authorization, evidence validation, graph validation, and safety validation all pass.

| File | Lines | Summary |
| --- | ---: | --- |
| `ai-services/v1/README.md` | 9 | Explains the AI service schema directory, bundle, request/response entrypoints, and validation posture. |
| `ai-services/v1/bundle.schema.json` | 2283 | Canonical compound schema document for shared AI service definitions and all service request/response contracts. |
| `ai-services/v1/story-parser.request.schema.json` | 7 | Request entrypoint for parsing raw user stories into explicit structured source material. |
| `ai-services/v1/story-parser.response.schema.json` | 7 | Response entrypoint for extracted claims, source spans, entities, and story structure. |
| `ai-services/v1/emotion-extractor.request.schema.json` | 7 | Request entrypoint for extracting emotion observations from parsed story material. |
| `ai-services/v1/emotion-extractor.response.schema.json` | 7 | Response entrypoint for emotions, evidence, intensity, uncertainty, and alternatives. |
| `ai-services/v1/relationship-extractor.request.schema.json` | 7 | Request entrypoint for identifying people, relationships, relationship events, and interaction dynamics. |
| `ai-services/v1/relationship-extractor.response.schema.json` | 7 | Response entrypoint for relationship candidates and evidence-bound relationship observations. |
| `ai-services/v1/psychology-mapper.request.schema.json` | 7 | Request entrypoint for mapping explicit observations to cautious psychological concepts. |
| `ai-services/v1/psychology-mapper.response.schema.json` | 7 | Response entrypoint for concept mappings, uncertainty, alternatives, and warnings. |
| `ai-services/v1/knowledge-linker.request.schema.json` | 7 | Request entrypoint for linking graph candidates to ontology and knowledge references. |
| `ai-services/v1/knowledge-linker.response.schema.json` | 7 | Response entrypoint for knowledge links, matched concepts, and confidence metadata. |
| `ai-services/v1/graph-builder.request.schema.json` | 7 | Request entrypoint for turning extracted material and mappings into graph patch candidates. |
| `ai-services/v1/graph-builder.response.schema.json` | 7 | Response entrypoint for proposed nodes, edges, evidence links, and patch metadata. |
| `ai-services/v1/node-expansion.request.schema.json` | 7 | Request entrypoint for expanding a selected node with bounded context. |
| `ai-services/v1/node-expansion.response.schema.json` | 7 | Response entrypoint for proposed expansion patches, alternatives, and review notes. |
| `ai-services/v1/chat-expansion.request.schema.json` | 7 | Request entrypoint for interpreting user natural-language graph commands. |
| `ai-services/v1/chat-expansion.response.schema.json` | 7 | Response entrypoint for graph patch proposals and orientation text from chat-like input. |
| `ai-services/v1/memory-builder.request.schema.json` | 7 | Request entrypoint for creating long-term memory candidates from accepted graph state. |
| `ai-services/v1/memory-builder.response.schema.json` | 7 | Response entrypoint for memory candidates, admission rationale, and rejection constraints. |
| `ai-services/v1/summarizer.request.schema.json` | 7 | Request entrypoint for summarizing graph, source, or session context. |
| `ai-services/v1/summarizer.response.schema.json` | 7 | Response entrypoint for grounded summaries, uncertainty, omitted details, and evidence references. |

## Database File

| File | Lines | Summary |
| --- | ---: | --- |
| `database/postgresql/001_core_schema.sql` | 1004 | PostgreSQL DDL for the canonical Human Atlas data model. Defines schemas, enums, identity/workspace tables, source stories, graph nodes and edges, commits, revisions, branch current state, evidence, ontology links, snapshots, collaboration primitives, AI jobs, context manifests, memory, saved views, search/embedding projections, outbox, audit logs, idempotency keys, tombstones, RLS policies, and indexes. The design expects partition child tables to be created by infrastructure before production traffic. |

## System-Level Takeaways

- The product direction is graph-first and evidence-first. The main object is not a conversation transcript; it is an evolving graph of claims, events, emotions, relationships, hypotheses, evidence, contradictions, and user-confirmed meaning.
- The architecture intentionally separates canonical data from projections. PostgreSQL is the source of truth; search, vector retrieval, layout, and summaries are derived artifacts.
- AI services do not directly mutate canonical graph state. They produce structured candidates and patches that must pass validation and user review.
- Safety and privacy are not secondary concerns. The documents repeatedly treat psychological interpretation, long-term memory, sharing, and cross-graph linkage as high-risk areas requiring explicit controls.
- The due diligence document materially revises the initial architecture. It recommends simplifying the MVP, reducing sequential AI calls, using a smaller tiered ontology by default, avoiding raw numeric confidence, and validating whether graph interaction actually beats simpler evidence-linked representations before scaling.

## Recommended Reading Order

1. `HUMAN_ATLAS_TECHNICAL_DUE_DILIGENCE.md` to understand the strongest critique and revised direction.
2. `HUMAN_ATLAS_PRD.md` to understand the product intent.
3. `HUMAN_ATLAS_REASONING_ENGINE.md` to understand how graph reasoning is expected to work.
4. `HUMAN_ATLAS_SOFTWARE_ARCHITECTURE.md` and `HUMAN_ATLAS_DATABASE_ARCHITECTURE.md` for implementation planning.
5. `HUMAN_ATLAS_JSON_SCHEMA_SPEC.md`, `schemas/v1/bundle.schema.json`, and `ai-services/v1/bundle.schema.json` for contracts.
6. `HUMAN_ATLAS_FRONTEND_UX.md` for product interaction design.
7. `ontology/README.md` and `ontology/manifest.yaml` before consuming the ontology shards.
