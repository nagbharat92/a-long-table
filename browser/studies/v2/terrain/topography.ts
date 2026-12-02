import type { Point, Segment } from './cliff-guides';

export const topoFields = [
  { key: 'topoInterval', label: 'Contour interval', min: 2, max: 12, initial: 5 },
  { key: 'topoHeight', label: 'Map relief height', min: 0, max: 80, initial: 45 },
  { key: 'topoSlope', label: 'Slope run', min: 8, max: 36, initial: 20 },
] as const;
export type Topography = Record<typeof topoFields[number]['key'], number>;

export function readTopography(parameters: URLSearchParams): Topography {
  const result: Topography = {
    topoInterval: topoFields[0].initial, topoHeight: topoFields[1].initial, topoSlope: topoFields[2].initial,
  };
  for (const { key, min, max, initial } of topoFields) {
    const raw = parameters.get(key);
    const value = raw === null || !raw.trim() ? initial : Number(raw);
    result[key] = Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : initial;
  }
  return result;
}

export function persistTopography(parameters: URLSearchParams, settings: Topography) {
  for (const { key, initial } of topoFields) {
    if (settings[key] === initial) parameters.delete(key);
    else parameters.set(key, String(settings[key]));
  }
}

export type TopographyBank = { clearance: Float32Array; width: number; step: number; origin: Point };
type Rise = { crest: Point; ridge: Point[]; strength: number; reach: number; shoulder?: Point };
type Inputs = { bank: TopographyBank; rises: Rise[]; outlet?: Segment };
export type Surface = { heights: Float32Array; width: number; step: number; origin: Point };
type Vertex = Point & { height: number };
type Variation = { seed: number };
type Layout = { width: number; height: number; step: number };
export type ElevationStudy = { settings: Topography; raised: boolean; showLines: boolean; varySlopes: boolean; ridgePlan?: boolean };

function falloff(distance: number, reach: number) {
  const t = Math.max(0, Math.min(1, distance / reach));
  return t * t * (3 - 2 * t);
}

function axis({ a, b }: Segment) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return { length, ux: (b.x - a.x) / (length || 1), uy: (b.y - a.y) / (length || 1) };
}

function ridgeProfile({ crest, ridge, reach, strength, shoulder }: Rise, run: number) {
  const { ux, uy } = axis({ a: ridge[0], b: ridge[2] });
  const forward = Math.hypot(ridge[2].x - crest.x, ridge[2].y - crest.y);
  const back = Math.hypot(ridge[0].x - crest.x, ridge[0].y - crest.y);
  const shoulderSide = shoulder ? (shoulder.y - crest.y) * ux - (shoulder.x - crest.x) * uy : 0;
  const shoulderAlong = shoulder ? (shoulder.x - crest.x) * ux + (shoulder.y - crest.y) * uy : 0;
  const skirt = reach * (0.94 + run / 64);
  return (x: number, y: number, variation: number) => {
    const along = (x - crest.x) * ux + (y - crest.y) * uy;
    const side = (y - crest.y) * ux - (x - crest.x) * uy;
    const shoulderWidth = side * shoulderSide > 0
      ? Math.min(Math.abs(shoulderSide) * 0.55, skirt * 0.4) * (1 - falloff(Math.abs(along - shoulderAlong), skirt * 0.75)) : 0;
    const span = (skirt * (side < 0 ? 0.84 : 1.12) + shoulderWidth)
      * (1 + variation * falloff(Math.abs(side) - 2, 8));
    const end = along < 0 ? back : forward;
    // The ridge sets the direction, but upper and lower contours belong to one broad cross-section.
    const length = Math.max(skirt * 1.18, end + skirt * 0.7);
    const distance = Math.hypot(side / span, along / length);
    return strength * (1 - falloff(distance, 1)) ** 1.2;
  };
}

function slopeNoise(x: number, y: number, seed: number) {
  const wavelength = 48;
  const u = Math.floor(x / wavelength), v = Math.floor(y / wavelength);
  const tx = falloff(x - u * wavelength, wavelength), ty = falloff(y - v * wavelength, wavelength);
  const at = (col: number, row: number) => {
    let value = seed ^ Math.imul(col, 0x9e3779b1) ^ Math.imul(row, 0x85ebca77);
    value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    return ((value ^ (value >>> 15)) >>> 0) / 0xffffffff * 2 - 1;
  };
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(mix(at(u, v), at(u + 1, v), tx), mix(at(u, v + 1), at(u + 1, v + 1), tx), ty);
}

type OutletProfile = { start: Point; end: Point; startHeight: number };

function gradeOutlet(surface: Surface, clearance: Float32Array, outlet: Segment): OutletProfile | undefined {
  const { width, step, origin, heights } = surface;
  const { length, ux, uy } = axis(outlet);
  const start = outlet.a;
  const rows = heights.length / width;
  const at = (x: number, y: number) => {
    const col = Math.floor((x - origin.x) / step), row = Math.floor((y - origin.y) / step);
    return col < 0 || col >= width || row < 0 || row >= rows ? -1 : row * width + col;
  };
  if (length < step) return;
  let run = 0;
  const limit = Math.max(length * 2.5, 28);
  for (; run <= limit; run += step / 2) {
    const i = at(start.x + run * ux, start.y + run * uy);
    if (i < 0 || clearance[i] === 0) break;
  }
  if (run < 5 || run > limit) return;
  const startHeight = heights[at(start.x, start.y)] * 0.94;
  const throat = 1.5 * step;
  const sides = Math.min(18, Math.max(8, run * 0.48));
  for (let i = 0; i < heights.length; i++) {
    if (clearance[i] === 0) continue;
    const x = origin.x + (i % width + 0.5) * step - start.x;
    const y = origin.y + (Math.floor(i / width) + 0.5) * step - start.y;
    const along = x * ux + y * uy;
    const across = Math.abs(y * ux - x * uy);
    const distance = Math.min(1, Math.max(0, along / run));
    const weight = falloff(along + sides, sides) * (1 - falloff(along - run, sides))
      * (1 - falloff(across - throat, sides * (0.8 + 0.4 * distance)));
    // Interpolate toward a graded floor, not a percentage of the terrain already under it.
    const floor = startHeight * (1 - distance);
    heights[i] += (floor - heights[i]) * weight;
  }
  return { start, end: { x: start.x + run * ux, y: start.y + run * uy }, startHeight };
}

export function buildElevation({ bank, rises, outlet }: Inputs, slopeRun: number, variation?: Variation): Surface & { outletProfile?: OutletProfile } {
  const { clearance, origin, step, width } = bank;
  const heights = new Float32Array(clearance.length);
  const deepest = clearance.reduce((a, b) => Math.max(a, b), 0) * step;
  const lowRise = Math.min(0.23, deepest / 96);
  const edgeRun = Math.max(3, Math.min(14, deepest * 0.35));
  const ridges = rises.map(rise => ridgeProfile(rise, slopeRun));
  const valley = outlet && axis(outlet);
  for (let i = 0; i < heights.length; i++) {
    const room = clearance[i] * step;
    if (room <= 0) continue;
    const x = origin.x + (i % width + 0.5) * step, y = origin.y + (Math.floor(i / width) + 0.5) * step;
    const awayFromValley = outlet && valley
      ? falloff(Math.abs((y - outlet.a.y) * valley.ux - (x - outlet.a.x) * valley.uy) - 3, 10) : 1;
    const widthNoise = variation ? 0.14 * falloff(room - 5, 12) * awayFromValley * slopeNoise(x, y, variation.seed) : 0;
    let highland = 0;
    for (const profile of ridges) {
      const ridge = profile(x, y, widthNoise);
      const blend = 0.24 * Math.min(ridge, highland);
      const overlap = Math.max(0, blend - Math.abs(ridge - highland));
      highland = Math.max(highland, ridge) + (blend > 0 ? overlap ** 2 / (4 * blend) : 0);
    }
    // Shore clearance only eases the toes of the slopes into the existing shoreline and beaches.
    const dryRoom = Math.max(0, room - step / 2);
    heights[i] = lowRise * dryRoom / (dryRoom + deepest * 0.55) + highland * falloff(dryRoom, edgeRun);
  }
  const surface = { heights, width, step, origin };
  return { ...surface, outletProfile: outlet && gradeOutlet(surface, clearance, outlet) };
}

export function traceElevation(surfaces: Surface[], scale: number, interval: number) {
  const minor: number[] = [], index: number[] = [];
  const levels = new Set<number>();
  const trace = (a: Vertex, b: Vertex, c: Vertex) => {
    const low = Math.min(a.height, b.height, c.height), high = Math.max(a.height, b.height, c.height);
    for (let n = Math.max(1, Math.floor(low / interval) + 1); n <= Math.floor(high / interval); n++) {
      const level = n * interval;
      const points: number[] = [];
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        if ((p.height < level) === (q.height < level)) continue;
        const t = (level - p.height) / (q.height - p.height);
        points.push(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
      }
      if (points.length !== 4 || (points[0] === points[2] && points[1] === points[3])) continue;
      (n % 5 === 0 ? index : minor).push(...points);
      levels.add(level);
    }
  };
  for (const { heights, width, step, origin } of surfaces) {
    const vertex = (i: number): Vertex => ({
      x: origin.x + (i % width + 0.5) * step,
      y: origin.y + (Math.floor(i / width) + 0.5) * step,
      height: heights[i] * scale,
    });
    for (let i = 0; i + width + 1 < heights.length; i++) {
      if (i % width === width - 1
        || Math.max(heights[i], heights[i + 1], heights[i + width], heights[i + width + 1]) * scale < interval) continue;
      const a = vertex(i), b = vertex(i + 1), c = vertex(i + width), d = vertex(i + width + 1);
      trace(a, b, d);
      trace(a, d, c);
    }
  }
  return { minor: Float32Array.from(minor), index: Float32Array.from(index), levels: [...levels].sort((a, b) => a - b) };
}

export function planTopography(inputs: Inputs[], layout: Layout, seed: number) {
  const { width, height, step } = layout;
  const build = (slope: number, variation?: Variation): Surface => {
    const heights = new Float32Array(width * height);
    for (const input of inputs) {
      const bank = buildElevation(input, slope, variation);
      const left = Math.round(bank.origin.x / step), top = Math.round(bank.origin.y / step);
      for (let i = 0; i < bank.heights.length; i++) {
        const index = (top + Math.floor(i / bank.width)) * width + left + i % bank.width;
        if (heights[index] < bank.heights[i]) heights[index] = bank.heights[i];
      }
    }
    return { heights, width, step, origin: { x: 0, y: 0 } };
  };
  let slope = -1, peak = 0, heightScale = -1, varied = false;
  let base: Surface, variation: Surface | undefined, surface: Surface;
  return (settings: Topography, varySlopes: boolean) => {
    if (slope !== settings.topoSlope) {
      slope = settings.topoSlope;
      base = build(slope);
      variation = undefined;
      heightScale = -1;
      peak = 0;
      for (const z of base.heights) peak = Math.max(peak, z);
    }
    if (heightScale !== settings.topoHeight || varied !== varySlopes) {
      heightScale = settings.topoHeight;
      varied = varySlopes;
      if (varied && !variation) variation = build(slope, { seed });
      const scale = peak > 0 ? heightScale / peak : 0;
      const heights = base.heights.map((z, i) => {
        // Keep the island's structural high point and its immediate surroundings pinned.
        const delta = varied && variation ? (variation.heights[i] - z) * falloff(peak - z, peak * 0.16 || 1) : 0;
        return Math.min(peak, z + delta) * scale;
      });
      surface = { ...base, heights };
    }
    return surface;
  };
}
