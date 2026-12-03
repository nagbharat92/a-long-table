import { fitToeFloor } from './toe-floor.js';

const key = p => p.join(':');
const edgeKey = (a, b) => [key(a), key(b)].sort().join('/');
const area = (a, b, c) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
const toward = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export const maxBevel = 0.5;
export const maxBevelSegments = 3;

export function rimProfile(flat, wall, segments, amount = true) {
  const points = [flat];
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    const p = amount ? toward(flat, wall, t) : flat;
    // Keep the plan footprint fixed but ease the height out of the flat surface.
    if (amount) p[1] = flat[1] + (wall[1] - flat[1]) * t * t;
    points.push(p);
  }
  return [...points, wall];
}

function rimStations(surface, blocked, side, amount) {
  const stations = new Map();
  if (!amount) return stations;
  const count = new Map();
  for (const loop of surface.strips) for (const pair of loop) {
    const id = key(pair[side]);
    count.set(id, (count.get(id) ?? 0) + 1);
  }
  for (const loop of surface.strips) {
    if (loop.some(pair => blocked.has(key(pair[side])) || count.get(key(pair[side])) !== 1)) continue;
    loop.forEach((pair, i) => {
      const rim = pair[side], opposite = pair[1 - side];
      const prev = loop[(i + loop.length - 1) % loop.length][side];
      const next = loop[(i + 1) % loop.length][side];
      const normal = (a, b) => {
        const x = b[0] - a[0], z = b[2] - a[2], len = Math.hypot(x, z);
        return len ? [z / len, -x / len] : [0, 0];
      };
      const [ax, az] = normal(prev, rim), [bx, bz] = normal(rim, next);
      const miter = Math.max(0.7, 1 + ax * bx + az * bz);
      const direction = side ? -1 : 1;
      stations.set(key(rim), { rim, opposite, dx: direction * (ax + bx) / miter,
        dz: direction * (az + bz) / miter });
    });
  }
  return stations;
}

export function bevelRims(surface, crestAmount, footAmount, crestSegments, footSegments) {
  const blocked = new Set(surface.faces
    .filter(face => face.bank && (face.perimeter || face.points.length !== 4))
    .flatMap(face => face.points.map(key)));
  const crest = rimStations(surface, blocked, 0, crestAmount);
  const foot = rimStations(surface, blocked, 1, footAmount);
  if (!crest.size && !foot.size) return surface;

  function set(station, width) {
    const { rim, opposite, dx, dz } = station;
    station.amount = width;
    station.flat = width ? [rim[0] + dx * width, rim[1], rim[2] + dz * width] : rim;
    station.wall = width ? toward(rim, opposite, width) : rim;
  }

  const floor = foot.size ? fitToeFloor(surface, foot, footAmount) : null;
  const adjust = (p, side) => (p[1] ? crest : foot).get(key(p))?.[side] ??
    (side === 'flat' && !p[1] ? floor?.adjust(p) ?? p : p);
  function solve(stations, amount, bottom) {
    const constraints = [], spans = new Map();
    for (const s of stations.values()) {
      set(s, bottom ? 0 : amount);
    }
    for (const face of surface.faces) {
      const ring = face.points;
      const members = ring.map(p => stations.get(key(p))).filter(Boolean);
      if (!members.length) continue;
      if (bottom && !face.bank) continue;
      const side = face.bank ? 'wall' : 'flat';
      const minimum = ring.slice(1, -1).map((b, i) => Math.max(0, area(ring[0], b, ring[i + 2]) * 0.12));
      constraints.push({ members, valid: () => minimum.every((min, i) =>
        area(adjust(ring[0], side), adjust(ring[i + 1], side), adjust(ring[i + 2], side)) >= min - 1e-10) });
      if (!face.bank) continue;
      const [a, b, c, d] = ring;
      const [p, q, r, s] = bottom ? [d, c, b, a] : [a, b, c, d];
      const first = stations.get(key(p)), second = stations.get(key(q));
      if (!first || !second || key(first.opposite) !== key(s) || key(second.opposite) !== key(r)) continue;
      const band = () => bottom
        ? [first.wall, second.wall, second.flat, first.flat]
        : [first.flat, second.flat, second.wall, first.wall];
      spans.set(face, { first, second, band });
      constraints.push({ members, valid: () => {
        const [p, q, r, s] = band();
        return area(p, q, r) >= -1e-10 && area(p, r, s) >= -1e-10;
      } });
    }

    if (bottom) {
      for (const scale of [1, 0.8, 0.6, 0.45, 0.3, 0.2, 0.1, 0.05, 0]) {
        for (const s of stations.values()) set(s, Math.min(s.limit * scale,
          0.9 - (crest.get(key(s.opposite))?.amount ?? 0)));
        floor?.setScale(scale);
        if ((!floor || floor.valid()) && constraints.every(c => c.valid())) break;
      }
      return spans;
    }

    // Clamp the rim instead of folding or relaxing the neighboring faces.
    for (let pass = 0; ; pass++) {
      const tight = new Set(constraints.filter(c => !c.valid()).flatMap(c => c.members));
      if (!tight.size) break;
      if (pass === 16) {
        for (const station of stations.values()) set(station, 0);
        break;
      }
      for (const station of tight) set(station, station.amount > 0.002 ? station.amount * 0.72 : 0);
    }
    return spans;
  }

  const crestSpans = solve(crest, crestAmount, false);
  const footSpans = solve(foot, footAmount, true);
  const profiles = new Map();
  function profile(station, segments) {
    if (!profiles.has(station)) {
      const { flat, wall, amount } = station;
      profiles.set(station, rimProfile(flat, wall, segments, amount));
    }
    return profiles.get(station);
  }

  const rimEdges = new Map(), guides = [], shoulders = [], toes = [];
  const crossGuides = new Map();
  const faces = surface.faces.flatMap(face => {
    const side = face.bank ? 'wall' : 'flat';
    const panels = [{ ...face, points: face.points.map(p => adjust(p, side)) }];
    for (const [span, output, segments, bottom] of [
      [crestSpans.get(face), shoulders, crestSegments, false],
      [footSpans.get(face), toes, footSegments, true],
    ]) {
      if (!span) continue;
      const { first, second, band } = span;
      if (!first.amount && !second.amount) continue;
      const a = profile(first, segments), b = profile(second, segments);
      const compact = ring => ring.filter((p, i) => p !== ring[(i + 1) % ring.length]);
      output.push(compact(band()));
      rimEdges.set(edgeKey(first.rim, second.rim), { a, b, owner: face.owner });
      for (const path of [a, b]) crossGuides.set(path, face.owner);
      for (let i = 1; i <= segments; i++) {
        const ring = bottom ? [a[i], b[i], b[i - 1], a[i - 1]] : [a[i - 1], b[i - 1], b[i], a[i]];
        const points = compact(ring);
        if (points.length < 3) continue;
        // Use the other diagonal if a narrow bend leaves a concave projected quad.
        if (points.length === 4 && (area(points[0], points[1], points[2]) < -1e-10 ||
          area(points[0], points[2], points[3]) < -1e-10)) points.push(points.shift());
        panels.push({ ...face, points });
      }
    }
    return panels;
  });
  for (const guide of surface.guides) {
    const rim = rimEdges.get(edgeKey(guide.p, guide.q));
    if (rim) {
      guides.push({ ...guide, p: rim.a[0], q: rim.b[0] });
      for (let i = 1; i < rim.a.length; i++) {
        if (rim.a[i] !== rim.a[i - 1] || rim.b[i] !== rim.b[i - 1]) {
          guides.push({ p: rim.a[i], q: rim.b[i], left: rim.owner, right: -1 });
        }
      }
    } else {
      const side = guide.p[1] === guide.q[1] ? 'flat' : 'wall';
      guides.push({ ...guide, p: adjust(guide.p, side), q: adjust(guide.q, side) });
    }
  }
  for (const [path, owner] of crossGuides) {
    for (let i = 1; i < path.length; i++) {
      if (path[i - 1] !== path[i]) guides.push({ p: path[i - 1], q: path[i], left: owner, right: -1 });
    }
  }
  return { ...surface, faces, guides, shoulders, toes };
}
