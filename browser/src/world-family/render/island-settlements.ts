import type { Point, World } from '../core/contracts';
import { ascentSectionPolygon, ascentSurfaceSections, type IslandAscent } from '../core/island-ascents';
import type { LandTriangle } from '../core/landform-study';
import type { IslandMainRoad } from './island-main-road';
import { rasterLandform, type LandPalette } from './landform-study';
import { pixelMaskDistances } from './pixel-mask';
import { selectIslandSettlementSites, type SettlementLandBudget, type SettlementOpportunity } from './island-settlement-selection';

export interface SettlementSettings {
  mainRadius: number;
  hamletRadius: number;
  margin: number;
  gap: number;
  maxHamlets: number;
  minFarmlandArea: number;
  countrysidePercent: number;
}
export interface SettlementCircle {
  id: string;
  kind: 'main' | 'hamlet';
  center: Point;
  radius: number;
  farmlandArea: number;
  roadside?: boolean;
  /** Connected, exclusively reserved unit field squares, identified by y * rasterWidth + x. */
  farmlandPixels?: readonly number[];
}
export interface IslandSettlements {
  status: 'ready' | 'partial' | 'unsupported';
  message: string;
  circles: readonly SettlementCircle[];
  settings: Readonly<SettlementSettings>;
  rejected: readonly { reason: string; count: number }[];
  /** Supremum buffered radius at the fixed commons; touching forbidden squares is excluded. */
  mainClearance?: number;
  budget?: SettlementLandBudget;
  opportunities: readonly SettlementOpportunity[];
}

// Provisional art-direction envelopes, not physical measurements. No automatic shrinking.
export const DEFAULT_SETTLEMENT_SETTINGS: Readonly<SettlementSettings> = Object.freeze({
  mainRadius: 24, hamletRadius: 16, margin: 2, gap: 16, maxHamlets: 32, countrysidePercent: 50,
  minFarmlandArea: Math.ceil(Math.PI * 16 * 16 * 2),
});
const MAX_CANDIDATES = 1024;
const STEPS = [[0, -1], [-1, 0], [1, 0], [0, 1]] as const;
const separation = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function summedMask(mask: Uint8Array, width: number, height: number) {
  const stride = width + 1, sums = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += mask[y * width + x];
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
    }
  }
  return (left: number, top: number, right: number, bottom: number) =>
    left < 0 || top < 0 || right >= width || bottom >= height ? Infinity
      : sums[(bottom + 1) * stride + right + 1] - sums[top * stride + right + 1]
        - sums[(bottom + 1) * stride + left] + sums[top * stride + left];
}
type RectangleSum = ReturnType<typeof summedMask>;

/** Every square intersecting the closed disk is tested, including its interior. */
function diskFits(center: Point, radius: number, sum: RectangleSum, width: number, height: number) {
  if (center.x - radius <= 0 || center.y - radius <= 0
    || center.x + radius >= width || center.y + radius >= height) return false;
  for (let y = Math.ceil(center.y - radius) - 1; y <= Math.floor(center.y + radius); y++) {
    const dy = Math.max(y - center.y, center.y - y - 1, 0);
    const reach = Math.sqrt(Math.max(0, radius * radius - dy * dy));
    if (sum(Math.ceil(center.x - reach) - 1, y, Math.floor(center.x + reach), y) !== 0) return false;
  }
  return true;
}

/** Convex polygon / closed pixel-square SAT; also handles a projected vertical cliff line. */
function intersectsSquare(polygon: readonly Point[], x: number, y: number) {
  for (let i = -2; i < polygon.length; i++) {
    const a = polygon[Math.max(0, i)], b = polygon[(Math.max(0, i) + 1) % polygon.length];
    const nx = i === -2 ? 1 : i === -1 ? 0 : a.y - b.y;
    const ny = i === -2 ? 0 : i === -1 ? 1 : b.x - a.x;
    if (!nx && !ny) continue;
    let min = Infinity, max = -Infinity;
    for (const p of polygon) {
      const projection = nx * p.x + ny * p.y;
      min = Math.min(min, projection);
      max = Math.max(max, projection);
    }
    const corner = nx * x + ny * y;
    const squareMin = corner + Math.min(0, nx) + Math.min(0, ny);
    const squareMax = corner + Math.max(0, nx) + Math.max(0, ny);
    if (max < squareMin - 1e-8 || min > squareMax + 1e-8) return false;
  }
  return true;
}

export function createIslandSettlements(
  world: World, triangles: readonly LandTriangle[], ascents: readonly IslandAscent[],
  isGrass: (x: number, y: number) => boolean, road: IslandMainRoad,
  options: Partial<SettlementSettings> = {},
): IslandSettlements {
  const settings = Object.freeze({ ...DEFAULT_SETTLEMENT_SETTINGS, ...options });
  const width = world.width * world.tileSize, height = world.height * world.tileSize;
  if (![world.width, world.height, world.tileSize, width, height].every(value => Number.isFinite(value) && value > 0)
    || !Number.isInteger(width) || !Number.isInteger(height) || width * height > 2048 * 2048) {
    throw new RangeError('Settlement planning requires a positive bounded world-space grid (at most 2048² pixels).');
  }
  for (const key of ['mainRadius', 'hamletRadius', 'margin', 'gap', 'minFarmlandArea'] as const) {
    if (!Number.isFinite(settings[key]) || settings[key] <= 0) {
      throw new RangeError(`Settlement ${key} must be finite and positive.`);
    }
  }
  if (!Number.isInteger(settings.maxHamlets) || settings.maxHamlets < 0 || settings.maxHamlets > 32) {
    throw new RangeError('Settlement safety ceiling must be an integer from 0 to 32.');
  }
  if (!Number.isFinite(settings.countrysidePercent) || settings.countrysidePercent < 0 || settings.countrysidePercent > 100) {
    throw new RangeError('Settlement countryside reserve must be from 0 to 100 percent.');
  }
  if (!Number.isFinite(road.width) || road.width <= 0 || road.width > 2048) {
    throw new RangeError('Settlement access requires a finite positive road width of at most 2048.');
  }
  if (triangles.some(t => !Number.isInteger(t.level) || t.level < 0 || t.level > 127
    || t.vertices.some(p => ![p.x, p.y, p.z].every(Number.isFinite)))) {
    throw new RangeError('Settlement terrain requires finite vertices and elevation levels from 0 to 127.');
  }
  for (const ascent of ascents) for (const section of ascentSurfaceSections(ascent)) {
    const axis = section.axis ?? ascent;
    if (![section.from, section.to, section.fromHeight, section.toHeight, section.fromWidth, section.toWidth,
      axis.origin.x, axis.origin.y, axis.direction.x, axis.direction.y].every(Number.isFinite)
      || section.to <= section.from || section.fromWidth <= 0 || section.toWidth <= 0
      || Math.abs(Math.hypot(axis.direction.x, axis.direction.y) - 1) > 1e-6) {
      throw new RangeError('Settlement ascent footprints require finite nondegenerate sections and unit axes.');
    }
  }
  if (road.commons && (![road.commons.center.x, road.commons.center.y, road.commons.radius].every(Number.isFinite)
    || road.commons.radius <= 0 || road.commons.center.x < 0 || road.commons.center.y < 0
    || road.commons.center.x >= width || road.commons.center.y >= height)) {
    throw new RangeError('Settlement commons must have a finite in-bounds center and positive radius.');
  }
  const circles: SettlementCircle[] = [], rejections = new Map<string, number>();
  let mainClearance: number | undefined;
  let budget: SettlementLandBudget | undefined;
  let opportunities: readonly SettlementOpportunity[] = [];
  const reject = (reason: string, count = 1) => rejections.set(reason, (rejections.get(reason) ?? 0) + count);
  const finish = (status: IslandSettlements['status'], message: string): IslandSettlements => ({
    status, message: `Selected ${circles.length} settlement ${circles.length === 1 ? 'circle' : 'circles'}. ${message}`,
    circles, settings, rejected: [...rejections].map(([reason, count]) => ({ reason, count })), mainClearance, budget, opportunities,
  });
  if (!road.commons) {
    reject('missing commons');
    return finish('unsupported', 'Missing road commons; no fixed main anchor or settlement placement is available.');
  }
  const color = [0, 0, 0] as const;
  const palette: LandPalette = {
    water: color, top: color, light: color, middle: color, dark: color,
    levels: Array.from({ length: 1 + triangles.reduce((max, t) => Math.max(max, t.level), 0) }, () => color),
  };
  const raster = rasterLandform('plan', palette, [], {
    triangles, viewport: { width, height, origin: { x: 0, y: 0 } }, shadePlan: true,
    shade: triangle => {
      const flat = triangle.vertices.every(p => Math.abs(p.z) < 1e-7)
        && !triangle.submerged && triangle.layer !== 'beaches';
      return [Number(flat && triangle.level === 0 && triangle.ascentId === undefined), Number(flat), 0];
    },
  });
  const count = width * height, footprint = new Uint8Array(count), landing = new Uint8Array(count);
  const cliffs = new Uint8Array(count);
  function mark(polygon: readonly Point[], mask: Uint8Array) {
    const left = Math.max(0, Math.ceil(Math.min(...polygon.map(p => p.x))) - 1);
    const right = Math.min(width - 1, Math.floor(Math.max(...polygon.map(p => p.x))));
    const top = Math.max(0, Math.ceil(Math.min(...polygon.map(p => p.y))) - 1);
    const bottom = Math.min(height - 1, Math.floor(Math.max(...polygon.map(p => p.y))));
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      if (intersectsSquare(polygon, x, y)) mask[y * width + x] = 1;
    }
  }
  for (const ascent of ascents) for (const section of ascentSurfaceSections(ascent)) {
    const polygon = ascentSectionPolygon(ascent, section);
    mark(polygon, footprint);
    if (ascent.lowerLevel === 0 && section.role === 'pocket'
      && Math.abs(section.fromHeight) < 1e-7 && Math.abs(section.toHeight) < 1e-7) mark(polygon, landing);
  }
  for (const triangle of triangles) {
    if (triangle.plane !== 'top' && !triangle.submerged && triangle.vertices.some(p => p.z >= 0)) {
      mark(triangle.vertices, cliffs);
    }
  }
  const blocked = new Uint8Array(count), traversalBlocked = new Uint8Array(count), roads = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const x = i % width + 0.5, y = Math.floor(i / width) + 0.5;
    const turf = isGrass(x, y), base = raster.pixels[i * 4] === 1;
    const dry = Number.isFinite(raster.depth[i]) && Math.abs(raster.depth[i]) < 1e-7
      && !raster.submerged?.[i] && !raster.beach?.[i] && !cliffs[i] && turf;
    blocked[i] = Number(!dry || !base || footprint[i] === 1);
    traversalBlocked[i] = Number(!dry || !(base && !footprint[i]
      || landing[i] && raster.pixels[i * 4 + 1] === 1));
    const coverage = road.coverage(x, y, 0);
    if (!Number.isFinite(coverage) || coverage < 0 || coverage > 1) {
      throw new RangeError('Settlement road coverage must be finite and between 0 and 1.');
    }
    roads[i] = Number(coverage > 0);
  }
  const terrainSum = summedMask(blocked, width, height);
  const main: SettlementCircle = {
    id: 'main', kind: 'main', center: { ...road.commons.center }, radius: settings.mainRadius, farmlandArea: 0,
  };
  let nearestSquared = Math.min(main.center.x, main.center.y, width - main.center.x, height - main.center.y) ** 2;
  for (let i = 0; i < count; i++) {
    if (!blocked[i]) continue;
    const x = i % width, y = Math.floor(i / width);
    const dx = Math.max(x - main.center.x, main.center.x - x - 1, 0);
    const dy = Math.max(y - main.center.y, main.center.y - y - 1, 0);
    nearestSquared = Math.min(nearestSquared, dx * dx + dy * dy);
  }
  mainClearance = Math.sqrt(nearestSquared);
  const mainFits = diskFits(main.center, main.radius + settings.margin, terrainSum, width, height);
  if (mainFits) circles.push(main);
  else reject('main envelope does not fit');
  const mainMessage = (mainFits ? 'Main envelope fits at the fixed commons.' : 'Main envelope does not fit at the fixed commons; commons was not moved.')
    + ` Required buffered radius ${main.radius + settings.margin}; available clearance ${mainClearance.toFixed(2)} (strictly greater clearance required).`;

  const traversalSum = summedMask(traversalBlocked, width, height);
  const open = new Uint8Array(count), reachable = new Uint8Array(count), queue = new Int32Array(count);
  const roadRadius = road.width / 2, half = roadRadius + 0.5;
  let head = 0, tail = 0;
  for (let i = 0; i < count; i++) {
    if (traversalBlocked[i]) continue;
    const x = i % width + 0.5, y = Math.floor(i / width) + 0.5;
    // The square includes a half-step beyond the road radius. Two 4-neighbour nodes
    // therefore cover the complete swept road-width capsule, not just its endpoints.
    if (traversalSum(Math.ceil(x - half) - 1, Math.ceil(y - half) - 1,
      Math.floor(x + half), Math.floor(y + half)) !== 0) continue;
    open[i] = 1;
    if (roads[i] && road.coverage(x, y, 0) >= 0.5) {
      reachable[i] = 1;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++], x = i % width, y = Math.floor(i / width);
    for (const [dx, dy] of STEPS) {
      const nx = x + dx, ny = y + dy, next = ny * width + nx;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || !open[next] || reachable[next]) continue;
      reachable[next] = 1;
      queue[tail++] = next;
    }
  }
  if (!tail) {
    reject('no road-width-safe lowland network');
    return finish('partial', `${mainMessage} No road-width-safe lowland connection; no farming settlements.`);
  }

  // Octile distances rank only; diskFits is the geometric proof. Capping reach
  // prevents deep interiors dominating broad regions or overflowing huge options.
  const radius = settings.hamletRadius + settings.margin;
  const ranking = pixelMaskDistances(width, height, blocked, Math.min(2048, radius + settings.gap + 1));
  const binSize = Math.max(4, Math.min(2048, Math.ceil(settings.hamletRadius / 2)));
  const bins = new Map<number, number>(), columns = Math.ceil(width / binSize);
  for (let i = 0; i < count; i++) {
    if (blocked[i]) continue;
    if (!reachable[i]) { reject('inaccessible terrain pixel'); continue; }
    const x = i % width, y = Math.floor(i / width);
    const boundary = Math.min(x + 0.5, y + 0.5, width - x - 0.5, height - y - 0.5);
    ranking[i] = Math.min(ranking[i], boundary);
    const bin = Math.floor(y / binSize) * columns + Math.floor(x / binSize);
    const previous = bins.get(bin);
    if (previous === undefined || ranking[i] > ranking[previous]) bins.set(bin, i);
  }
  const spatial = [...bins.values()].sort((a, b) => a - b);
  const stride = Math.max(1, Math.ceil(spatial.length / MAX_CANDIDATES));
  const candidates: number[] = [];
  for (let start = 0; start < spatial.length; start += stride) {
    candidates.push(spatial.slice(start, start + stride).reduce((a, b) => ranking[b] > ranking[a] ? b : a));
  }
  if (stride > 1) reject('candidate search budget', spatial.length - candidates.length);
  const valid: { center: Point; clearance: number }[] = [];
  for (const i of candidates.sort((a, b) => ranking[b] - ranking[a] || a - b)) {
    const center = { x: i % width + 0.5, y: Math.floor(i / width) + 0.5 };
    if (separation(center, main.center) < settings.hamletRadius + main.radius + settings.gap) {
      reject('envelope spacing'); continue;
    }
    if (!diskFits(center, radius, terrainSum, width, height)) { reject('buffered terrain fit'); continue; }
    valid.push({ center, clearance: ranking[i] });
  }
  const selected = selectIslandSettlementSites(width, height, blocked, reachable, roads, main, settings, valid, road.width);
  circles.push(...selected.circles);
  budget = selected.budget;
  opportunities = selected.opportunities;
  for (const site of opportunities) if (site.status !== 'selected') reject(`opportunity: ${site.status}`);
  if (!selected.circles.length) reject('no viable farming site');
  const bounded = rejections.has('candidate search budget') ? ' Candidate search was bounded; additional sites may exist.' : '';
  return finish(mainFits && !budget.countrysideShortfall && budget.stopReason !== 'safety ceiling' ? 'ready' : 'partial',
    `${mainMessage} ${selected.circles.length} farming settlements from ${opportunities.length} terrain opportunities. `
    + `Stopped: ${budget.stopReason}. ${settings.countrysidePercent}% countryside reserve; radii and hard constraints unchanged.${bounded}`);
}
