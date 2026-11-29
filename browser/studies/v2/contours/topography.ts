import type { CliffRun, Point, Segment } from './cliff-guides';
import type { ElevationShape } from './base-elevation-shapes';
import { lowlandRelief, terrainNoise } from './lowland-relief';

export const topoFields = [
  { key: 'topoInterval', label: 'Contour interval', min: 2, max: 12, initial: 5 },
  { key: 'topoHeight', label: 'Peak height', min: 0, max: 80, initial: 45 },
  { key: 'topoLowlandHeight', label: 'Lowland height', min: 0, max: 24, initial: 8 },
  { key: 'topoSlope', label: 'Slope run', min: 8, max: 36, initial: 20 },
] as const;
export type Topography = Record<typeof topoFields[number]['key'], number>;

export function readTopography(parameters: URLSearchParams): Topography {
  const result: Topography = {
    topoInterval: topoFields[0].initial, topoHeight: topoFields[1].initial,
    topoLowlandHeight: topoFields[2].initial, topoSlope: topoFields[3].initial,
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
type Inputs = { bank: TopographyBank; shape?: ElevationShape; cliffs?: CliffRun[] };
export type Surface = { heights: Float32Array; width: number; step: number; origin: Point };
type Vertex = Point & { height: number };
type Variation = { seed: number };
type Layout = { width: number; height: number; step: number };
export const interactiveFieldFactor = (step: number) => Math.min(6, Math.max(2, Math.ceil(3 / step)));
export type ElevationStudy = {
  settings: Topography; raised: boolean; showLines: boolean; varySlopes: boolean; lowlands: boolean; interactive?: boolean;
};

function falloff(distance: number, reach: number) {
  const t = Math.max(0, Math.min(1, distance / reach));
  return t * t * (3 - 2 * t);
}

function axis({ a, b }: Segment) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return { length, ux: (b.x - a.x) / (length || 1), uy: (b.y - a.y) / (length || 1) };
}

function pathProfile(path: readonly (Point & { height: number })[]) {
  const segments = path.slice(1).map((b, i) => ({ a: path[i], b, ...axis({ a: path[i], b }) }));
  return (x: number, y: number) => {
    let bestDistance = Infinity;
    const samples = [];
    for (const [i, { a, b, ux, uy, length }] of segments.entries()) {
      const dx = x - a.x, dy = y - a.y;
      const station = Math.max(0, Math.min(length, dx * ux + dy * uy));
      const distance = Math.hypot(dx - station * ux, dy - station * uy);
      bestDistance = Math.min(bestDistance, distance);
      samples.push({
        distance, height: a.height + (b.height - a.height) * station / length,
        side: dy * ux - dx * uy, progress: (i + station / length) / segments.length,
      });
    }
    // Near a bend, adjacent segments share the flank instead of switching abruptly at a bisector.
    const blend = Math.min(bestDistance, 6);
    let height = 0, side = 0, progress = 0, total = 0;
    for (const sample of samples) {
      const gap = sample.distance - bestDistance;
      const weight = blend > 0 ? 1 - falloff(gap, blend) : Number(gap === 0);
      height += sample.height * weight;
      side += sample.side * weight;
      progress += sample.progress * weight;
      total += weight;
    }
    return { distance: bestDistance, height: height / total, side: side / total, progress: progress / total };
  };
}

function shapeProfile({ crest, spur, valley, width: availableWidth }: ElevationShape, slopeRun: number) {
  const main = pathProfile(crest), branch = spur && pathProfile(spur), floor = valley && pathProfile(valley);
  const run = Math.min(slopeRun, availableWidth * 0.8);
  return (x: number, y: number, room: number, variation: number) => {
    const spine = main(x, y), lower = branch?.(x, y), low = floor?.(x, y);
    const flank = falloff(spine.side + 2, 4);
    const width = run * (0.90 + 0.75 * flank) * (1 + variation * falloff(spine.distance - 2, 8));
    const mainHeight = spine.height * Math.max(0, 1 - spine.distance / width) ** (1.45 - 0.33 * flank);
    const spurHeight = lower ? lower.height * Math.max(0, 1 - lower.distance / (run * 0.69)) ** 1.45 : 0;
    const high = Math.max(mainHeight, spurHeight);
    if (!low) return high * falloff(room - 5, 10);
    const bankRun = Math.min(7, run * 0.4) + 4 * low.progress;
    const landing = 1 + 4 * falloff(low.progress - 0.30, 0.60);
    const valleyWeight = (1 - falloff(low.distance - landing, bankRun)) * falloff(spine.distance - 3, 5)
      * (lower ? falloff(lower.distance - 2, 4) : 1);
    return (high - Math.max(0, high - low.height) * valleyWeight) * falloff(room - 5, 10);
  };
}

export function buildElevation({ bank, shape }: Inputs, slopeRun: number, variation?: Variation): Surface {
  const { clearance, origin, step, width } = bank;
  const heights = new Float32Array(clearance.length);
  const surface = { heights, width, step, origin };
  if (!shape) return surface;
  const sample = shapeProfile(shape, slopeRun);
  for (let i = 0; i < heights.length; i++) {
    const room = clearance[i] * step;
    if (room <= 5) continue;
    const x = origin.x + (i % width + 0.5) * step, y = origin.y + (Math.floor(i / width) + 0.5) * step;
    heights[i] = sample(x, y, room, variation ? 0.10 * terrainNoise(x, y, variation.seed, 48) : 0);
  }
  return surface;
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

export function blendReliefHeights(mountain: number, lowland: number) {
  const highest = Math.max(mountain, lowland);
  const feather = Math.min(3, lowland * 0.55, mountain * 0.55);
  const overlap = feather - Math.abs(mountain - lowland);
  return overlap > 0 ? highest + overlap * overlap / (4 * feather) : highest;
}

export function planTopography(inputs: Inputs[], layout: Layout, seed: number) {
  const full = buildTopography(inputs, layout, seed);
  let preview: ReturnType<typeof buildTopography> | undefined;
  return (settings: Topography, varySlopes: boolean, lowlands = false, interactive = false) => {
    if (!interactive) return full(settings, varySlopes, lowlands);
    if (!preview) {
      const factor = interactiveFieldFactor(layout.step);
      const step = layout.step * factor;
      const coarse = inputs.map(input => ({ ...input, bank: previewBank(input.bank, factor) }));
      preview = buildTopography(coarse,
        { width: Math.ceil(layout.width / factor), height: Math.ceil(layout.height / factor), step }, seed);
    }
    return preview(settings, varySlopes, lowlands);
  };
}

function previewBank(bank: TopographyBank, factor: number): TopographyBank {
  const { clearance, origin, step, width } = bank;
  const height = clearance.length / width;
  const col = Math.round(origin.x / step), row = Math.round(origin.y / step);
  const left = Math.floor(col / factor), top = Math.floor(row / factor);
  const w = Math.ceil((col + width) / factor) - left, h = Math.ceil((row + height) / factor) - top;
  const values = new Float32Array(w * h);
  // Use the least clearance in each block so the coarse relief stays away from beaches and channels.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = (left + x) * factor - col, sy = (top + y) * factor - row;
    if (sx < 0 || sy < 0 || sx + factor > width || sy + factor > height) continue;
    let distance = Infinity;
    for (let dy = 0; dy < factor; dy++) for (let dx = 0; dx < factor; dx++) {
      distance = Math.min(distance, clearance[(sy + dy) * width + sx + dx]);
    }
    values[y * w + x] = distance / factor;
  }
  const spacing = step * factor;
  return { clearance: values, origin: { x: left * spacing, y: top * spacing }, width: w, step: spacing };
}

function buildTopography(inputs: Inputs[], layout: Layout, seed: number) {
  const { width, height, step } = layout;
  const build = (sample: (input: Inputs) => Surface): Surface => {
    const heights = new Float32Array(width * height);
    for (const input of inputs) {
      const bank = sample(input);
      const left = Math.round(bank.origin.x / step), top = Math.round(bank.origin.y / step);
      for (let i = 0; i < bank.heights.length; i++) {
        const index = (top + Math.floor(i / bank.width)) * width + left + i % bank.width;
        const z = bank.heights[i];
        if (heights[index] < z) heights[index] = z;
      }
    }
    return { heights, width, step, origin: { x: 0, y: 0 } };
  };
  let slope = -1, peak = 0, heightScale = -1, reliefScale = -1, varied = false;
  let base: Surface, variation: Surface | undefined, surface: Surface;
  let relief: Surface | undefined;
  return (settings: Topography, varySlopes: boolean, lowlands = false) => {
    const lowlandHeight = lowlands ? settings.topoLowlandHeight : 0;
    if (slope !== settings.topoSlope) {
      slope = settings.topoSlope;
      base = build(input => buildElevation(input, slope));
      variation = undefined;
      relief = undefined;
      heightScale = -1;
      peak = 0;
      for (const z of base.heights) peak = Math.max(peak, z);
    }
    if (heightScale !== settings.topoHeight || varied !== varySlopes || reliefScale !== lowlandHeight) {
      heightScale = settings.topoHeight;
      reliefScale = lowlandHeight;
      varied = varySlopes;
      if (varied && !variation) variation = build(input => buildElevation(input, slope, { seed }));
      if (reliefScale > 0 && !relief) relief = build(input => {
        const flank = buildElevation(input, slope);
        return { ...flank, heights: lowlandRelief(input.bank, flank, seed, input.shape, input.cliffs) };
      });
      const heights = base.heights.map((z, i) => {
        // Keep the island's structural high point and its immediate surroundings pinned.
        const delta = varied && variation ? (variation.heights[i] - z) * falloff(peak - z, peak * 0.16 || 1) : 0;
        const mountain = Math.min(peak, z + delta) * heightScale;
        const lowland = relief ? relief.heights[i] * reliefScale : 0;
        return blendReliefHeights(mountain, lowland);
      });
      surface = { ...base, heights };
    }
    return surface;
  };
}
