import { invalidRequest } from "../domain/errors.js";

export function recordBody(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw invalidRequest("A JSON object body is required.");
  return value;
}

export function requiredString(input: Record<string, unknown>, key: string, path = key): string {
  const value = input[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw invalidRequest(`A non-empty ${key} is required.`, [{ path, message: "Required non-empty string." }]);
  }
  return value.trim();
}

export function requiredInteger(input: Record<string, unknown>, key: string, path = key): number {
  const value = input[key];
  if (!Number.isInteger(value) || Number(value) < 0) {
    throw invalidRequest(`${key} must be a non-negative integer.`, [{ path, message: "Required non-negative integer." }]);
  }
  return Number(value);
}

export function recordValue(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) throw invalidRequest(`${path} must be an object.`, [{ path, message: "Expected an object." }]);
  return value;
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

export function queryString(value: unknown): string | undefined {
  if (Array.isArray(value)) return optionalString(value[0]);
  return optionalString(value);
}

export function csvStrings(value: unknown): string[] {
  const values = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  return [...new Set(values.flatMap((item) => typeof item === "string" ? item.split(",") : []).map((item) => item.trim()).filter(Boolean))];
}

export function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean))];
}

export function queryInteger(value: unknown, fallback: number, minimum: number, maximum: number, path: string): number {
  const raw = queryString(value);
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw invalidRequest(`${path} must be an integer from ${minimum} to ${maximum}.`, [{ path, message: `Expected ${minimum}–${maximum}.` }]);
  }
  return parsed;
}

export function queryBoolean(value: unknown, fallback: boolean): boolean {
  const raw = queryString(value)?.toLowerCase();
  if (raw === undefined) return fallback;
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  throw invalidRequest("Boolean query values must be true or false.");
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
