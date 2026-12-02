import type { Point } from '../../world-family/core/contracts';

export const coastDirections = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];

export function footprintDistance(width: number, height: number, seeds: readonly number[]) {
  const distance = new Int32Array(width * height).fill(-1);
  const queue = [...seeds];
  for (const i of seeds) distance[i] = 0;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head], x = i % width, y = Math.floor(i / width);
    for (const d of coastDirections) {
      const nx = x + d.x, ny = y + d.y, j = i + d.x + d.y * width;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height || distance[j] >= 0) continue;
      distance[j] = distance[i] + 1;
      queue.push(j);
    }
  }
  return distance;
}

export function footprintComponents(width: number, cells: readonly number[], allows: (i: number) => boolean) {
  const visited = new Set<number>();
  const regions: number[][] = [];
  for (const root of cells) {
    if (visited.has(root) || !allows(root)) continue;
    const region = [root];
    visited.add(root);
    for (let head = 0; head < region.length; head++) {
      const i = region[head], x = i % width;
      for (const d of coastDirections) {
        const j = i + d.x + d.y * width;
        if (x + d.x < 0 || x + d.x >= width || visited.has(j) || !allows(j)) continue;
        visited.add(j);
        region.push(j);
      }
    }
    regions.push(region);
  }
  return regions.sort((a, b) => b.length - a.length);
}

export function footprintRegions(width: number, cells: readonly number[], allows: (i: number) => boolean) {
  return footprintComponents(width, cells, allows).map(region => region.length);
}

function convexRim(points: Point[]) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const half = (ordered: Point[]) => {
    const chain: Point[] = [];
    for (const p of ordered) {
      while (chain.length >= 2 && cross(chain.at(-2)!, chain.at(-1)!, p) <= 0) chain.pop();
      chain.push(p);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

export function coastCharacter(
  width: number, height: number, cells: number[], shore: Point[], distance: Int32Array,
  isLand: (x: number, y: number) => boolean,
) {
  const scale = Math.sqrt(cells.length);
  const coreDepth = Math.max(2, Math.round(scale * 0.09));
  const inside = (i: number) => distance[i] >= coreDepth;
  const core = cells.filter(inside);
  const cores = footprintRegions(width, core, inside);
  if ((cores[1] ?? 0) >= cells.length * 0.035) return 'neck';

  const rim = convexRim(shore);
  const depth = Math.max(3, Math.round(scale * 0.125));
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i], b = rim[(i + 1) % rim.length];
    const dx = b.x - a.x, dy = b.y - a.y, span = Math.hypot(dx, dy);
    if (span < scale * 0.21) continue;
    // A long hull edge spanning mostly open space is the mouth of an existing bay.
    const open = [0.26, 0.38, 0.5, 0.62, 0.74].filter(t => {
      for (let step = 0; step <= depth; step++) {
        if (isLand(Math.round(a.x + dx * t - dy * step / span), Math.round(a.y + dy * t + dx * step / span))) return false;
      }
      return true;
    });
    if (open.length >= 3) return 'bay';
  }

  // An arm can be too slender to have a second core, yet long enough to define the outline.
  if (core.length) {
    const fromCore = footprintDistance(width, height, core);
    if (cells.filter(i => fromCore[i] >= scale * 0.24).length >= cells.length * 0.025) return 'point';
  }
  return 'quiet';
}
