import { cliffInfluence, type CliffRun, type Point } from './cliff-guides';
import type { ElevationShape } from './base-elevation-shapes';
import type { Surface, TopographyBank } from './topography';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function ease(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * t * (10 + t * (6 * t - 15));
}

export function terrainNoise(x: number, y: number, seed: number, wavelength: number) {
  const u = Math.floor(x / wavelength), v = Math.floor(y / wavelength);
  const cubic = (t: number) => t * t * (3 - 2 * t);
  const tx = cubic((x - u * wavelength) / wavelength), ty = cubic((y - v * wavelength) / wavelength);
  const at = (col: number, row: number) => {
    let value = seed ^ Math.imul(col, 0x9e3779b1) ^ Math.imul(row, 0x85ebca77);
    value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    return ((value ^ (value >>> 15)) >>> 0) / 0xffffffff * 2 - 1;
  };
  return mix(mix(at(u, v), at(u + 1, v), tx), mix(at(u, v + 1), at(u + 1, v + 1), tx), ty);
}

function pathDistance(path: readonly Point[] | undefined, x: number, y: number) {
  let nearest = Infinity;
  for (let i = 1; path && i < path.length; i++) {
    const a = path[i - 1], b = path[i], dx = b.x - a.x, dy = b.y - a.y;
    const span = dx * dx + dy * dy;
    const t = span ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / span)) : 0;
    nearest = Math.min(nearest, Math.hypot(x - a.x - t * dx, y - a.y - t * dy));
  }
  return nearest;
}

const shoreSetback = 8;
const valleySetback = 9;

function distanceFromFlanks(bank: TopographyBank, heights: Float32Array, band: number) {
  const { clearance, step, width } = bank;
  const rows = clearance.length / width;
  const distance = new Float32Array(clearance.length).fill(Infinity);
  const usable = Uint8Array.from(clearance, d => Number(d * step > shoreSetback));
  for (let i = 0; i < distance.length; i++) {
    if (usable[i] && heights[i] >= band) distance[i] = 0;
  }
  // Sweep distances along dry land only. A diagonal cannot cut across a water corner.
  for (let sweep = 0; sweep < 3; sweep++) {
    for (const dy of [1, -1]) for (const dx of [1, -1]) {
      for (let y = dy > 0 ? 0 : rows - 1; y >= 0 && y < rows; y += dy) {
        for (let x = dx > 0 ? 0 : width - 1; x >= 0 && x < width; x += dx) {
          const i = y * width + x;
          if (!usable[i] || distance[i] === 0) continue;
          const side = x - dx >= 0 && x - dx < width;
          const back = y - dy >= 0 && y - dy < rows;
          const a = i - dx, b = i - dy * width;
          let best = distance[i];
          if (side && usable[a]) best = Math.min(best, distance[a] + step);
          if (back && usable[b]) best = Math.min(best, distance[b] + step);
          if (side && back && usable[a] && usable[b] && usable[b - dx])
            best = Math.min(best, distance[b - dx] + Math.SQRT2 * step);
          distance[i] = best;
        }
      }
    }
  }
  return distance;
}

/** Builds the independent lowland surface, including underneath the mountain flanks. */
export function lowlandRelief(bank: TopographyBank, peakField: Surface, seed: number,
  shape?: ElevationShape, cliffs: CliffRun[] = []) {
  const { clearance, origin, step, width } = bank;
  const relief = new Float32Array(clearance.length);
  let deepest = 0, highest = 0;
  for (let i = 0; i < clearance.length; i++) {
    deepest = Math.max(deepest, clearance[i] * step);
    highest = Math.max(highest, peakField.heights[i]);
  }
  if (deepest <= 14) return relief;
  const band = Math.min(0.20, highest * 0.40);
  const fromFlank = shape && band > 0 ? distanceFromFlanks(bank, peakField.heights, band) : undefined;
  const bankRise = ease((deepest - 14) / 29);
  const wavelength = Math.max(34, Math.min(90, deepest * 1.5));
  for (let i = 0; i < relief.length; i++) {
    const room = clearance[i] * step;
    if (room <= shoreSetback) continue;
    const x = origin.x + (i % width + 0.5) * step;
    const y = origin.y + (Math.floor(i / width) + 0.5) * step;
    const remaining = room - shoreSetback;
    const away = fromFlank?.[i];
    if (fromFlank && !Number.isFinite(away)) continue;
    const broadNoise = 0.26 * terrainNoise(x, y, seed, wavelength);
    // Noise stretches the width of existing bands. It does not add elevation peaks of its own.
    const progress = away === undefined
      ? remaining / (deepest - shoreSetback)
      : remaining / (remaining + away * (0.65 + broadNoise));
    const shoulder = fromFlank
      ? progress ** 1.25
      : 0.72 * ease(progress + broadNoise * progress * (1 - progress));
    const valley = ease((pathDistance(shape?.valley, x, y) - valleySetback) / 11);
    const rim = cliffs.length ? ease((cliffInfluence({ x, y }, cliffs).distance - 5) / 9) : 1;
    relief[i] = shoulder * bankRise * valley * rim * ease(remaining / 9);
  }
  return relief;
}
