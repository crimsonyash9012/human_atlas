/**
 * Relationship-aware layout for the atlas graph.
 *
 * Positions come from stress majorization: every pair of nodes is pulled towards a distance
 * proportional to how many links separate them, so directly related nodes sit close together
 * and indirectly related ones further apart. Nodes that already have a position (moved by the
 * person, or placed earlier) stay exactly where they are; only new nodes are placed, next to
 * the nodes they relate to. A final pass removes card overlaps.
 */

export type Point = { x: number; y: number };

/** Rendered node card size (see .atlas-node) plus breathing room, in canvas pixels. */
export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 112;
const GAP_X = 44;
const GAP_Y = 40;
/** Centre-to-centre distance for directly connected nodes. */
const LINK_LENGTH = 330;
/** Screens are wider than tall: vertical distances are compressed by this factor. */
const Y_SCALE = 0.72;
const STRESS_ITERATIONS = 320;
const OVERLAP_PASSES = 160;

interface LayoutInput {
  nodeIds: string[];
  edges: Array<{ source: string; target: string }>;
  /** Top-left positions that must not move. */
  fixed?: Record<string, Point>;
}

/** Returns top-left positions for every node id (fixed ones unchanged). */
export function layoutGraph({ nodeIds, edges, fixed = {} }: LayoutInput): Record<string, Point> {
  const n = nodeIds.length;
  const result: Record<string, Point> = {};
  if (n === 0) return result;
  const index = new Map(nodeIds.map((id, i) => [id, i]));
  const neighbours: number[][] = nodeIds.map(() => []);
  for (const edge of edges) {
    const a = index.get(edge.source);
    const b = index.get(edge.target);
    if (a === undefined || b === undefined || a === b) continue;
    if (!neighbours[a]!.includes(b)) neighbours[a]!.push(b);
    if (!neighbours[b]!.includes(a)) neighbours[b]!.push(a);
  }

  const hops = allPairsHops(neighbours);
  let maxHop = 1;
  for (const row of hops) for (const h of row) if (Number.isFinite(h) && h > maxHop) maxHop = h;
  const unreachable = maxHop + 1;

  // Work in a layout space where vertical distances are stretched back to isotropic.
  const isFixed = nodeIds.map((id) => Boolean(fixed[id]));
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  nodeIds.forEach((id, i) => {
    const p = fixed[id];
    if (p) {
      xs[i] = p.x + NODE_WIDTH / 2;
      ys[i] = (p.y + NODE_HEIGHT / 2) / Y_SCALE;
    }
  });
  initialisePositions(neighbours, isFixed, xs, ys);

  if (isFixed.some((value) => !value)) {
    for (let iteration = 0; iteration < STRESS_ITERATIONS; iteration += 1) {
      for (let i = 0; i < n; i += 1) {
        if (isFixed[i]) continue;
        let sumX = 0;
        let sumY = 0;
        let sumW = 0;
        for (let j = 0; j < n; j += 1) {
          if (i === j) continue;
          const h = Number.isFinite(hops[i]![j]!) ? hops[i]![j]! : unreachable;
          const target = h * LINK_LENGTH;
          const weight = 1 / (h * h);
          let dx = xs[i]! - xs[j]!;
          let dy = ys[i]! - ys[j]!;
          let dist = Math.hypot(dx, dy);
          if (dist < 0.01) {
            // Deterministic nudge for coincident points.
            dx = Math.cos(i + j);
            dy = Math.sin(i + j);
            dist = 1;
          }
          sumX += weight * (xs[j]! + (target * dx) / dist);
          sumY += weight * (ys[j]! + (target * dy) / dist);
          sumW += weight;
        }
        if (sumW > 0) {
          xs[i] = sumX / sumW;
          ys[i] = sumY / sumW;
        }
      }
    }
  }

  // Back to screen space (centres), then separate overlapping cards.
  for (let i = 0; i < n; i += 1) ys[i] = ys[i]! * Y_SCALE;
  removeOverlaps(isFixed, xs, ys);

  nodeIds.forEach((id, i) => {
    result[id] = fixed[id] ?? { x: Math.round(xs[i]! - NODE_WIDTH / 2), y: Math.round(ys[i]! - NODE_HEIGHT / 2) };
  });
  return result;
}

function allPairsHops(neighbours: number[][]): number[][] {
  const n = neighbours.length;
  return neighbours.map((_, start) => {
    const dist = new Array<number>(n).fill(Number.POSITIVE_INFINITY);
    dist[start] = 0;
    const queue = [start];
    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head]!;
      for (const next of neighbours[current]!) {
        if (dist[next] === Number.POSITIVE_INFINITY) {
          dist[next] = dist[current]! + 1;
          queue.push(next);
        }
      }
    }
    return dist;
  });
}

/**
 * Starting points for free nodes. With no fixed nodes: a circle in breadth-first order from the
 * best-connected node, so neighbours start next to each other. Otherwise each new node starts
 * beside the already-placed nodes it connects to.
 */
function initialisePositions(neighbours: number[][], isFixed: boolean[], xs: Float64Array, ys: Float64Array) {
  const n = neighbours.length;
  const golden = Math.PI * (3 - Math.sqrt(5));
  if (!isFixed.some(Boolean)) {
    const order: number[] = [];
    const seen = new Set<number>();
    const byDegree = [...neighbours.keys()].sort((a, b) => neighbours[b]!.length - neighbours[a]!.length || a - b);
    for (const root of byDegree) {
      if (seen.has(root)) continue;
      const queue = [root];
      seen.add(root);
      for (let head = 0; head < queue.length; head += 1) {
        const current = queue[head]!;
        order.push(current);
        for (const next of neighbours[current]!) if (!seen.has(next)) { seen.add(next); queue.push(next); }
      }
    }
    const radius = Math.max(LINK_LENGTH, (n * LINK_LENGTH) / (2 * Math.PI));
    order.forEach((node, k) => {
      const angle = (k / n) * Math.PI * 2;
      xs[node] = radius * Math.cos(angle);
      ys[node] = radius * Math.sin(angle);
    });
    return;
  }

  const placed = new Set<number>(isFixed.flatMap((fixed, i) => (fixed ? [i] : [])));
  let centroidX = 0;
  let centroidY = 0;
  placed.forEach((i) => { centroidX += xs[i]!; centroidY += ys[i]!; });
  centroidX /= placed.size;
  centroidY /= placed.size;
  // Place free nodes in breadth-first order from the placed ones, so chains of new nodes grow outward.
  const pending = [...neighbours.keys()].filter((i) => !placed.has(i));
  let progress = true;
  let k = 0;
  while (pending.length > 0) {
    const nextIndex = progress
      ? pending.findIndex((i) => neighbours[i]!.some((j) => placed.has(j)))
      : 0;
    if (nextIndex < 0) { progress = false; continue; }
    const node = pending.splice(nextIndex, 1)[0]!;
    const anchors = neighbours[node]!.filter((j) => placed.has(j));
    const baseX = anchors.length ? anchors.reduce((sum, j) => sum + xs[j]!, 0) / anchors.length : centroidX;
    const baseY = anchors.length ? anchors.reduce((sum, j) => sum + ys[j]!, 0) / anchors.length : centroidY;
    const angle = k * golden;
    const distance = anchors.length ? LINK_LENGTH : LINK_LENGTH * 2;
    xs[node] = baseX + Math.cos(angle) * distance;
    ys[node] = baseY + Math.sin(angle) * distance;
    placed.add(node);
    progress = true;
    k += 1;
  }
}

function removeOverlaps(isFixed: boolean[], xs: Float64Array, ys: Float64Array) {
  const n = xs.length;
  const minX = NODE_WIDTH + GAP_X;
  const minY = NODE_HEIGHT + GAP_Y;
  for (let pass = 0; pass < OVERLAP_PASSES; pass += 1) {
    let moved = false;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        if (isFixed[i] && isFixed[j]) continue;
        const dx = xs[j]! - xs[i]!;
        const dy = ys[j]! - ys[i]!;
        const overlapX = minX - Math.abs(dx);
        const overlapY = minY - Math.abs(dy);
        if (overlapX <= 0 || overlapY <= 0) continue;
        moved = true;
        // Push apart along the axis that needs the smaller move.
        const alongX = overlapX / minX < overlapY / minY;
        const sign = (alongX ? dx : dy) === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(alongX ? dx : dy);
        const amount = (alongX ? overlapX : overlapY) + 1;
        const shareI = isFixed[i] ? 0 : isFixed[j] ? 1 : 0.5;
        const shareJ = 1 - shareI;
        if (alongX) {
          xs[i] = xs[i]! - sign * amount * shareI;
          xs[j] = xs[j]! + sign * amount * shareJ;
        } else {
          ys[i] = ys[i]! - sign * amount * shareI;
          ys[j] = ys[j]! + sign * amount * shareJ;
        }
      }
    }
    if (!moved) break;
  }
}
