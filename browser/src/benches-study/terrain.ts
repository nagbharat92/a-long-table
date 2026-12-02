import FastNoiseLite from 'fastnoise-lite';
import type { Point } from '../world-family/core/contracts';
import { coastDirections, footprintComponents, footprintDistance } from '../shape-study/coast-footprint';
import { straitSection, type Strait } from '../shape-study/coast-strait';
import { cliffFields, seabedFields } from '../shape-study/coast-settings';

export const MAX_BENCH_RISE = 32;
export const SECOND_BENCH_RISE = 0.6;
export const benchShapeFields = [
  { key: 'limit', param: 'benchLimit', label: 'Maximum benches', min: 0, max: 2, step: 1, initial: 2 },
  { key: 'share', param: 'benchShare', label: 'Target raised land', min: 25, max: 60, step: 1, initial: 37 },
  { key: 'rise', param: 'benchRise', label: 'Bench rise', min: 1, max: MAX_BENCH_RISE, step: 1, initial: 5 },
  { key: 'heightVariation', param: 'benchHeightVariation', label: 'Height variation', min: 0, max: 16, step: 1, initial: 16 },
  { key: 'inset', param: 'benchInset', label: 'Bench inset', min: 0, max: 12, step: 1, initial: 8 },
  { key: 'breakup', param: 'benchBreakup', label: 'Edge variation', min: 0, max: 100, step: 5, initial: 45 },
  { key: 'scale', param: 'benchNoiseScale', label: 'Edge noise scale', min: 6, max: 42, step: 2, initial: 18 },
] as const;

const edgeDefaults: Partial<Record<(typeof cliffFields | typeof seabedFields)[number]['key'], number>> = {
  taper: 2.25, ledge: 2, shelfWidth: 18, shelfDepth: 1, shelfCount: 2, shelfFlow: 100,
  shelfBreakup: 100, reefCoverage: 0, reefGap: 1,
};
function benchEdgeFields<const T extends typeof cliffFields[number] | typeof seabedFields[number]>(fields: readonly T[]) {
  return fields.map(field => ({
    ...field, param: `bench${field.param[0].toUpperCase()}${field.param.slice(1)}`,
    min: field.key === 'shelfDepth' ? 0 : field.min,
    initial: edgeDefaults[field.key] ?? field.initial,
  }));
}
export const benchCliffFields = benchEdgeFields(cliffFields);
export const benchShelfFields = benchEdgeFields(seabedFields);
export const benchFields = [...benchShapeFields, ...benchCliffFields, ...benchShelfFields] as const;

export type BenchSettings = Record<typeof benchFields[number]['key'], number>;
type BenchCut = { offset: number; edge: (p: Point) => number };
type BenchPlan = { cuts: BenchCut[]; mainland: number[] };

export function readBenchSettings(params: URLSearchParams): BenchSettings {
  const settings = {} as BenchSettings;
  for (const { key, param, min, max, step, initial } of benchFields) {
    const raw = params.get(param);
    const value = Number(raw);
    settings[key] = raw?.trim() && value >= min && value <= max && (value - min) % step === 0 ? value : initial;
  }
  return settings;
}

export function placeBenches(
  land: Uint8Array, width: number, height: number, tile: number, beaches: Iterable<number>, seed: number,
  axis: { gradient: Point }, { limit, share, breakup, scale }: BenchSettings, strait?: Strait,
): BenchPlan {
  const empty = { cuts: [], mainland: [] };
  if (!limit) return empty;
  const dry = land.slice();
  const centerOf = (i: number) => ({ x: (i % width + 0.5) * tile, y: (Math.floor(i / width) + 0.5) * tile });
  if (strait) for (let i = 0; i < land.length; i++) {
    if (!dry[i]) continue;
    const p = centerOf(i), x = p.x - strait.origin.x, y = p.y - strait.origin.y;
    const t = (x * strait.axis.x + y * strait.axis.y) / strait.length;
    if (t <= 0 || t >= 1) continue;
    const section = straitSection(t, strait.bend);
    if (Math.abs(-x * strait.axis.y + y * strait.axis.x - section.center) < section.halfWidth) dry[i] = 0;
  }
  const mainland = footprintComponents(width, [...dry.keys()], i => Boolean(dry[i]))[0];
  if (!mainland || mainland.length * tile * tile < 3600) return empty;
  const mainMask = new Uint8Array(land.length);
  for (const i of mainland) mainMask[i] = 1;
  const sandy = [...beaches].filter(i => mainMask[i]);
  const points = mainland.map(centerOf);
  const depth = footprintDistance(width, height, [...mainMask.keys()].filter(i => !mainMask[i]));
  if (!mainland.some(i => depth[i] * tile >= 20)) return empty;

  const noise = new FastNoiseLite(seed ^ 0x4b913f);
  noise.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2S);
  noise.SetFrequency(1);
  let best: { cut: BenchCut; score: number } | undefined;
  const angle = Math.atan2(axis.gradient.y, axis.gradient.x);
  const signed = new Float32Array(land.length);
  const validSplit = (cells: number[], mask: Uint8Array, offset: number, minHigh: number, minLow: number, minFace: number) => {
    const high = (i: number) => Boolean(mask[i]) && signed[i] >= offset;
    const low = (i: number) => Boolean(mask[i]) && signed[i] < offset;
    const raised = cells.filter(high);
    if (raised.length < minHigh || cells.length - raised.length < minLow) return;
    const face = raised.filter(i => coastDirections.some(({ x, y }) =>
      i % width + x >= 0 && i % width + x < width && low(i + x + y * width))).length * tile;
    if (face < minFace || footprintComponents(width, raised, high).length !== 1
      || footprintComponents(width, cells, low).length !== 1) return;
    return { raised, face };
  };
  for (const turn of [0, -0.3, 0.3, -0.6, 0.6, -0.95, 0.95, -1.35, 1.35]) {
    const uphill = { x: Math.cos(angle + turn), y: Math.sin(angle + turn) };
    const edge = (p: Point) => {
      const along = (-p.x * uphill.y + p.y * uphill.x) / scale;
      const uneven = noise.GetNoise(along * 0.45, 17) * 0.75 + noise.GetNoise(along, 37) * 0.25;
      return p.x * uphill.x + p.y * uphill.y - uneven * breakup * 0.22;
    };
    const sorted = points.map((p, index) => signed[mainland[index]] = edge(p)).sort((a, b) => a - b);
    const beachEdge = sandy.reduce((max, i) => Math.max(max, signed[i] + 8), -Infinity);
    for (const change of [0, -0.04, 0.04, -0.08, 0.08, -0.12, 0.12, -0.16]) {
      const target = Math.max(0.23, Math.min(0.63, share / 100 + change));
      const offset = Math.max(beachEdge, sorted[Math.floor(sorted.length * (1 - target))]);
      const split = validSplit(mainland, mainMask, offset, mainland.length * 0.22, mainland.length * 0.30,
        Math.max(44, Math.sqrt(mainland.length) * tile * 0.55));
      if (!split) continue;
      const actual = split.raised.length / mainland.length;
      const score = split.face / (Math.sqrt(mainland.length) * tile) * 0.25 -
        Math.abs(actual - share / 100) * 3 - Math.abs(turn) * 0.15;
      if (!best || score > best.score) best = { cut: { offset, edge }, score };
    }
  }
  if (!best) return empty;
  const first = best.cut;
  const cuts = [first];
  if (limit > 1 && mainland.length * tile * tile >= 40000) {
    for (let i = 0; i < mainland.length; i++) signed[mainland[i]] = first.edge(points[i]);
    const raised = mainland.filter(i => signed[i] >= first.offset);
    const raisedMask = new Uint8Array(land.length);
    for (const i of raised) raisedMask[i] = 1;
    const upper = raised.map(i => signed[i]).sort((a, b) => a - b);
    const offset = upper[Math.floor(upper.length * 0.61)];
    if (offset - first.offset >= 42 && validSplit(raised, raisedMask, offset, mainland.length * 0.14, mainland.length * 0.19, 62)) {
      cuts.push({ ...first, offset });
    }
  }
  return { cuts, mainland };
}

export function bakeBenchFootprints(
  plan: BenchPlan, land: Uint8Array, width: number, height: number, tile: number, beaches: readonly number[],
  origin: number, columns: number, rows: number,
) {
  const field = new Uint8Array(columns * rows * 3);
  const fromMain = footprintDistance(width, height, plan.mainland);
  const fromBeach = footprintDistance(width, height, beaches);
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    const p = { x: origin + x + 0.5, y: origin + y + 0.5 };
    const index = (y * columns + x) * 3;
    for (const [tier, { edge, offset }] of plan.cuts.entries()) {
      field[index + tier] = edge(p) >= offset ? 255 : 0;
    }
    const sx = Math.floor(p.x / tile), sy = Math.floor(p.y / tile);
    if (sx < 0 || sx >= width || sy < 0 || sy >= height) continue;
    const i = sy * width + sx;
    // Sample in the same warped space as the coast, allowing interpolation along the rocky rim.
    if (fromMain[i] > 1 || (fromMain[i] > 0 && land[i])) continue;
    if (fromBeach[i] >= 0 && fromBeach[i] * tile <= 8) continue;
    field[index + 2] = 255;
  }
  return field;
}
