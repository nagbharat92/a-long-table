import type { createBeachFrontage } from './coast-beaches';
import { paintedSand, shorePoint, traceShore, walkShoreChains } from './shore-contour';

export type LaunchStation = { x: number; y: number; launchX: number; launchY: number; inland: number; support: number };
export type LaunchPath = { closed: boolean; stations: LaunchStation[] };

type Point = { x: number; y: number };
type Segment = { a: Point; b: Point };
type Station = { p: Point; ray: Point; along: number; bias: number; inland: number; support: number };
type Beach = { stations: Station[]; span: number; side: number; closed: boolean; limits: number[] };
type Cell = { corners: Point[]; left: number; right: number; top: number; bottom: number };

const epsilon = 1e-7;
const spacingHorizon = 32; // Certify the whole slider range once, so a wider setting never moves blue back in.
const taper = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};
const delta = (a: Point, b: Point) => ({ x: b.x - a.x, y: b.y - a.y });
const step = (a: Point, b: Point, t: number) => ({ x: a.x + b.x * t, y: a.y + b.y * t });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const unit = (v: Point, fallback: Point) => {
  const d = Math.hypot(v.x, v.y);
  return d < epsilon ? fallback : { x: v.x / d, y: v.y / d };
};
const lines = (segments: Segment[]) => new Float32Array(segments.flatMap(({ a, b }) => [a.x, a.y, b.x, b.y]));

/** Keep the smoothed direction in the water-facing wedge of the two incident catch edges. */
function waterFacing(aim: Point, before: Point, after: Point) {
  const middle = unit(step(before, after, 1), after);
  let blend = 0;
  for (const n of [before, after]) {
    const d = dot(aim, n), m = dot(middle, n);
    const margin = Math.min(0.005, 0.25 * m);
    if (d < margin) blend = Math.max(blend, (margin - d) / (m - d));
  }
  return unit(step(aim, delta(aim, middle), blend), middle);
}

function requestedWidth({ bias }: Station, spacing: number) {
  // Fade the smoothing correction in from zero, at a rate that cannot reverse the offset.
  return spacing + bias * Math.min(1, spacing / Math.max(2, 2 * Math.abs(bias)));
}

function stripCell(a: Station, b: Station, wa: number, wb: number): Cell {
  const q = step(a.p, a.ray, wa), r = step(b.p, b.ray, wb);
  return {
    corners: [a.p, b.p, r, q],
    left: Math.min(a.p.x, b.p.x, r.x, q.x), right: Math.max(a.p.x, b.p.x, r.x, q.x),
    top: Math.min(a.p.y, b.p.y, r.y, q.y), bottom: Math.max(a.p.y, b.p.y, r.y, q.y),
  };
}

function overlap(a: Cell, b: Cell, side: number) {
  if (a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top) return false;
  // The local limits make each ruled cell convex; a separating edge rules out an overlap.
  const separates = (p: Point[], q: Point[]) => p.some((u, i) => {
    const v = delta(u, p[(i + 1) % 4]);
    return q.every(w => side * cross(v, delta(u, w)) < 0);
  });
  return !separates(a.corners, b.corners) && !separates(b.corners, a.corners);
}

function repair({ stations, span, side, closed }: Omit<Beach, 'limits'>, spacing: number) {
  const n = stations.length, count = n - Number(!closed);
  const next = (i: number) => (i + 1) % n;
  const limits = new Array<number>(n).fill(Infinity);
  const requested = stations.map(s => requestedWidth(s, spacing));
  function cap(i: number, width: number) {
    if (width >= limits[i] || width >= requested[i]) return;
    limits[i] = width;
    // Spread a self-fold correction along the shoreline instead of making a needle
    // in the blue guide at the particular pair of stations that met.
    for (let j = 0; j < n; j++) {
      let ds = Math.abs(stations[j].along - stations[i].along);
      if (closed) ds = Math.min(ds, span - ds);
      limits[j] = Math.min(limits[j], width + 0.8 * ds);
    }
  }

  for (let i = 0; i < count; i++) {
    const j = next(i), a = stations[i], b = stations[j];
    const turn = side * cross(a.ray, b.ray);
    if (turn <= 0) continue;
    // At either end of the blue chord its Jacobian depends only on the opposite ray's length.
    const tangent = delta(a.p, b.p);
    cap(i, 0.95 * side * cross(tangent, b.ray) / turn);
    cap(j, 0.95 * side * cross(tangent, a.ray) / turn);
  }

  const widthAt = (i: number) => Math.min(limits[i], requested[i]);
  const cells: { a: number; b: number; cell: Cell }[] = [];
  function cell(i: number) {
    const j = next(i), a = widthAt(i), b = widthAt(j), cached = cells[i];
    if (cached?.a === a && cached.b === b) return cached.cell;
    const value = stripCell(stations[i], stations[j], a, b);
    cells[i] = { a, b, cell: value };
    return value;
  }
  for (let i = 0; i < count; i++) for (let j = i + 2; j < count; j++) {
    if ((closed && i === 0 && j === count - 1) || !overlap(cell(i), cell(j), side)) continue;
    // Only cells of this path can affect its limits. Shrinking along fixed rays nests the
    // cells, so resolving a contact cannot introduce a new one in an already checked pair.
    const a = next(i), b = next(j);
    let low = 0, high = Math.max(widthAt(i), widthAt(a), widthAt(j), widthAt(b));
    for (let pass = 0; pass < 18 || (pass < 40 && low === 0); pass++) {
      const m = (low + high) / 2;
      const at = (k: number) => Math.min(m, widthAt(k));
      if (overlap(stripCell(stations[i], stations[a], at(i), at(a)),
                  stripCell(stations[j], stations[b], at(j), at(b)), side)) high = m;
      else low = m;
    }
    for (const k of [i, a, j, b]) cap(k, 0.98 * low);
  }
  return limits;
}

export function createShoreGuides(outline: Uint8Array, width: number, height: number, grid: number,
  frontage: ReturnType<typeof createBeachFrontage>, sandReach: number) {
  const shore = traceShore(outline, width, height, grid);
  const onSand = paintedSand(width, height, grid, frontage, sandReach);
  const catches: Segment[] = [];
  const beaches: Beach[] = [];
  walkShoreChains(shore, (chain, perimeter, loop) => {
    const area = chain.reduce((sum, { a, b }) => sum + cross(a, b), 0) / 2;
    if (!loop || Math.abs(area) < 64) return;
    const { a, b, length } = chain.reduce((longest, edge) => edge.length > longest.length ? edge : longest);
    const mid = step(a, delta(a, b), 0.5);
    const probe = Math.min(0.02, grid / 256, length / 16);
    const side = shore.onLand(mid.x - (b.y - a.y) / length * probe, mid.y + (b.x - a.x) / length * probe) ? -1 : 1;
    const normal = (u: Point) => ({ x: -side * u.y, y: side * u.x });
    const normals = chain.map(({ a, b, length }) => normal({ x: (b.x - a.x) / length, y: (b.y - a.y) / length }));
    const n = chain.length;
    const sandy = chain.map(({ a, b }, i) => {
      const p = step(a, delta(a, b), 0.5), d = normals[i];
      return a.sand && b.sand && onSand(p.x - 0.08 * grid * d.x, p.y - 0.08 * grid * d.y);
    });
    const at = (s: number) => {
      const [x, y] = shorePoint(chain, s, perimeter);
      return { x, y };
    };
    const along = (i: number) => chain[i % n].start + Math.floor(i / n) * perimeter;
    const rock = sandy.indexOf(false);
    if (rock < 0) {
      addBeach(0, n, true);
      return;
    }

    const runs: { start: number; stop: number }[] = [];
    for (let i = rock + 1; i < rock + n;) {
      const start = i;
      while (sandy[i % n]) i++;
      if (i > start) runs.push({ start, stop: i });
      i++;
    }
    if (!runs.length) return;
    const joins = runs.map((r, i) => {
      const next = runs[(i + 1) % runs.length], wrap = Number(i === runs.length - 1) * n;
      return runs.length > 1 && sameFront(r.start, r.stop, next.start + wrap, next.stop + wrap);
    });
    const cut = joins.indexOf(false);
    if (cut < 0) {
      addBeach(runs[0].start, runs[0].start + n, true);
    } else {
      const first = (cut + 1) % runs.length;
      let start = -1;
      for (let k = 0; k < runs.length; k++) {
        const order = first + k, i = order % runs.length, wrap = order >= runs.length ? n : 0;
        if (start < 0) start = runs[i].start + wrap;
        if (joins[i]) continue;
        addBeach(start, runs[i].stop + wrap, false);
        start = -1;
      }
    }

    function sameFront(left: number, from: number, to: number, right: number) {
      const a = along(from), b = along(to), gap = b - a;
      if (gap > 9) return false;
      const p = chain[from % n].a, q = chain[to % n].a;
      const chord = delta(p, q);
      if (Math.hypot(chord.x, chord.y) < 0.7 * gap) return false;
      const axis = unit(chord, { x: 0, y: 0 });
      const before = unit(delta(at(Math.max(along(left), a - 8)), p), axis);
      const after = unit(delta(q, at(Math.min(along(right), b + 8))), axis);
      if (dot(before, after) < 0.6 || Math.min(dot(axis, before), dot(axis, after)) < 0.6) return false;
      for (let i = from + 1; i < to; i++) {
        // A short chord is not enough if this gap detours out around a rocky nose.
        if (side * cross(axis, delta(p, chain[i % n].a)) > 0.8 + 0.17 * gap) return false;
      }
      return true;
    }

    function addBeach(start: number, stop: number, closed: boolean) {
      let sand = 0;
      for (let j = start; j < stop; j++) if (sandy[j % n]) sand += chain[j % n].length;
      if (sand < 8) return;
      const span = along(stop) - along(start);
      const radius = Math.min(9, span / 4);
      const strength = (0.4 + 0.6 * taper((sand - 8) / 20)) * (0.75 + 0.25 * Math.min(1, sand / span));
      const stations: Station[] = [];
      const origin = along(start);
      const point = (s: number) => at(origin + (closed ? s : Math.max(0, Math.min(span, s))));
      const first = chain[start % n].a, last = chain[(stop - 1) % n].b;
      const chord = delta(first, last), chordLength = Math.hypot(chord.x, chord.y);
      const axis = unit(chord, { x: 0, y: 0 });
      // On a broadly straight waterfront, a common heading avoids magnifying the stagger of
      // neighboring contour facets at large spacing. Keep the positional smoothing and exact pairs.
      let straight = !closed && chordLength >= 0.6 * span;
      for (let j = start + 1; straight && j < stop; j++) {
        straight = Math.abs(cross(axis, delta(first, chain[j % n].a))) <= Math.min(2.5 * grid, 0.1 * chordLength);
      }
      const common = normal(axis);
      function addStation(p: Point, s: number, before: Point, after: Point, isSand: boolean) {
        const a = point(s - radius), b = point(s + radius);
        const c = point(s - radius / 2), d = point(s + radius / 2);
        const facing = normal(unit(delta(a, b), { x: side * after.y, y: -side * after.x }));
        const smooth = !closed && (s === 0 || s === span) ? p : {
          x: (a.x + 2 * c.x + 2 * p.x + 2 * d.x + b.x) / 8,
          y: (a.y + 2 * c.y + 2 * p.y + 2 * d.y + b.y) / 8,
        };
        const ray = waterFacing(straight ? common : facing, before, after);
        const bias = dot(delta(p, smooth), ray);
        const hollow = dot(delta(p, step(a, delta(a, b), 0.5)), facing);
        const end = closed ? 1 : taper(Math.min(s, span - s) / Math.min(7, span / 3));
        const support = strength * end * (1 - 0.55 * taper(hollow / Math.max(2, radius * 0.6)));
        stations.push({ p, ray, along: s, bias, inland: isSand ? inland(p, ray) : 0, support });
      }
      for (let j = start; j < stop; j++) {
        const i = j % n, prev = (i + n - 1) % n, next = (i + 1) % n, edge = chain[i];
        if (sandy[i]) catches.push(edge);
        const count = Math.max(Math.ceil(edge.length / 1.5), sandy[i] && !sandy[prev] && !sandy[next] ? 2 : 1);
        const s = along(j) - origin;
        addStation(edge.a, s, j === start && !closed ? normals[i] : normals[prev], normals[i], sandy[i] && sandy[prev]);
        for (let k = 1; k < count; k++) {
          const t = k / count;
          addStation(step(edge.a, delta(edge.a, edge.b), t), s + t * edge.length, normals[i], normals[i], sandy[i]);
        }
      }
      if (!closed) {
        const i = (stop - 1) % n;
        addStation(chain[i].b, span, normals[i], normals[i], false);
      }
      const beach = { stations, span, side, closed };
      beaches.push({ ...beach, limits: repair(beach, spacingHorizon) });
    }
  });

  function inland(p: Point, ray: Point) {
    const cap = 8, stride = Math.min(0.25, grid / 8);
    const painted = (d: number) => {
      const { x, y } = step(p, ray, -d);
      return shore.onLand(x, y) && onSand(x, y);
    };
    if (!painted(stride / 32)) return 0;
    for (let d = stride, last = 0; ; d = Math.min(cap, d + stride)) {
      if (!painted(d)) {
        let low = last, high = d;
        for (let i = 0; i < 6; i++) {
          const m = (low + high) / 2;
          if (painted(m)) low = m; else high = m;
        }
        return low;
      }
      if (d === cap) return cap;
      last = d;
    }
  }

  return {
    catches: lines(catches),
    count: beaches.length,
    shore,
    launch(spacing: number): { lines: Float32Array; paths: LaunchPath[] } {
      const blue: number[] = [];
      const paths = beaches.map(({ closed, stations, limits }) => {
        const paired = stations.map((s, i) => {
          const q = step(s.p, s.ray, Math.min(limits[i], requestedWidth(s, spacing)));
          return { x: s.p.x, y: s.p.y, launchX: q.x, launchY: q.y, inland: s.inland, support: s.support };
        });
        for (let i = 0; i < paired.length - Number(!closed); i++) {
          const a = paired[i], b = paired[(i + 1) % paired.length];
          blue.push(a.launchX, a.launchY, b.launchX, b.launchY);
        }
        return { closed, stations: paired };
      });
      return { lines: new Float32Array(blue), paths };
    },
  };
}

export const GUIDE_VERTEX = `#version 300 es
precision highp float;
uniform vec2 minPoint, origin, center, rotation, resolution;
uniform vec3 rasterView;
uniform float waterZ, bufferScale;
uniform bool plan;
layout(location=0) in vec4 edge;
vec2 pixel(vec2 p) {
  p = center+mat2(rotation.x,rotation.y,-rotation.y,rotation.x)*(p+minPoint-center);
  vec2 screen = plan ? p : vec2(0.85*(p.x-p.y),0.425*(p.x+p.y)-waterZ);
  return ((screen+origin)*bufferScale-rasterView.xy)/rasterView.z;
}
void main() {
  vec2 a = pixel(edge.xy), b = pixel(edge.zw);
  vec2 t = normalize(b-a), n = vec2(-t.y,t.x);
  float tip = float(gl_VertexID & 1), side = float(gl_VertexID >> 1);
  vec2 p = mix(a,b,tip)+1.2*((2.0*tip-1.0)*t+(2.0*side-1.0)*n);
  gl_Position = vec4(vec2(1.0,-1.0)*(2.0*p/resolution-1.0),0.0,1.0);
}`;

export const GUIDE_FRAGMENT = `#version 300 es
precision mediump float;
uniform vec3 ink;
out vec4 color;
void main() { color = vec4(ink,1.0); }`;
