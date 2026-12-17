import { EDGE_TYPES, NODE_TYPES, type PatchOperation } from "../domain/types.js";
import type { ValidatorPhase } from "./metrics-store.js";

export interface PhaseResult {
  phase: ValidatorPhase;
  passed: boolean;
  rejectionReason?: string;
}

/** Hard ceiling on proposed operations in a single patch. */
export const PATCH_OPERATION_BUDGET = 20;

const EXCLUSIVE_CLAIMED_ROLES = new Set([
  "freely_chosen_goal",
  "externally_imposed_constraint",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Required node/edge fields must be present as non-empty strings where mandated. */
export function validateSchema(operations: PatchOperation[]): PhaseResult {
  for (const operation of operations) {
    if (operation.operation_type !== "add") {
      return {
        phase: "schema",
        passed: false,
        rejectionReason: `Unsupported operation_type "${operation.operation_type}" for proposed patches.`,
      };
    }
    const payload = operation.payload;
    if (operation.target_type === "node") {
      const epistemic = isRecord(payload.epistemic_payload) ? payload.epistemic_payload : null;
      if (!nonEmptyString(payload.label)) {
        return { phase: "schema", passed: false, rejectionReason: "Proposed node is missing a non-empty label." };
      }
      if (!epistemic || !nonEmptyString(epistemic.proposition)) {
        return {
          phase: "schema",
          passed: false,
          rejectionReason: "Proposed node is missing a non-empty epistemic proposition.",
        };
      }
      if (typeof payload.node_type !== "string" || !NODE_TYPES.includes(payload.node_type as (typeof NODE_TYPES)[number])) {
        return { phase: "schema", passed: false, rejectionReason: "Proposed node has an invalid node_type." };
      }
    } else if (operation.target_type === "edge") {
      if (typeof payload.edge_type !== "string" || !EDGE_TYPES.includes(payload.edge_type as (typeof EDGE_TYPES)[number])) {
        return { phase: "schema", passed: false, rejectionReason: "Proposed edge has an invalid edge_type." };
      }
      if (!nonEmptyString(payload.from_node_id) || !nonEmptyString(payload.to_node_id)) {
        return { phase: "schema", passed: false, rejectionReason: "Proposed edge is missing endpoint refs." };
      }
    }
  }
  return { phase: "schema", passed: true };
}

/** AI-inferred node claims must carry at least one evidence span with a quotable excerpt. */
export function validateEvidence(operations: PatchOperation[]): PhaseResult {
  for (const operation of operations) {
    if (operation.target_type !== "node" || operation.operation_type !== "add") continue;
    const provenance = isRecord(operation.payload.provenance) ? operation.payload.provenance : null;
    const epistemicClass = provenance && typeof provenance.epistemic_class === "string"
      ? provenance.epistemic_class
      : "";
    if (!epistemicClass.startsWith("ai_")) continue;
    const evidence = provenance && Array.isArray(provenance.evidence) ? provenance.evidence : [];
    const hasQuotable = evidence.some((item) => isRecord(item) && nonEmptyString(item.excerpt));
    if (!hasQuotable) {
      return {
        phase: "evidence",
        passed: false,
        rejectionReason: "AI-inferred node lacks quotable evidence spans anchored to source text.",
      };
    }
  }
  return { phase: "evidence", passed: true };
}

/**
 * Reject mutually exclusive Tier-1 categorical claims on a single proposed node
 * (e.g. freely chosen goal + externally imposed constraint).
 */
export function validateOntology(operations: PatchOperation[]): PhaseResult {
  for (const operation of operations) {
    if (operation.target_type !== "node" || operation.operation_type !== "add") continue;
    const attributes = isRecord(operation.payload.attributes) ? operation.payload.attributes : null;
    const claimedRoles = attributes && Array.isArray(attributes.claimed_roles)
      ? attributes.claimed_roles.filter((role): role is string => typeof role === "string")
      : [];
    const exclusiveHits = claimedRoles.filter((role) => EXCLUSIVE_CLAIMED_ROLES.has(role));
    if (exclusiveHits.length >= 2) {
      return {
        phase: "ontology",
        passed: false,
        rejectionReason: "Proposed node asserts mutually exclusive Tier-1 ontology classes.",
      };
    }
    if (attributes?.categorical_conflict === true) {
      return {
        phase: "ontology",
        passed: false,
        rejectionReason: "Proposed node asserts mutually exclusive categorical ontology claims.",
      };
    }
  }
  return { phase: "ontology", passed: true };
}

/** Reject patches that exceed the hard operation budget. */
export function validateBudget(operations: PatchOperation[], budget = PATCH_OPERATION_BUDGET): PhaseResult {
  if (operations.length > budget) {
    return {
      phase: "budget",
      passed: false,
      rejectionReason: `Patch proposes ${operations.length} operations; budget ceiling is ${budget}.`,
    };
  }
  return { phase: "budget", passed: true };
}


/**
 * Run the four production validator phases in order.
 * Short-circuits after the first failure (matching production semantics).
 */
export function runPatchValidators(operations: PatchOperation[], options: { budget?: number } = {}): PhaseResult[] {
  const results: PhaseResult[] = [];
  const validators = [
    validateSchema,
    validateEvidence,
    validateOntology,
    (ops: PatchOperation[]) => validateBudget(ops, options.budget),
  ];
  for (const validate of validators) {
    const result = validate(operations);
    results.push(result);
    if (!result.passed) break;
  }
  return results;
}
