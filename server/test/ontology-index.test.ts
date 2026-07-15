import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { MAX_CONCEPTS_PER_PHASE2_CALL, OntologyIndex } from "../src/infrastructure/ontology-index.js";

async function writeFixture(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "ontology-index-"));
  const concepts = [
    { id: "emo_fear", label: "Fear", domain: "emo_emotions", tier: "tier_1_core", definition: "Threat response.", aliases: ["scared"], warnings: [] },
    { id: "emo_anger", label: "Anger", domain: "emo_emotions", tier: "tier_1_core", definition: "Boundary-violation response.", aliases: [], warnings: [] },
    { id: "emo_sadness", label: "Sadness", domain: "emo_emotions", tier: "tier_1_core", definition: "Loss response.", aliases: [], warnings: [] },
    { id: "def_repression", label: "Repression", domain: "def_defense_mechanisms", tier: "tier_1_core", definition: "Excluding distressing content from awareness.", aliases: [], warnings: [] },
    { id: "per_openness", label: "Openness", domain: "per_personality", tier: "tier_3_specialized", definition: "Trait reflecting curiosity.", aliases: [] as string[], warnings: [] },
  ];
  await writeFile(path.join(dir, "ontology.json"), JSON.stringify({ concepts }));
  await writeFile(
    path.join(dir, "distance_table.json"),
    JSON.stringify({
      tier1_distances: {
        emo_fear: { emo_anger: 0.2, def_repression: 0.6, emo_sadness: 0.7 },
        emo_anger: { emo_fear: 0.2, emo_sadness: 0.5 },
        emo_sadness: { emo_anger: 0.5, emo_fear: 0.7 },
        def_repression: { emo_fear: 0.6 },
      },
    }),
  );
  return dir;
}

test("OntologyIndex.load reads compiled artifacts and reports concept counts", async () => {
  const dir = await writeFixture();
  try {
    const index = await OntologyIndex.load(dir);
    assert.equal(index.conceptCount, 5);
    assert.equal(index.tier1ConceptCount, 4);
    assert.deepEqual(index.getConcept("emo_fear")?.label, "Fear");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("OntologyIndex.load rejects a directory missing its compiled artifacts", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "ontology-index-empty-"));
  try {
    await assert.rejects(() => OntologyIndex.load(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("mapQueryToConcepts finds direct dictionary hits (label + alias) and expands via nearest Tier-1 neighbours", async () => {
  const dir = await writeFixture();
  try {
    const index = await OntologyIndex.load(dir);
    const direct = index.mapQueryToConcepts("I felt so scared when the deadline moved up.");
    assert.ok(direct.includes("emo_fear"));
    // Neighbour expansion pulls in emo_anger (distance 0.2) before def_repression (distance 0.6).
    assert.ok(direct.indexOf("emo_anger") < direct.indexOf("def_repression"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("mapQueryToConcepts never returns Tier-2/3 concepts and caps at maxConcepts", async () => {
  const dir = await writeFixture();
  try {
    const index = await OntologyIndex.load(dir);
    const hits = index.mapQueryToConcepts("Openness is a personality trait, and also Fear.", 1);
    assert.ok(!hits.includes("per_openness"));
    assert.equal(hits.length, 1);
    assert.deepEqual(hits, ["emo_fear"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("mapLabels resolves extracted labels directly and respects the default Phase-2 cap", async () => {
  const dir = await writeFixture();
  try {
    const index = await OntologyIndex.load(dir);
    const hits = index.mapLabels(["Anger", "Repression", "unknown-label"]);
    assert.ok(hits.includes("emo_anger"));
    assert.ok(hits.includes("def_repression"));
    assert.ok(hits.length <= MAX_CONCEPTS_PER_PHASE2_CALL);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("mapQueryToConcepts returns an empty array for blank input", async () => {
  const dir = await writeFixture();
  try {
    const index = await OntologyIndex.load(dir);
    assert.deepEqual(index.mapQueryToConcepts(""), []);
    assert.deepEqual(index.mapQueryToConcepts("no known concepts appear in this sentence"), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
