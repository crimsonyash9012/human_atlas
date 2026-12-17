/**
 * Spatial memory for an atlas: where each node sits on the canvas.
 *
 * Positions are kept in localStorage so a map looks the same every time it is opened in this
 * browser. The key includes a signature of the atlas's source story, so a different atlas that
 * reuses an ID (for example after a demo-mode server restart) never inherits an old layout.
 */

export type SessionNodePositions = Record<string, { x: number; y: number }>;

const PREFIX = "human-atlas-layout:v1:";

function hash(value: string): string {
  let h = 5381;
  for (let i = 0; i < value.length; i += 1) h = ((h << 5) + h + value.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export function layoutMemoryKey(atlasId: string, signature = ""): string {
  return `${PREFIX}${atlasId}:${hash(signature)}`;
}

function isPoint(value: unknown): value is { x: number; y: number } {
  return Boolean(value) && typeof value === "object"
    && Number.isFinite((value as { x?: unknown }).x) && Number.isFinite((value as { y?: unknown }).y);
}

export function loadNodePositions(key: string): SessionNodePositions {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const positions: SessionNodePositions = {};
    for (const [id, value] of Object.entries(parsed)) {
      if (isPoint(value)) positions[id] = { x: value.x, y: value.y };
    }
    return positions;
  } catch {
    return {};
  }
}

export function saveNodePositions(key: string, positions: SessionNodePositions) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(positions));
  } catch {
    // Storage full or disabled: the layout still works for this visit.
  }
}

export function clearNodePositions(key: string) {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(key);
}
