import {
  LANDFORM_FIXTURE, containsLandPoint, landHeightAt, landformTriangles,
  type LandMass, type LandPoint, type LandTriangle, type LandVertex,
} from './landform-study';
import { distanceToLandBoundary } from './landform-generation';

export interface LandConnection {
  id: string;
  level: number;
  start: LandVertex;
  end: LandVertex;
  width: number;
  length: number;
  rise: number;
  slope: number;
}

export interface ConnectedLandform {
  masses: readonly LandMass[];
  connections: readonly LandConnection[];
  triangles: readonly LandTriangle[];
  route: readonly LandVertex[];
}

const EPS = 1e-7;
const WIDTH = 12;
// 0.3 above the rabbit radius covers the flat-path sampler's 0.2-unit half-step.
const CLEARANCE = 5;
const LANDING = 6;

function local(p: LandPoint, c: LandConnection): LandPoint {
  const dx = (c.end.x - c.start.x) / c.length, dy = (c.end.y - c.start.y) / c.length;
  return { x: (p.x - c.start.x) * dx + (p.y - c.start.y) * dy,
    y: -(p.x - c.start.x) * dy + (p.y - c.start.y) * dx };
}

function world(c: LandConnection, along: number, across = 0): LandPoint {
  const dx = (c.end.x - c.start.x) / c.length, dy = (c.end.y - c.start.y) / c.length;
  return { x: c.start.x + dx * along - dy * across, y: c.start.y + dy * along + dx * across };
}

export function connectionHeightAt(point: LandPoint, connection: LandConnection): number | undefined {
  const p = local(point, connection);
  if (p.x < -EPS || p.x > connection.length + EPS || Math.abs(p.y) > connection.width / 2 + EPS) return undefined;
  return connection.start.z + Math.max(0, Math.min(connection.length, p.x)) * connection.slope;
}

export function connectedHeightAt(point: LandPoint, terrain: ConnectedLandform): number | undefined {
  for (const c of terrain.connections) {
    const height = connectionHeightAt(point, c);
    if (height !== undefined) return height;
  }
  return landHeightAt(point, terrain.masses);
}

function cross(a: LandPoint, b: LandPoint, c: LandPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function touches(a: LandPoint, b: LandPoint, c: LandPoint, d: LandPoint): boolean {
  return Math.max(a.x, b.x) + EPS >= Math.min(c.x, d.x)
    && Math.max(c.x, d.x) + EPS >= Math.min(a.x, b.x)
    && Math.max(a.y, b.y) + EPS >= Math.min(c.y, d.y)
    && Math.max(c.y, d.y) + EPS >= Math.min(a.y, b.y)
    && cross(a, b, c) * cross(a, b, d) <= EPS
    && cross(c, d, a) * cross(c, d, b) <= EPS;
}

function edgesIntersect(a: readonly LandPoint[], b: readonly LandPoint[]): boolean {
  return a.some((p, i) => b.some((q, j) => touches(p, a[(i + 1) % a.length], q, b[(j + 1) % b.length])));
}

function rectangle(c: LandConnection, from: number, to: number, half = c.width / 2): LandPoint[] {
  return [world(c, from, -half), world(c, to, -half), world(c, to, half), world(c, from, half)];
}

function inside(rect: readonly LandPoint[], polygon: readonly LandPoint[]): boolean {
  return rect.every(p => containsLandPoint(polygon, p)) && !edgesIntersect(rect, polygon);
}

function overlaps(a: readonly LandPoint[], b: readonly LandPoint[]): boolean {
  return edgesIntersect(a, b) || containsLandPoint(a, b[0]) || containsLandPoint(b, a[0]);
}

function validMass(m: LandMass): boolean {
  const points = m.boundary;
  if (!Number.isFinite(m.floor) || !Number.isFinite(m.height) || m.floor > m.height || points.length < 3
    || points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return false;
  const area = points.reduce((sum, a, i) => {
    const b = points[(i + 1) % points.length];
    return sum + a.x * b.y - a.y * b.x;
  }, 0);
  if (area <= EPS) return false;
  return points.every((a, i) => {
    const b = points[(i + 1) % points.length];
    return Math.hypot(b.x - a.x, b.y - a.y) > EPS && points.every((c, j) =>
      j === i || j === (i + 1) % points.length || i === (j + 1) % points.length
      || !touches(a, b, c, points[(j + 1) % points.length]));
  });
}

function nested(upper: readonly LandPoint[], lower: readonly LandPoint[]): boolean {
  return upper.every((a, i) => {
    if (!containsLandPoint(lower, a)) return false;
    const b = upper[(i + 1) % upper.length], dx = b.x - a.x, dy = b.y - a.y;
    const splits = [0, 1];
    for (let j = 0; j < lower.length; j++) {
      const c = lower[j], d = lower[(j + 1) % lower.length];
      if (cross(a, b, c) * cross(a, b, d) < -1e-8
        && cross(c, d, a) * cross(c, d, b) < -1e-8) return false;
      if (Math.abs(cross(a, b, c)) < EPS) {
        const t = ((c.x - a.x) * dx + (c.y - a.y) * dy) / (dx * dx + dy * dy);
        if (t > 0 && t < 1) splits.push(t);
      }
    }
    splits.sort((x, y) => x - y);
    return splits.slice(1).every((end, j) => {
      const t = (splits[j] + end) / 2;
      return containsLandPoint(lower, { x: a.x + dx * t, y: a.y + dy * t });
    });
  });
}

function candidates(masses: readonly LandMass[], level: number): LandConnection[] {
  const upper = masses[level], lower = masses[level - 1], result: LandConnection[] = [];
  const rise = upper.height - lower.height;
  for (let edge = 0; edge < upper.boundary.length; edge++) {
    const a = upper.boundary[edge], b = upper.boundary[(edge + 1) % upper.boundary.length];
    const angle = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
    for (const fraction of [0.5, 0.25, 0.75]) {
      for (const turn of [0, -0.3, 0.3, -0.6, 0.6]) {
        const dx = Math.cos(angle + turn), dy = Math.sin(angle + turn);
        for (const slope of [0.8, 0.65, 0.5]) {
          const length = rise / slope;
          for (const outset of [7, 11, 16, 22]) {
            const start = { x: a.x + (b.x - a.x) * fraction - dx * outset,
              y: a.y + (b.y - a.y) * fraction - dy * outset, z: lower.height };
            const c: LandConnection = { id: `ascent-${level}`, level, start,
              end: { x: start.x + dx * length, y: start.y + dy * length, z: upper.height },
              width: WIDTH, length, rise, slope };
            const corridor = rectangle(c, -LANDING, length + LANDING);
            if (!inside(corridor, lower.boundary)) continue;
            if (overlaps(rectangle(c, -LANDING, 0), upper.boundary)) continue;
            if (!inside(rectangle(c, length, length + LANDING), upper.boundary)) continue;
            if (masses.slice(level + 1).some(m => overlaps(corridor, m.boundary))) continue;
            if (!clearOnLevel(world(c, -LANDING), level - 1, masses)
              || !clearOnLevel(world(c, length + LANDING), level, masses)) continue;
            result.push(c);
          }
        }
      }
    }
  }
  // Front-facing cuts read as paths in both the current and oblique study cameras.
  // Visibility only orders already-valid corridors; it never relaxes support checks.
  const visibility = (c: LandConnection): number =>
    40 * ((c.start.x - c.end.x) + 1.4 * (c.start.y - c.end.y)) / c.length
    + 0.1 * c.start.x + 0.2 * c.start.y;
  return result.sort((a, b) => visibility(b) - visibility(a));
}

// Clip in 3D: the same half-spaces carve both horizontal tops and vertical cliffs.
function clip(vertices: readonly LandVertex[], value: (p: LandVertex) => number): LandVertex[] {
  const out: LandVertex[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i], b = vertices[(i + 1) % vertices.length];
    const va = value(a), vb = value(b);
    if (va >= -EPS) out.push(a);
    if ((va > EPS && vb < -EPS) || (va < -EPS && vb > EPS)) {
      const t = va / (va - vb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  return out;
}

function emit(out: LandTriangle[], polygon: readonly LandVertex[], template: Pick<LandTriangle, 'level' | 'plane'>): void {
  for (let i = 1; i + 1 < polygon.length; i++) {
    const a = polygon[0], b = polygon[i], c = polygon[i + 1];
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > EPS) {
      out.push({ ...template, vertices: [a, b, c] });
    }
  }
}

function carve(triangle: LandTriangle, c: LandConnection): LandTriangle[] {
  if (triangle.level !== c.level) return [triangle];
  const out: LandTriangle[] = [];
  let remainder: LandVertex[] = [...triangle.vertices];
  const planes = [
    (p: LandVertex) => local(p, c).x,
    (p: LandVertex) => c.length - local(p, c).x,
    (p: LandVertex) => c.width / 2 + local(p, c).y,
    (p: LandVertex) => c.width / 2 - local(p, c).y,
  ];
  for (const plane of planes) {
    emit(out, clip(remainder, p => -plane(p)), triangle);
    remainder = clip(remainder, plane);
    if (!remainder.length) break;
  }
  emit(out, clip(remainder, p => c.start.z + local(p, c).x * c.slope - p.z), triangle);
  return out;
}

function rampMesh(c: LandConnection, upper: LandMass): LandTriangle[] {
  const out: LandTriangle[] = [];
  const vertex = (along: number, across: number): LandVertex => ({
    ...world(c, along, across), z: c.start.z + along * c.slope,
  });
  emit(out, [vertex(0, -c.width / 2), vertex(c.length, -c.width / 2),
    vertex(c.length, c.width / 2), vertex(0, c.width / 2)], { level: c.level, plane: 'top' });
  for (const side of [-1, 1]) {
    const across = side * c.width / 2;
    const splits = [0, c.length];
    for (let i = 0; i < upper.boundary.length; i++) {
      const a = local(upper.boundary[i], c), b = local(upper.boundary[(i + 1) % upper.boundary.length], c);
      if ((a.y > across) !== (b.y > across)) {
        const x = a.x + (b.x - a.x) * (across - a.y) / (b.y - a.y);
        if (x > EPS && x < c.length - EPS) splits.push(x);
      }
    }
    splits.sort((a, b) => a - b);
    for (let i = 0; i + 1 < splits.length; i++) {
      const a = vertex(splits[i], across), b = vertex(splits[i + 1], across);
      const cut = containsLandPoint(upper.boundary, world(c, (splits[i] + splits[i + 1]) / 2, across));
      const z = cut ? c.end.z : c.start.z;
      const polygon = [a, { ...a, z }, { ...b, z }, b];
      // Fill faces point out of the corridor; cut faces point into the trench.
      if (side === 1) polygon.reverse();
      emit(out, polygon, { level: c.level, plane: side === -1 ? 'light' : 'dark' });
    }
  }
  return out;
}

function clearOnLevel(p: LandPoint, level: number, masses: readonly LandMass[]): boolean {
  const mass = masses[level];
  return containsLandPoint(mass.boundary, p) && distanceToLandBoundary(p, mass.boundary) >= CLEARANCE
    && masses.slice(level + 1).every(m => !containsLandPoint(m.boundary, p)
      && distanceToLandBoundary(p, m.boundary) >= CLEARANCE);
}

function flatPath(from: LandPoint, to: LandPoint, level: number, masses: readonly LandMass[],
  connections: readonly LandConnection[]): LandPoint[] | undefined {
  const mass = masses[level];
  const safe = (p: LandPoint): boolean => clearOnLevel(p, level, masses)
    && connections.every(c => {
      const q = local(p, c);
      return q.x <= -CLEARANCE || q.x >= c.length + CLEARANCE || Math.abs(q.y) >= c.width / 2 + CLEARANCE;
    });
  const segmentSafe = (a: LandPoint, b: LandPoint): boolean => {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.4);
    for (let i = 0; i <= steps; i++) {
      const t = steps ? i / steps : 0;
      if (!safe({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })) return false;
    }
    return true;
  };
  if (segmentSafe(from, to)) return [from, to];
  const step = 2, minX = Math.floor(Math.min(...mass.boundary.map(p => p.x))) - 1;
  const minY = Math.floor(Math.min(...mass.boundary.map(p => p.y))) - 1;
  const columns = Math.ceil((Math.max(...mass.boundary.map(p => p.x)) - minX) / step) + 1;
  const rows = Math.ceil((Math.max(...mass.boundary.map(p => p.y)) - minY) / step) + 1;
  if (columns * rows > 20_000) return undefined;
  const point = (index: number): LandPoint => ({ x: minX + index % columns * step, y: minY + Math.floor(index / columns) * step });
  const nearest = (p: LandPoint): number => {
    let best = -1, distance = Infinity;
    for (let i = 0; i < columns * rows; i++) {
      const q = point(i), d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < distance && d <= 4 && segmentSafe(p, q)) { best = i; distance = d; }
    }
    return best;
  };
  const start = nearest(from), goal = nearest(to);
  if (start < 0 || goal < 0) return undefined;
  const previous = new Map<number, number>([[start, -1]]), queue = [start];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const index = queue[cursor];
    if (index === goal) {
      const path: LandPoint[] = [to];
      for (let at = goal; at !== -1; at = previous.get(at)!) path.push(point(at));
      path.push(from);
      return path.reverse();
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = index % columns + dx, y = Math.floor(index / columns) + dy, next = y * columns + x;
      if (x < 0 || y < 0 || x >= columns || y >= rows || previous.has(next)) continue;
      if (!segmentSafe(point(index), point(next))) continue;
      previous.set(next, index); queue.push(next);
    }
  }
  return undefined;
}

/**
 * World units match the source contours. Route vertices are at most one plan-space
 * unit apart; interpolate xyz linearly and use segment arclength for constant speed.
 * Unsupported inputs fail explicitly rather than returning disconnected decorative ramps.
 */
export function connectLandform(masses: readonly LandMass[] = LANDFORM_FIXTURE): ConnectedLandform {
  if (masses.length < 2) throw new Error('Connected landform requires at least two ascending elevation masses.');
  for (const [i, m] of masses.entries()) {
    if (!validMass(m)) throw new Error(`${m.id}: connected landform requires finite elevations and simple CCW boundaries.`);
    if (i > 0 && (m.height <= masses[i - 1].height || m.floor !== masses[i - 1].height)) {
      throw new Error(`${m.id}: connected landform requires ascending adjacent elevation masses.`);
    }
    if (i > 0 && !nested(m.boundary, masses[i - 1].boundary)) {
      throw new Error(`${m.id}: connected landform requires fully supported boundaries.`);
    }
  }
  const choices = masses.slice(1).map((_, i) => candidates(masses, i + 1));
  const missing = choices.findIndex(list => !list.length);
  if (missing !== -1) throw new Error(`No supported 12-unit ramp and 6-unit landings for level ${missing + 1} (${masses[missing + 1].id}).`);
  let selected: LandConnection[] | undefined, waypoints: LandPoint[] = [];
  let attempts = 0;
  const search = (connections: LandConnection[]): boolean => {
    if (++attempts > 2500) return false;
    if (connections.length < choices.length) {
      for (const c of choices[connections.length]) {
        if (attempts >= 2500) return false;
        if (connections.some(other => overlaps(rectangle(c, -LANDING, c.length + LANDING, c.width / 2 + CLEARANCE),
          rectangle(other, -LANDING, other.length + LANDING, other.width / 2 + CLEARANCE)))) continue;
        if (search([...connections, c])) return true;
      }
      return false;
    }
    const path: LandPoint[] = [];
    for (let i = 0; i < connections.length; i++) {
      const c = connections[i];
      const before = world(c, -LANDING), after = world(c, c.length + LANDING);
      if (i) {
        const connector = flatPath(path[path.length - 1], before, i, masses, connections);
        if (!connector) return false;
        path.push(...connector.slice(1));
      } else path.push(before);
      path.push(c.start, c.end, after);
    }
    selected = connections; waypoints = path;
    return true;
  };
  if (!search([]) || !selected) throw new Error(`No nonintersecting, rabbit-clear connected route (${attempts} bounded corridor combinations).`);
  let triangles = landformTriangles(masses);
  for (const c of selected) triangles = triangles.flatMap(t => carve(t, c));
  for (const c of selected) triangles.push(...rampMesh(c, masses[c.level]));
  const terrain: ConnectedLandform = { masses, connections: selected, triangles, route: [] };
  const route: LandVertex[] = [];
  for (let i = 0; i + 1 < waypoints.length; i++) {
    const a = waypoints[i], b = waypoints[i + 1], steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let j = i ? 1 : 0; j <= steps; j++) {
      const t = j / steps, p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const z = connectedHeightAt(p, terrain);
      if (z === undefined) throw new Error('Connected route unexpectedly left supported terrain.');
      route.push({ ...p, z });
    }
  }
  return { ...terrain, route };
}
