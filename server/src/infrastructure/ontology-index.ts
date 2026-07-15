import { readFile } from "node:fs/promises";
import path from "node:path";

export type OntologyTier = "tier_1_core" | "tier_2_contextual" | "tier_3_specialized";

export interface OntologyConcept {
  id: string;
  label: string;
  domain: string;
  tier: OntologyTier;
  definition: string;
  aliases: string[];
  warnings: string[];
}

interface OntologyJsonPayload {
  concepts: OntologyConcept[];
}

interface DistanceTableJsonPayload {
  tier1_distances: Record<string, Record<string, number>>;
}

/** Matches manifest.yaml `tier_classification.tier_1_core.max_concepts_per_phase2_call`. */
export const MAX_CONCEPTS_PER_PHASE2_CALL = 15;

const TIER1 = "tier_1_core";
const MAX_QUERY_LENGTH = 20_000;
const MAX_DICT_PHRASE_WORDS = 4;

/**
 * In-memory ontology lookup table compiled offline by
 * `ontology/scripts/build_embeddings.py`. Per HUMAN_ATLAS_AI_SERVICES.md §6,
 * ontology mapping is deterministic code -- dictionary lookup plus a
 * pre-computed embedding-distance ranking -- never a model call at request
 * time.
 */
export class OntologyIndex {
  private readonly conceptsById = new Map<string, OntologyConcept>();
  /** Normalized label/alias text -> concept id. */
  private readonly dictionary = new Map<string, string>();
  /** Tier-1 concept id -> its Tier-1 neighbours, pre-sorted ascending by cosine distance. */
  private readonly tier1Neighbors: Map<string, string[]>;
  readonly conceptCount: number;
  readonly tier1ConceptCount: number;

  private constructor(concepts: OntologyConcept[], tier1Distances: Record<string, Record<string, number>>) {
    for (const concept of concepts) {
      this.conceptsById.set(concept.id, concept);
      this.registerDictionaryTerm(concept.label, concept.id);
      for (const alias of concept.aliases) this.registerDictionaryTerm(alias, concept.id);
    }
    this.tier1Neighbors = new Map(
      Object.entries(tier1Distances).map(([conceptId, neighbours]) => [conceptId, Object.keys(neighbours)]),
    );
    this.conceptCount = concepts.length;
    this.tier1ConceptCount = concepts.filter((concept) => concept.tier === TIER1).length;
  }

  /** Reads the compiled artifacts into RAM once at server boot. Throws if either file is missing or malformed. */
  static async load(compiledDir: string): Promise<OntologyIndex> {
    const [ontologyRaw, distanceRaw] = await Promise.all([
      readFile(path.join(compiledDir, "ontology.json"), "utf8"),
      readFile(path.join(compiledDir, "distance_table.json"), "utf8"),
    ]);
    const ontology = JSON.parse(ontologyRaw) as OntologyJsonPayload;
    const distances = JSON.parse(distanceRaw) as DistanceTableJsonPayload;
    if (!Array.isArray(ontology.concepts) || ontology.concepts.length === 0) {
      throw new Error("ontology.json contains no concepts");
    }
    return new OntologyIndex(ontology.concepts, distances.tier1_distances ?? {});
  }

  /** Given free-text (a proposition, story excerpt, etc.), return up to `maxConcepts` Tier-1 concept IDs. */
  mapQueryToConcepts(queryText: string, maxConcepts = MAX_CONCEPTS_PER_PHASE2_CALL): string[] {
    if (!queryText) return [];
    const directHits = this.dictLookup(queryText.slice(0, MAX_QUERY_LENGTH));
    return this.expandAndRank(directHits, maxConcepts);
  }

  /** Given extracted labels (e.g. Phase 1 Story Compiler emotion labels), return up to `maxConcepts` Tier-1 concept IDs. */
  mapLabels(labels: string[], maxConcepts = MAX_CONCEPTS_PER_PHASE2_CALL): string[] {
    const directHits: string[] = [];
    for (const label of labels) {
      const id = this.dictionary.get(normalizeTerm(label));
      if (id) directHits.push(id);
    }
    return this.expandAndRank(directHits, maxConcepts);
  }

  getConcept(conceptId: string): OntologyConcept | undefined {
    return this.conceptsById.get(conceptId);
  }

  /** O(1) dictionary lookup: checks every 1-4 word window of normalized `text` against labels + aliases. */
  private dictLookup(text: string): string[] {
    const words = normalizeTerm(text).split(" ").filter(Boolean);
    const hits: string[] = [];
    for (let windowSize = Math.min(MAX_DICT_PHRASE_WORDS, words.length); windowSize >= 1; windowSize -= 1) {
      for (let start = 0; start + windowSize <= words.length; start += 1) {
        const id = this.dictionary.get(words.slice(start, start + windowSize).join(" "));
        if (id) hits.push(id);
      }
    }
    return hits;
  }

  /**
   * Tier filter + embedding-distance expansion: keeps only Tier-1 direct hits, then fills
   * remaining slots with each hit's nearest Tier-1 neighbours (from the pre-sorted distance
   * table) until `maxConcepts` is reached. Hard-caps at `maxConcepts` either way.
   */
  private expandAndRank(directHits: string[], maxConcepts: number): string[] {
    const ranked: string[] = [];
    const seen = new Set<string>();
    const addIfTier1 = (conceptId: string): void => {
      if (seen.has(conceptId) || ranked.length >= maxConcepts) return;
      if (this.conceptsById.get(conceptId)?.tier !== TIER1) return;
      seen.add(conceptId);
      ranked.push(conceptId);
    };

    for (const id of directHits) addIfTier1(id);

    const anchors = [...ranked];
    for (const anchorId of anchors) {
      if (ranked.length >= maxConcepts) break;
      for (const neighbourId of this.tier1Neighbors.get(anchorId) ?? []) {
        if (ranked.length >= maxConcepts) break;
        addIfTier1(neighbourId);
      }
    }

    return ranked;
  }

  private registerDictionaryTerm(term: string, conceptId: string): void {
    const normalized = normalizeTerm(term);
    if (normalized && !this.dictionary.has(normalized)) this.dictionary.set(normalized, conceptId);
  }
}

function normalizeTerm(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .replace(/[^a-z0-9\s]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}
