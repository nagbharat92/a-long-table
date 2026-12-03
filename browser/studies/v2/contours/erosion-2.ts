import type { IslandMask } from './base-shape';
import type { Surface } from './topography';

export type Erosion2Settings = Readonly<{
  erosionDuration: number;
  erosionDowncutting: number;
  erosionScale: number;
  erosionSediment: number;
  erosionShape: number;
  erosionSeed: number;
}>;

type Erosion2Result = { surface: Surface; flow: Surface; wear: Surface; deposits: Surface };
type Geometry = { cells: Uint8Array; fringe: Float32Array };
const WATER = 0, SHORE = 1, PAINT = 2, LAND = 3;
const COAST_GUARD = 2;
const clamp = (v: number) => Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
const dx = [-1, 1, 0, 0, -1, 1, -1, 1];
const dy = [0, 0, -1, 1, -1, -1, 1, 1];

function random(seed: number, x: number, y: number) {
  let h = seed ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77);
  h = Math.imul(h ^ h >>> 16, 0x7feb352d);
  h = Math.imul(h ^ h >>> 15, 0x846ca68b);
  return ((h ^ h >>> 16) >>> 0) / 0x100000000;
}

function shoreDistance(mask: IslandMask) {
  const { width, height, samples } = mask;
  const distance = new Uint32Array(samples.length);
  // Chessboard distance gives a conservative guard at diagonal shores and one-cell channels.
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
    if (!samples[i]) continue;
    distance[i] = x === 0 || y === 0 || x === width - 1 ? 1 : 1 + Math.min(
      distance[i - 1], distance[i - width - 1], distance[i - width], distance[i - width + 1]);
  }
  for (let y = height - 1; y > 0; y--) for (let x = width - 2; x > 0; x--) {
    const i = y * width + x;
    if (!distance[i]) continue;
    distance[i] = y === height - 1 ? 1 : Math.min(distance[i], 1 + Math.min(
      distance[i + 1], distance[i + width - 1], distance[i + width], distance[i + width + 1]));
  }
  return distance;
}

function align(surface: Surface, mask: IslandMask, distance: Uint32Array, painted?: Uint8Array): Geometry {
  const { width, step, origin, heights } = surface;
  const cells = new Uint8Array(heights.length), fringe = new Float32Array(heights.length);
  const ratio = step / mask.step;
  // Contours' generated surfaces start at mask-local (0, 0). A world-positioned surface
  // may instead share the mask's origin or start at a world-space offset inside it.
  const local = origin.x === 0 && origin.y === 0;
  const offsetX = local ? 0 : (origin.x - mask.origin.x) / mask.step;
  const offsetY = local ? 0 : (origin.y - mask.origin.y) / mask.step;
  const epsilon = 1e-8;
  for (let y = 0, i = 0; y < heights.length / width; y++) {
    const top = Math.floor(offsetY + y * ratio + epsilon);
    const bottom = Math.ceil(offsetY + (y + 1) * ratio - epsilon);
    for (let x = 0; x < width; x++, i++) {
      const left = Math.floor(offsetX + x * ratio + epsilon);
      const right = Math.ceil(offsetX + (x + 1) * ratio - epsilon);
      if (top < 0 || bottom > mask.height || left < 0 || right > mask.width
        || !Number.isFinite(heights[i])) continue;
      let room = Infinity, paint = false;
      // One wet or painted fine cell is enough to protect an overlapping preview cell.
      for (let my = top; my < bottom && room > 0; my++) for (let mx = left; mx < right; mx++) {
        const j = my * mask.width + mx;
        room = Math.min(room, distance[j]);
        paint ||= painted?.[j] === 1;
      }
      if (!room) continue;
      const clearance = (room - 0.5) * mask.step;
      cells[i] = paint ? PAINT : clearance <= COAST_GUARD ? SHORE : LAND;
      if (cells[i] === LAND) {
        const t = Math.min(1, (clearance - COAST_GUARD) / 3);
        fringe[i] = t * t * (3 - 2 * t);
      }
    }
  }
  return { cells, fringe };
}

function solve(source: Surface, { cells, fringe }: Geometry, duration: number, downcut: number,
  scale: number, sediment: number, shape: number, seed: number, interactive: boolean): Erosion2Result {
  const { width, step, heights } = source;
  const count = heights.length, height = count / width;
  const field = (values = new Float32Array(count)): Surface => ({ ...source, heights: values });
  const flow = field(), wear = field(), deposits = field();
  if (!cells.includes(LAND)) return { surface: source, flow, wear, deposits };

  const z = Float64Array.from(heights);
  const active = new Int32Array(count), route = new Int32Array(count), crest = new Int32Array(count);
  const order = new Int32Array(count), pending = new Uint8Array(count);
  const slope = new Float32Array(count), rain = new Float32Array(count);
  const stress = new Float32Array(count), water = new Float64Array(count), load = new Float64Array(count);
  const floorGap = new Float64Array(count), delta = new Float64Array(count);
  const lockedFloor = new Float32Array(count).fill(-Infinity);
  const offset = dx.map((x, d) => x + dy[d] * width);
  const invStep = 1 / step, invDiagonal = Math.SQRT1_2 / step;
  const passes = interactive ? 2 + Math.floor(2 * duration) : 2 + Math.floor(10 * duration);
  const incision = 10 * duration * downcut / passes;
  const spreadLoss = step / (0.55 + 9 * scale * scale);
  const shoreOutlet = -2, basin = -1;
  const summitMobility = clamp((shape - 0.35) / 0.65);

  let length = 0;
  for (let i = 0; i < count; i++) {
    if (!cells[i]) continue;
    const x = i % width, y = Math.floor(i / width);
    // Keep one original uphill neighbour as a witness against making new summits.
    let high = heights[i], uphill = -1;
    for (let d = 0; d < 8; d++) {
      if (x + dx[d] < 0 || x + dx[d] >= width || y + dy[d] < 0 || y + dy[d] >= height) continue;
      if (d >= 4 && (!cells[i + dx[d]] || !cells[i + dy[d] * width])) continue;
      const j = i + offset[d];
      if (cells[j] && heights[j] > high) { high = heights[j]; uphill = j; }
    }
    if (cells[i] === LAND) {
      active[length++] = i;
      rain[i] = step * step * (0.85 + 0.3 * random(seed, x, y));
      crest[i] = uphill;
    } else if (uphill >= 0 && cells[uphill] === LAND) {
      // Carving around an exact, protected elevation must not turn it into a new summit.
      lockedFloor[uphill] = Math.max(lockedFloor[uphill], heights[i]);
    }
  }

  for (let pass = 0; pass < passes; pass++) {
    let tail = 0;
    for (let k = 0; k < length; k++) {
      const i = active[k], x = i % width, y = Math.floor(i / width);
      let best = basin, grade = 0;
      for (let d = 0; d < 8; d++) {
        if (x + dx[d] < 0 || x + dx[d] >= width || y + dy[d] < 0 || y + dy[d] >= height) continue;
        if (d >= 4) {
          const a = cells[i + dx[d]], b = cells[i + dy[d] * width];
          if (!a || !b || a === PAINT || b === PAINT) continue;
        }
        const j = i + offset[d], cell = cells[j];
        if (cell !== LAND && cell !== SHORE) continue;
        const g = (z[i] - z[j]) * (d < 4 ? invStep : invDiagonal);
        if (g > grade) { grade = g; best = cell === SHORE ? shoreOutlet : j; }
      }
      route[i] = best;
      slope[i] = grade;
      if (best >= 0) pending[best]++;
      water[i] = rain[i];
      floorGap[i] = z[i] - lockedFloor[i];
    }
    for (let k = 0; k < length; k++) {
      const i = active[k], j = crest[i];
      if (!pending[i]) order[tail++] = i;
      if (j >= 0 && cells[j] === LAND) floorGap[j] = Math.min(floorGap[j], z[j] - z[i]);
    }
    // Strict downhill D8 edges form a DAG. One linear traversal accumulates every catchment.
    for (let k = 0; k < tail; k++) {
      const i = order[k], j = route[i];
      if (j >= 0) {
        water[j] += water[i];
        if (--pending[j] === 0) order[tail++] = j;
      }
      flow.heights[i] += water[i] / passes;
      const runoff = Math.max(0, Math.sqrt(water[i]) - 0.65 * step);
      stress[i] = runoff / (5 + runoff);
    }

    // Spread only channel *stress*, not water or sediment. Its finite falloff makes
    // stronger channels wider. Both sweeps stop at water, shore and painted cells.
    if (spreadLoss < 1) {
      for (let k = 0; k < length; k++) {
        const i = active[k];
        if (i % width) stress[i] = Math.max(stress[i], stress[i - 1] - spreadLoss);
      }
      for (let k = length - 1; k >= 0; k--) {
        const i = active[k];
        if (i % width < width - 1) stress[i] = Math.max(stress[i], stress[i + 1] - spreadLoss);
      }
      for (let k = 0; k < length; k++) {
        const i = active[k];
        if (i >= width) stress[i] = Math.max(stress[i], stress[i - width] - spreadLoss);
      }
      for (let k = length - 1; k >= 0; k--) {
        const i = active[k];
        if (i + width < count) stress[i] = Math.max(stress[i], stress[i + width] - spreadLoss);
      }
    }

    // Revisit the same DAG with sediment. Changes commit together so transport sees one
    // terrain per storm, and no cell deposits more material than it actually received.
    for (let k = 0; k < tail; k++) {
      const i = order[k], j = route[i], uphill = crest[i];
      const grade = slope[i];
      const power = incision * stress[i] * grade / (0.45 + grade);
      const capacity = power * (2.5 + 7.5 * (1 - sediment));
      const carried = load[i];
      if (carried > capacity) {
        const room = uphill < 0 ? 0 : 0.45 * (z[uphill] - z[i]);
        const settled = (carried - capacity) * sediment * fringe[i];
        delta[i] = Math.min(settled, Math.max(0, room));
      } else {
        const cut = Math.min(power, capacity - carried) * fringe[i] * (uphill < 0 ? summitMobility : 1);
        const drop = j >= 0 ? z[i] - z[j] : grade * step;
        delta[i] = -Math.min(cut, 0.45 * Math.max(0, Math.min(drop, floorGap[i])));
      }
      const remaining = carried - delta[i];
      // A pit keeps its suspended load for the next storm; a shore outlet exports it.
      load[i] = j === basin ? remaining : 0;
      if (j >= 0) load[j] += remaining;
    }

    for (let k = 0; k < length; k++) {
      const i = active[k];
      z[i] += delta[i];
    }
  }

  const out = heights.slice();
  let changed = false;
  for (let k = 0; k < length; k++) {
    const i = active[k];
    out[i] = z[i];
    const change = out[i] - heights[i];
    if (change < 0) wear.heights[i] = -change;
    if (change > 0) deposits.heights[i] = change;
    changed ||= change !== 0;
  }
  return { surface: changed ? field(out) : source, flow, wear, deposits };
}

/**
 * Independent hydraulic approximation inspired by Gaea's public Erosion_2 controls.
 * Flow is mean accumulated runoff area on editable land, not a normalized map.
 * Wear and deposits are positive net elevation losses/gains in source units. Terrain
 * mass can leave at protected shore outlets or remain suspended in inland basins.
 * Treat inputs (including mask pixels) and cached results as immutable.
 */
export function createErosion2(): (surface: Surface, mask: IslandMask, settings: Erosion2Settings,
  interactive?: boolean, protectedCoast?: Uint8Array) => Erosion2Result {
  type Entry = { mask: IslandMask; paint?: Uint8Array; key: string; geometry?: Geometry; result: Erosion2Result };
  const cached = new WeakMap<Surface, (Entry | undefined)[]>();
  const distances = new WeakMap<IslandMask, Uint32Array>();
  return (surface, mask, settings, interactive = false, protectedCoast) => {
    const duration = clamp(settings.erosionDuration), cut = clamp(settings.erosionDowncutting);
    const scale = clamp(settings.erosionScale), sediment = clamp(settings.erosionSediment);
    const shape = clamp(settings.erosionShape), seed = settings.erosionSeed | 0;
    const key = duration ? `${duration}/${cut}/${scale}/${sediment}/${shape}/${seed}` : '';
    const tier = Number(interactive), tiers = cached.get(surface) ?? [];
    const previous = tiers[tier];
    const sameInput = previous?.mask === mask && previous.paint === protectedCoast;
    if (sameInput && previous.key === key) return previous.result;
    let geometry = sameInput ? previous.geometry : undefined;
    let result: Erosion2Result;
    if (!duration) {
      const empty = (): Surface => ({ ...surface, heights: new Float32Array(surface.heights.length) });
      result = { surface, flow: empty(), wear: empty(), deposits: empty() };
    } else {
      let distance = distances.get(mask);
      if (!distance) {
        distance = shoreDistance(mask);
        distances.set(mask, distance);
      }
      geometry ??= align(surface, mask, distance, protectedCoast);
      result = solve(surface, geometry, duration, cut, scale, sediment, shape, seed, interactive);
    }
    tiers[tier] = { mask, paint: protectedCoast, key, geometry, result };
    cached.set(surface, tiers);
    return result;
  };
}
