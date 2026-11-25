import EasyStar from 'easystarjs';
import type { Point, World } from '../core/contracts';
import { ascentHeightAt, ascentSectionCoordinates, ascentSectionPosition, type IslandAscent } from '../core/island-ascents';
import type { LandTriangle } from '../core/landform-study';
import { createGroundBeachClearance } from './island-ground-mask';
import type { IslandShoreField } from './island-shore-field';
import { crossesItself, joinRoad, roadLength, roundRoadCorners } from './island-road-layout';
import { beachRoadNormal, beachRoadSand, createBeachRoadMouth, visitBeachRoadMouth, type BeachRoadMouth } from './island-road-beach';
import { roundBeachRoadJunctions } from './island-road-junction';
import { rasterLandform, type LandPalette } from './landform-study';
import { createIslandAscentRoad, type IslandAscentRoad } from './island-ascent-road';

export const MAIN_ROAD_WIDTH = 4;
export const MAIN_ROAD_MIN_BEACH_AREA = 512;
export const MAIN_ROAD_COLOR = [199, 180, 137] as const;
export const COMMONS_RADIUS = 12;
export const COMMONS_FRONTAGE = 6;
interface RoadPath {
  commonsEntrance: Point;
  points: readonly Point[];
  length: number;
}
export interface IslandBeachRoad extends RoadPath {
  beachId: number;
  beachEntrance: Point;
  mouth: BeachRoadMouth;
}
export interface IslandUplandRoad extends RoadPath {
  ascentId: number;
  slopeEntrance: Point;
}
export interface IslandRoadCommons {
  center: Point;
  radius: number;
  frontage: number;
  entrances: readonly Point[];
}
export interface IslandMainRoad {
  status: 'ready' | 'partial' | 'unsupported';
  message: string;
  routes: readonly IslandBeachRoad[];
  uplandRoutes: readonly IslandUplandRoad[];
  ascentRoad: IslandAscentRoad | undefined;
  uplandIssue: string | undefined;
  commons: IslandRoadCommons | undefined;
  beaches: number;
  skippedBeaches: number;
  unconnected: readonly { beachId: number; reason: string }[];
  width: number;
  length: number;
  coverage(x: number, y: number, z?: number): number;
  sandCoverage(x: number, y: number): number;
}

const GRID = 2;
const RADIUS = MAIN_ROAD_WIDTH / 2;
const DIRECTIONS = [
  { x: 0, y: -1, entry: EasyStar.TOP }, { x: 1, y: -1, entry: EasyStar.TOP_RIGHT },
  { x: 1, y: 0, entry: EasyStar.RIGHT }, { x: 1, y: 1, entry: EasyStar.BOTTOM_RIGHT },
  { x: 0, y: 1, entry: EasyStar.BOTTOM }, { x: -1, y: 1, entry: EasyStar.BOTTOM_LEFT },
  { x: -1, y: 0, entry: EasyStar.LEFT }, { x: -1, y: -1, entry: EasyStar.TOP_LEFT },
] as const;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function createIslandMainRoad(
  world: World, triangles: readonly LandTriangle[], ascents: readonly IslandAscent[],
  shore: IslandShoreField, isGrass: (x: number, y: number) => boolean,
  isBeach: (x: number, y: number) => boolean,
  isDrySand: (x: number, y: number) => boolean,
): IslandMainRoad {
  const width = world.width * world.tileSize, height = world.height * world.tileSize;
  if (![width, height].every(value => Number.isInteger(value) && value > 0) || width * height > 2048 * 2048) {
    throw new RangeError('Main-road planning requires a bounded world-space grid.');
  }
  const finite = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('Main-road coordinates must be finite.');
  };
  const color = [0, 0, 0] as const;
  const palette: LandPalette = {
    water: color, top: color, light: color, middle: color, dark: color,
    levels: Array.from({ length: 1 + Math.max(0, ...triangles.map(triangle => triangle.level)) }, () => color),
  };
  const raster = rasterLandform('plan', palette, [], {
    triangles, viewport: { width, height, origin: { x: 0, y: 0 } },
  });
  const landings = ascents.flatMap(ascent => {
    const section = ascent.sections.at(-1);
    return ascent.lowerLevel === 0 && section?.role === 'pocket'
      && Math.abs(section.fromHeight) < 1e-7 && Math.abs(section.toHeight) < 1e-7 ? [{ ascent, section }] : [];
  });
  const landing = Uint8Array.from(raster.depth, (z, i) => Number(Math.abs(z) < 1e-7 && landings.some(({ ascent, section }) => {
    const local = ascentSectionCoordinates(ascent, section, { x: i % width + 0.5, y: Math.floor(i / width) + 0.5 });
    const t = (local.x - section.from) / (section.to - section.from);
    return t >= 0 && t <= 1 && Math.abs(local.y) <= (section.fromWidth + (section.toWidth - section.fromWidth) * t) / 2;
  })));
  const blocked = Uint8Array.from(raster.depth, (z, i) => Number(
    Math.abs(z) > 1e-7 || (raster.levels[i] !== 0 && !landing[i]) || raster.beach?.[i] === 1
      || !isGrass(i % width + 0.5, Math.floor(i / width) + 0.5)
      || (!landing[i] && ascents.some(ascent => ascentHeightAt(ascent, { x: i % width + 0.5, y: Math.floor(i / width) + 0.5 }) !== undefined)),
  ));
  const beachLabels = new Int32Array(width * height).fill(-1);
  const beaches: { id: number; center: Point }[] = [];
  let skippedBeaches = 0;
  const sand = Uint8Array.from(raster.depth, (z, i) => Number(
    Number.isFinite(z) && z <= 1e-7 && raster.levels[i] === 0 && !raster.submerged?.[i]
      && isBeach(i % width + 0.5, Math.floor(i / width) + 0.5),
  ));
  for (let i = 0; i < sand.length; i++) {
    if (!sand[i] || beachLabels[i] !== -1) continue;
    const id = beaches.length, pixels = [i];
    beachLabels[i] = id;
    let x = 0, y = 0, coastal = false;
    for (let cursor = 0; cursor < pixels.length; cursor++) {
      const current = pixels[cursor], px = current % width, py = Math.floor(current / width);
      x += px + 0.5;
      y += py + 0.5;
      if (!coastal && shore.sample(px + 0.5, py + 0.5).beachDistance <= world.tileSize) coastal = true;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nx = px + dx, ny = py + dy, next = ny * width + nx;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height || !sand[next] || beachLabels[next] !== -1) continue;
        beachLabels[next] = id;
        pixels.push(next);
      }
    }
    if (coastal && pixels.length >= MAIN_ROAD_MIN_BEACH_AREA) {
      beaches.push({ id, center: { x: x / pixels.length, y: y / pixels.length } });
    } else {
      if (coastal) skippedBeaches++;
      for (const pixel of pixels) beachLabels[pixel] = -2;
    }
  }
  const clearanceAt = createGroundBeachClearance(width, height, blocked);
  const drySandAt = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const index = Math.floor(y) * width + Math.floor(x);
    return sand[index] === 1 && Math.abs(raster.depth[index]) < 1e-7
      && !raster.beach?.[index] && isDrySand(x, y);
  };
  const supportedAt = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height
    && (!blocked[Math.floor(y) * width + Math.floor(x)] || drySandAt(x, y));
  const beachClearance = createGroundBeachClearance(width, height,
    Uint8Array.from(sand, (_, i) => Number(drySandAt(i % width + 0.5, Math.floor(i / width) + 0.5))));
  const inlandAt = (x: number, y: number) => beachClearance({ x, y, z: 0 });
  const mouthFits = (mouth: BeachRoadMouth) => visitBeachRoadMouth(mouth, MAIN_ROAD_WIDTH, inlandAt,
    (x, y) => x >= 0 && y >= 0 && x < width && y < height
      && (!blocked[y * width + x] || sand[y * width + x] === 1));
  const clearance = (point: Point) => {
    if (point.x < 1 || point.y < 1 || point.x >= width - 1 || point.y >= height - 1) return 0;
    return clearanceAt({ ...point, z: 0 });
  };
  const cols = Math.floor(width / GRID), rows = Math.floor(height / GRID), count = cols * rows;
  const pointAt = (index: number): Point => ({
    x: (index % cols + 0.5) * GRID, y: (Math.floor(index / cols) + 0.5) * GRID,
  });
  const open = Uint8Array.from({ length: count }, (_, i) => Number(clearance(pointAt(i)) >= RADIUS + 0.5));
  const indexAt = (x: number, y: number) => x < 0 || y < 0 || x >= cols || y >= rows ? -1 : y * cols + x;
  function segmentClear(a: Point, b: Point): boolean {
    const steps = Math.max(1, Math.ceil(distance(a, b) * 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (clearance({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }) < RADIUS + 0.5) return false;
    }
    return true;
  }
  const components = new Int32Array(count).fill(-1);
  const groups: number[][] = [];
  for (let i = 0; i < count; i++) {
    if (!open[i] || components[i] >= 0) continue;
    const group = [i], id = groups.length;
    components[i] = id;
    for (let cursor = 0; cursor < group.length; cursor++) {
      const current = group[cursor], x = current % cols, y = Math.floor(current / cols);
      for (const step of DIRECTIONS.filter(step => !step.x || !step.y)) {
        const next = indexAt(x + step.x, y + step.y);
        if (next < 0 || !open[next] || components[next] >= 0 || !segmentClear(pointAt(current), pointAt(next))) continue;
        components[next] = id;
        group.push(next);
      }
    }
    groups.push(group);
  }
  const entrances = ascents.flatMap(ascent => {
    const last = ascent.sections.at(-1);
    if (ascent.lowerLevel !== 0 || !last || Math.abs(last.toHeight) > 1e-7) return [];
    const entrance = ascentSectionPosition(ascent, last,
      landings.some(candidate => candidate.ascent === ascent) ? last.from : last.to);
    const direction = last.axis?.direction ?? ascent.direction;
    // Approach the downhill mouth head-on, not the nearest side of its bounding box.
    for (let offset = RADIUS + 0.5; offset <= RADIUS + GRID * 3; offset += 0.5) {
      const endpoint = { x: entrance.x + direction.x * offset, y: entrance.y + direction.y * offset };
      if (clearance(endpoint) < RADIUS + 0.5) continue;
      let end = -1, nearest = Infinity;
      const gx = Math.floor(endpoint.x / GRID), gy = Math.floor(endpoint.y / GRID);
      for (let y = gy - 2; y <= gy + 2; y++) for (let x = gx - 2; x <= gx + 2; x++) {
        const i = indexAt(x, y);
        if (i < 0 || !open[i]) continue;
        const d = distance(pointAt(i), endpoint);
        if (d < nearest && segmentClear(pointAt(i), endpoint)) { end = i; nearest = d; }
      }
      if (end >= 0) return [{ ascentId: ascent.id, entrance, endpoint, end, direction }];
    }
    // A flat terminal pocket may open onto grass at its side while its nose meets sand.
    const flanks: { ascentId: number; entrance: Point; endpoint: Point; end: number; direction: Point }[] = [];
    if (last.role === 'pocket' && Math.abs(last.fromHeight) < 1e-7) {
      for (const fraction of [0.5, 0.7, 0.3]) for (const side of [-1, 1]) {
        const along = last.from + (last.to - last.from) * fraction;
        const outward = { x: -direction.y * side, y: direction.x * side };
        const half = (last.fromWidth + (last.toWidth - last.fromWidth) * fraction) / 2;
        const mouth = ascentSectionPosition(ascent, last, along, half * side);
        const endpoint = { x: mouth.x + outward.x * (RADIUS + 0.5), y: mouth.y + outward.y * (RADIUS + 0.5) };
        if (clearance(endpoint) < RADIUS + 0.5) continue;
        let end = -1, nearest = Infinity;
        const gx = Math.floor(endpoint.x / GRID), gy = Math.floor(endpoint.y / GRID);
        for (let y = gy - 2; y <= gy + 2; y++) for (let x = gx - 2; x <= gx + 2; x++) {
          const index = indexAt(x, y);
          if (index < 0 || !open[index]) continue;
          const gap = distance(endpoint, pointAt(index));
          if (gap < nearest && segmentClear(endpoint, pointAt(index))) { end = index; nearest = gap; }
        }
        if (end >= 0) flanks.push({ ascentId: ascent.id, entrance: mouth, endpoint, end, direction: outward });
      }
    }
    return flanks;
  });
  interface BeachGate {
    start: number; inlandStart: number; endpoint: Point; beachEntrance: Point; outward: Point; score: number;
  }
  const gates = beaches.map(() => new Map<number, BeachGate[]>());
  const reach = RADIUS + GRID;
  for (let i = 0; i < count; i++) {
    if (!open[i] || clearance(pointAt(i)) > reach + 1) continue;
    const point = pointAt(i), component = components[i];
    for (let y = Math.max(0, Math.floor(point.y - reach)); y <= Math.min(height - 1, point.y + reach); y++) {
      for (let x = Math.max(0, Math.floor(point.x - reach)); x <= Math.min(width - 1, point.x + reach); x++) {
        const id = beachLabels[y * width + x];
        if (id < 0 || Math.hypot(x + 0.5 - point.x, y + 0.5 - point.y) > reach) continue;
        const boundary = { x: x + 0.5, y: y + 0.5 };
        const outward = beachRoadNormal(boundary, (px, py) => px >= 0 && py >= 0 && px < width && py < height
          && beachLabels[Math.floor(py) * width + Math.floor(px)] === id);
        if (!outward) continue;
        if ([0, 0.5, 1, 2, 3, 4].some(d =>
          !drySandAt(boundary.x + outward.x * d, boundary.y + outward.y * d))) continue;
        const alignment = ((boundary.x - point.x) * outward.x + (boundary.y - point.y) * outward.y)
          / distance(point, boundary);
        if (alignment < 0.8) continue;
        let start = -1, nearest = Infinity;
        const endpoint = { x: boundary.x - outward.x * MAIN_ROAD_WIDTH * 2,
          y: boundary.y - outward.y * MAIN_ROAD_WIDTH * 2 };
        if (clearance(endpoint) < RADIUS + 0.5) continue;
        const inland = { x: boundary.x - outward.x * MAIN_ROAD_WIDTH * 4,
          y: boundary.y - outward.y * MAIN_ROAD_WIDTH * 4 };
        const gx = Math.floor(inland.x / GRID), gy = Math.floor(inland.y / GRID);
        for (let iy = gy - 1; iy <= gy + 1; iy++) for (let ix = gx - 1; ix <= gx + 1; ix++) {
          const index = indexAt(ix, iy);
          if (index < 0 || !open[index] || components[index] !== component) continue;
          const candidate = pointAt(index), d = distance(candidate, inland);
          if (d >= nearest || !segmentClear(endpoint, candidate)) continue;
          const steps = Math.ceil(distance(candidate, boundary) * 2);
          if (Array.from({ length: steps + 1 }, (_, step) => step / steps).every(t =>
            supportedAt(candidate.x + (boundary.x - candidate.x) * t,
              candidate.y + (boundary.y - candidate.y) * t))) { start = index; nearest = d; }
        }
        if (start < 0) continue;
        const broadness = [-1, 1].reduce((sum, side) => sum + Number(
          isBeach(boundary.x + outward.x * 4 - outward.y * side * 6,
            boundary.y + outward.y * 4 + outward.x * side * 6)), 0);
        const score = distance(point, beaches[id].center) + (2 - broadness) * 24 + (1 - alignment) * 16;
        const previous = gates[id].get(component) ?? [];
        if (previous.length >= 8 && score >= previous.at(-1)!.score) continue;
        if (previous.some(gate => distance(gate.beachEntrance, boundary) < GRID && gate.score <= score)) continue;
        const mouth = createBeachRoadMouth(endpoint, pointAt(start), boundary, outward, MAIN_ROAD_WIDTH, drySandAt);
        if (!mouthFits(mouth)) continue;
        gates[id].set(component, [...previous.filter(gate => distance(gate.beachEntrance, boundary) >= GRID),
          { start: i, inlandStart: start, endpoint, beachEntrance: boundary, outward, score }]
          .sort((a, b) => a.score - b.score).slice(0, 8));
      }
    }
  }
  const finder = new EasyStar.js();
  finder.setGrid(Array.from({ length: rows }, (_, y) => Array.from(open.slice(y * cols, (y + 1) * cols))));
  finder.setAcceptableTiles([1]);
  finder.enableDiagonals();
  finder.disableCornerCutting();
  finder.enableSync();
  finder.setIterationsPerCalculation(count * 8);
  for (let i = 0; i < count; i++) {
    if (!open[i]) continue;
    const x = i % cols, y = Math.floor(i / cols), point = pointAt(i);
    finder.setAdditionalPointCost(x, y, 1 + 36 / Math.max(1, clearance(point) - RADIUS) ** 2);
    finder.setDirectionalCondition(x, y, DIRECTIONS.filter(step => {
      const next = indexAt(x + step.x, y + step.y);
      return next >= 0 && open[next] && segmentClear(point, pointAt(next));
    }).map(step => step.entry));
  }
  function simplify(raw: Point[], allowed = segmentClear): Point[] {
    if (raw.length < 2) return raw;
    let points: Point[] = [raw[0]];
    for (let i = 0; i < raw.length - 1;) {
      let next = i + 1;
      for (let j = next + 1; j < raw.length && distance(raw[i], raw[j]) <= 40; j++) {
        if (allowed(raw[i], raw[j])) next = j;
      }
      points.push(raw[next]);
      i = next;
    }
    for (let pass = 0; pass < 2; pass++) {
      const smooth: Point[] = [points[0]];
      for (let i = 1; i < points.length - 1; i++) {
        const before = points[i - 1], point = points[i], after = points[i + 1];
        smooth.push(
          { x: point.x * 0.75 + before.x * 0.25, y: point.y * 0.75 + before.y * 0.25 },
          { x: point.x * 0.75 + after.x * 0.25, y: point.y * 0.75 + after.y * 0.25 },
        );
      }
      smooth.push(points.at(-1)!);
      if (smooth.slice(1).every((point, i) => allowed(smooth[i], point))) points = smooth;
    }
    return points;
  }
  function search(start: number, end: number): Point[] | null {
    if (start === end) return [pointAt(start)];
    let path: Point[] | null | undefined;
    finder.findPath(start % cols, Math.floor(start / cols), end % cols, Math.floor(end / cols),
      result => { path = result; });
    finder.calculate();
    if (path === undefined) throw new Error('Beach-road search did not complete within its bounded grid.');
    return path === null ? null : path.map(point => pointAt(point.y * cols + point.x));
  }
  let site: { center: Point; component: number; beaches: number; upland: boolean; score: number } | undefined;
  for (let component = 0; component < groups.length; component++) {
    const targets = entrances.filter(target => components[target.end] === component);
    const arrivals = gates.flatMap(gate => {
      const entry = gate.get(component)?.[0];
      return entry ? [pointAt(entry.start)] : [];
    });
    if (!arrivals.length) continue;
    for (const index of groups[component]) {
      const center = pointAt(index);
      if (clearance(center) < COMMONS_RADIUS * 1.095 + COMMONS_FRONTAGE + RADIUS) continue;
      const approach = targets.length ? Math.min(...targets.map(target => distance(center, target.endpoint))) : 0;
      const score = arrivals.reduce((sum, arrival) => sum + distance(center, arrival), 0) / arrivals.length
        + approach * 1.5;
      const upland = targets.length > 0;
      if (!site || arrivals.length > site.beaches || arrivals.length === site.beaches
        && (upland && !site.upland || upland === site.upland && score < site.score)) {
        const radius = COMMONS_RADIUS + COMMONS_FRONTAGE + RADIUS;
        let fits = true;
        for (let y = Math.floor(center.y - radius); y <= Math.ceil(center.y + radius) && fits; y++) {
          for (let x = Math.floor(center.x - radius); x <= Math.ceil(center.x + radius); x++) {
            if (Math.hypot(x + 0.5 - center.x, y + 0.5 - center.y) > radius) continue;
            if (x < 0 || y < 0 || x >= width || y >= height || blocked[y * width + x] || landing[y * width + x]) { fits = false; break; }
          }
        }
        if (!fits) continue;
        site = { center, component, beaches: arrivals.length, upland, score };
      }
    }
  }
  const routes: IslandBeachRoad[] = [], uplandRoutes: IslandUplandRoad[] = [];
  const unconnected: { beachId: number; reason: string }[] = [];
  let commons: IslandRoadCommons | undefined;
  if (site) {
    const { center, component } = site;
    const sockets: { angle: number; entrance: Point; approach: Point; end: number }[] = [];
    const branches: RoadPath[] = [];
    const delta = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    const radial = (angle: number, radius: number): Point => ({
      x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius,
    });
    const nearestOpen = (point: Point) => {
      let best = -1, nearest = Infinity;
      const gx = Math.floor(point.x / GRID), gy = Math.floor(point.y / GRID);
      for (let y = gy - 3; y <= gy + 3; y++) for (let x = gx - 3; x <= gx + 3; x++) {
        const index = indexAt(x, y);
        if (index < 0 || !open[index] || components[index] !== component) continue;
        const lead = pointAt(index), d = distance(point, lead);
        const outward = ((lead.x - point.x) * (point.x - center.x)
          + (lead.y - point.y) * (point.y - center.y)) / (d * distance(point, center));
        if (d < GRID || outward < 0.8) continue;
        if (d < nearest && segmentClear(pointAt(index), point)) { best = index; nearest = d; }
      }
      return best;
    };
    // Keep searches and smoothing outside the commons until the designated mouth.
    const outsideCommons = (point: Point) => distance(point, center) >= COMMONS_RADIUS * 1.095 + RADIUS;
    for (let i = 0; i < count; i++) {
      if (!outsideCommons(pointAt(i))) finder.avoidAdditionalPoint(i % cols, Math.floor(i / cols));
    }
    const outsideSegment = (a: Point, b: Point) => {
      const steps = Math.max(1, Math.ceil(distance(a, b)));
      for (let i = 0; i <= steps; i++) {
        if (!outsideCommons({ x: a.x + (b.x - a.x) * i / steps, y: a.y + (b.y - a.y) * i / steps })) return false;
      }
      return true;
    };
    const approachClear = (a: Point, b: Point) => segmentClear(a, b) && outsideSegment(a, b);
    function connect(start: number, endpoint: Point, gate?: BeachGate, lead?: Point): RoadPath | undefined {
      const angle = Math.atan2(endpoint.y - center.y, endpoint.x - center.x);
      const shared = sockets.filter(socket => delta(socket.angle, angle) < 0.8);
      const candidates = shared.length ? shared : [...Array.from({ length: 16 }, (_, i) => i * Math.PI / 8)
        .sort((a, b) => delta(a, angle) - delta(b, angle))
        .filter(candidate => sockets.every(socket => delta(socket.angle, candidate) >= 0.8))
        .flatMap(candidate => {
          const approach = radial(candidate, COMMONS_RADIUS + 8);
          const entrance = radial(candidate, COMMONS_RADIUS - 1.5);
          const end = nearestOpen(approach);
          return end >= 0 && segmentClear(approach, entrance)
            ? [{ angle: candidate, entrance, approach, end }] : [];
        }), ...sockets];
      const choices: { socket: typeof sockets[number]; points: Point[]; score: number }[] = [];
      for (const socket of candidates) {
        const direct = distance(endpoint, center) <= COMMONS_RADIUS + 8
          && delta(socket.angle, angle) < 0.5 && segmentClear(endpoint, socket.entrance);
        if (lead && !direct && !approachClear(endpoint, lead)) continue;
        const path = direct ? [endpoint] : search(start, socket.end);
        if (!path) continue;
        const raw = direct ? [endpoint] : lead ? [endpoint, lead, ...path.filter(point => distance(point, lead) > 1e-7)]
          : distance(endpoint, path[0]) < 1e-7 ? path : [endpoint, ...path];
        const points = direct ? raw : (gate || lead)
          ? [raw[0], ...simplify(raw.slice(1), approachClear)] : simplify(raw, approachClear);
        if (!direct) points.push(socket.approach);
        const before = points.at(-2) ?? endpoint;
        const incoming = { x: socket.approach.x - before.x, y: socket.approach.y - before.y };
        const inward = { x: socket.entrance.x - socket.approach.x, y: socket.entrance.y - socket.approach.y };
        const magnitude = Math.hypot(incoming.x, incoming.y) * Math.hypot(inward.x, inward.y);
        const turn = !direct && magnitude ? 1 - (incoming.x * inward.x + incoming.y * inward.y) / magnitude : 0;
        if (turn >= 0.75) continue;
        points.push(socket.entrance);
        const length = roadLength(points);
        const score = length + delta(socket.angle, angle) * COMMONS_RADIUS + turn * MAIN_ROAD_WIDTH * 2;
        choices.push({ socket, points, score });
      }
      for (const choice of choices.sort((a, b) => a.score - b.score)) {
        const { socket } = choice;
        const joined = joinRoad(choice.points, socket.entrance, branches, MAIN_ROAD_WIDTH, segmentClear, clearance,
          approachClear, gate || lead ? MAIN_ROAD_WIDTH * 2 : 0);
        const shared = joined.points.findIndex(point => branches.some(branch =>
          branch.points.some(existing => distance(existing, point) < 1e-7)));
        const points = roundRoadCorners(joined.points, MAIN_ROAD_WIDTH, segmentClear,
          shared < 0 ? joined.points.length - 1 : shared + 1);
        if (crossesItself(points)) continue;
        if (points.slice(1, -1).some((b, i) => {
          const a = points[i], c = points[i + 2], length = distance(a, b) * distance(b, c);
          return length > 1e-8 && ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / length <= 0.5;
        })) continue;
        if (gate) {
          const next = points[1], length = distance(endpoint, next);
          if (!length || ((endpoint.x - next.x) * gate.outward.x
            + (endpoint.y - next.y) * gate.outward.y) / length < Math.SQRT1_2) continue;
          const mouth = createBeachRoadMouth(endpoint, next, gate.beachEntrance, gate.outward, MAIN_ROAD_WIDTH, drySandAt);
          if (!mouthFits(mouth)) continue;
        }
        if (lead) {
          const next = points[1], length = distance(endpoint, next) * distance(endpoint, lead);
          if (!length || ((next.x - endpoint.x) * (lead.x - endpoint.x)
            + (next.y - endpoint.y) * (lead.y - endpoint.y)) / length < 0.9) continue;
        }
        if (joined.commonsEntrance === socket.entrance && !sockets.includes(socket)) sockets.push(socket);
        const branch = { commonsEntrance: joined.commonsEntrance, points, length: roadLength(points) };
        branches.push(branch);
        return branch;
      }
      return undefined;
    }
    const targets = entrances.filter(target => components[target.end] === component)
      .sort((a, b) => distance(a.endpoint, center) - distance(b.endpoint, center));
    for (const target of targets) {
      const { direction } = target;
      let path: RoadPath | undefined;
      for (const length of [MAIN_ROAD_WIDTH * 2, MAIN_ROAD_WIDTH * 1.5, MAIN_ROAD_WIDTH]) {
        const lead = { x: target.endpoint.x + direction.x * length, y: target.endpoint.y + direction.y * length };
        if (!segmentClear(target.endpoint, lead)) continue;
        if (!outsideSegment(target.endpoint, lead)) {
          path = connect(target.end, target.endpoint, undefined, lead);
          if (path) break;
          continue;
        }
        const gx = Math.floor(lead.x / GRID), gy = Math.floor(lead.y / GRID);
        const starts = [];
        for (let y = gy - 1; y <= gy + 1; y++) for (let x = gx - 1; x <= gx + 1; x++) {
          const index = indexAt(x, y);
          if (index >= 0 && open[index] && components[index] === component
            && approachClear(lead, pointAt(index))) starts.push(index);
        }
        starts.sort((a, b) => distance(lead, pointAt(a)) - distance(lead, pointAt(b)));
        for (const start of starts) {
          path = connect(start, target.endpoint, undefined, lead);
          if (path) break;
        }
        if (path) break;
      }
      if (!path) continue;
      uplandRoutes.push({ ...path, ascentId: target.ascentId, slopeEntrance: target.entrance });
      break;
    }
    for (const beach of beaches) {
      let gate: BeachGate | undefined, path: RoadPath | undefined;
      for (const candidate of gates[beach.id].get(component) ?? []) {
        path = connect(candidate.inlandStart, candidate.endpoint, candidate);
        if (path) { gate = candidate; break; }
      }
      if (gate && path) routes.push({ ...path, beachId: beach.id, beachEntrance: gate.beachEntrance,
        mouth: createBeachRoadMouth(path.points[0], path.points[1], gate.beachEntrance, gate.outward,
          MAIN_ROAD_WIDTH, drySandAt) });
      else unconnected.push({ beachId: beach.id, reason: !gates[beach.id].size
        ? 'No full-width grassy exit from this beach.'
        : 'No full-width route to the village commons on connected lowland grass.' });
    }
    if (routes.length) commons = { center, radius: COMMONS_RADIUS, frontage: COMMONS_FRONTAGE,
      entrances: sockets.filter(socket => branches.some(branch => branch.commonsEntrance === socket.entrance))
        .map(socket => socket.entrance) };
    else uplandRoutes.length = 0;
  }
  if (!commons) {
    for (const beach of beaches) if (!unconnected.some(issue => issue.beachId === beach.id)) {
      unconnected.push({ beachId: beach.id, reason: !gates[beach.id].size
        ? 'No full-width grassy exit from this beach.'
        : 'No broad lowland commons with beach access could be fitted.' });
    }
  }
  const coverage = new Uint8Array(width * height);
  if (commons) {
    const { center } = commons, extent = COMMONS_RADIUS + 1;
    for (let y = Math.max(0, Math.floor(center.y - extent)); y < Math.min(height, center.y + extent); y++) {
      for (let x = Math.max(0, Math.floor(center.x - extent)); x < Math.min(width, center.x + extent); x++) {
        const dx = x + 0.5 - center.x, dy = y + 0.5 - center.y;
        if (!blocked[y * width + x] && Math.hypot(dx, dy) <= COMMONS_RADIUS) {
          coverage[y * width + x] = 255;
        }
      }
    }
  }
  for (const { points } of [...routes, ...uplandRoutes]) for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b.x - a.x, dy = b.y - a.y;
    const squared = dx * dx + dy * dy;
    const flare = i === points.length - 1 ? 1.5 : 0, extent = RADIUS + flare;
    for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - extent)); y <= Math.min(height - 1, Math.ceil(Math.max(a.y, b.y) + extent)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - extent)); x <= Math.min(width - 1, Math.ceil(Math.max(a.x, b.x) + extent)); x++) {
        const index = y * width + x;
        if (blocked[index]) continue;
        const t = squared ? Math.max(0, Math.min(1, ((x + 0.5 - a.x) * dx + (y + 0.5 - a.y) * dy) / squared)) : 0;
        const value = Math.max(0, Math.min(1, (RADIUS + flare * t - Math.hypot(x + 0.5 - a.x - dx * t, y + 0.5 - a.y - dy * t)) / 0.75));
        coverage[index] = Math.max(coverage[index], Math.round(value * 255));
      }
    }
  }
  for (const { mouth } of routes) {
    visitBeachRoadMouth(mouth, MAIN_ROAD_WIDTH, inlandAt, (x, y, value) => {
      if (x >= 0 && y >= 0 && x < width && y < height && !blocked[y * width + x]) {
        const index = y * width + x;
        coverage[index] = Math.max(coverage[index], Math.round(value * 255));
      }
      return true;
    });
  }
  roundBeachRoadJunctions(width, height, coverage, sand, (x, y) => !blocked[Math.floor(y) * width + Math.floor(x)]
    && (!commons || distance({ x, y }, commons.center) > COMMONS_RADIUS + GRID),
  routes.map(route => route.beachEntrance), MAIN_ROAD_WIDTH);
  const sandCoverage = new Uint8Array(coverage.length);
  const roadClearance = createGroundBeachClearance(width, height, Uint8Array.from(coverage, value => Number(!value)));
  for (const { mouth } of routes) {
    const extent = MAIN_ROAD_WIDTH * 6;
    for (let y = Math.max(0, Math.floor(mouth.boundary.y - extent)); y <= Math.min(height - 1, Math.ceil(mouth.boundary.y + extent)); y++) {
      for (let x = Math.max(0, Math.floor(mouth.boundary.x - extent)); x <= Math.min(width - 1, Math.ceil(mouth.boundary.x + extent)); x++) {
        const index = y * width + x;
        if (!coverage[index]) continue;
        const point = { x: x + 0.5, y: y + 0.5, z: 0 };
        const edge = Math.max(0, 1 - roadClearance(point) / RADIUS);
        const variation = Math.sin(point.x * 0.31 + world.seed) * Math.sin(point.y * 0.27 - world.seed);
        const value = beachRoadSand(beachClearance(point), edge, MAIN_ROAD_WIDTH, variation);
        sandCoverage[index] = Math.max(sandCoverage[index], Math.round(value * 255));
      }
    }
  }
  const upland = uplandRoutes[0];
  const ascent = upland && ascents.find(candidate => candidate.id === upland.ascentId);
  if (upland && !ascent) throw new Error('The shared upland approach has no supporting gully.');
  const ascentRoad = ascent ? createIslandAscentRoad(ascent, upland.points[0], width, height,
    raster, isGrass, MAIN_ROAD_WIDTH, upland.slopeEntrance) : undefined;
  const uplandIssue = commons && !upland && ascents.some(ascent => ascent.lowerLevel === 0)
    ? 'The existing gully could not be connected to the commons with full-width clearance.' : undefined;
  return {
    status: !routes.length ? 'unsupported' : unconnected.length || uplandIssue || ascentRoad && ascentRoad.status !== 'ready' ? 'partial' : 'ready',
    message: (!beaches.length ? 'No coastal sand beaches large enough for a road were found in the visible terrain.'
      : `${routes.length} of ${beaches.length} eligible beaches connected to the village commons.`
        + (commons ? ascentRoad ? ` ${ascentRoad.message}`
          : uplandIssue ? ` ${uplandIssue}` : ' A lowland settlement center joins the beach roads without a gully approach.' : ' No settlement center was placed.')
        + (unconnected.length ? ` ${unconnected.map(issue => `Beach ${issue.beachId + 1}: ${issue.reason}`).join(' ')}` : ''))
      + (skippedBeaches ? ` ${skippedBeaches} small shores left without roads.` : ''),
    routes, uplandRoutes, ascentRoad, uplandIssue, commons, beaches: beaches.length, skippedBeaches, unconnected, width: MAIN_ROAD_WIDTH,
    length: [...routes, ...uplandRoutes].reduce((sum, route) => sum + route.length, ascentRoad?.length ?? 0),
    coverage(x, y, z) {
      finite(x, y);
      if (z !== undefined && !Number.isFinite(z)) throw new RangeError('Main-road coordinates must be finite.');
      const lowland = (z === undefined || Math.abs(z) < 1e-7) && x >= 0 && y >= 0 && x < width && y < height
        ? coverage[Math.floor(y) * width + Math.floor(x)] / 255 : 0;
      return z === undefined ? lowland : Math.max(lowland, ascentRoad?.coverage(x, y, z) ?? 0);
    },
    sandCoverage(x, y) {
      finite(x, y);
      return x < 0 || y < 0 || x >= width || y >= height ? 0 : sandCoverage[Math.floor(y) * width + Math.floor(x)] / 255;
    },
  };
}
