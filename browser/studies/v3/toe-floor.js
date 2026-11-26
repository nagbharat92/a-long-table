const key = p => p.join(':');
const cross = (a, b, c) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
const reach = 1.65;

export function fitToeFloor(surface, stations, amount) {
  const loops = surface.strips.map(loop => loop.map(([, foot]) => stations.get(key(foot))))
    .filter(loop => loop.every(Boolean));
  const bins = new Map(), fixed = new Set(), floor = new Map();
  const binKey = (x, z) => `${x}:${z}`;
  for (const face of surface.faces) {
    if (face.perimeter || face.bank) {
      for (const p of face.points) if (!p[1] && !stations.has(key(p))) fixed.add(key(p));
    } else {
      for (const p of face.points) if (!p[1]) floor.set(key(p), p);
    }
  }
  for (const loop of surface.strips) for (let i = 0; i < loop.length; i++) {
    const [, a] = loop[i], [, b] = loop[(i + 1) % loop.length];
    const x = b[0] - a[0], z = b[2] - a[2], len = Math.hypot(x, z);
    if (len < 1e-8) continue;
    const edge = { a, b, x, z, len, nx: -z / len, nz: x / len };
    for (let u = Math.floor(Math.min(a[0], b[0])); u <= Math.floor(Math.max(a[0], b[0])); u++) {
      for (let v = Math.floor(Math.min(a[2], b[2])); v <= Math.floor(Math.max(a[2], b[2])); v++) {
        const id = binKey(u, v);
        if (!bins.has(id)) bins.set(id, []);
        bins.get(id).push(edge);
      }
    }
  }
  function nearby([x, , z], radius) {
    const found = new Set();
    for (let i = Math.floor(x - radius); i <= Math.floor(x + radius); i++) {
      for (let j = Math.floor(z - radius); j <= Math.floor(z + radius); j++) {
        for (const e of bins.get(binKey(i, j)) ?? []) found.add(e);
      }
    }
    return found;
  }
  function nearest(p, edge) {
    const { a, x, z, len } = edge;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[2] - a[2]) * z) / (len * len)));
    return { t, dx: a[0] + x * t - p[0], dz: a[2] + z * t - p[2] };
  }
  for (const s of stations.values()) {
    s.limit = amount;
    const magnitude = Math.hypot(s.dx, s.dz);
    if (!magnitude) continue;
    // Reserve a flat lane by sharing the available width with the facing bank.
    for (const e of nearby(s.rim, 2)) {
      if (s.dx * e.nx + s.dz * e.nz > -0.5 * magnitude) continue;
      const { dx, dz } = nearest(s.rim, e);
      const d = Math.hypot(dx, dz);
      if (d < 1e-8 || s.dx * dx + s.dz * dz < d * magnitude * 0.6) continue;
      s.limit = Math.min(s.limit, 0.32 * d / magnitude);
    }
  }
  for (const loop of loops) {
    // Carry a narrow width into the bend instead of abruptly pinching one station.
    for (let pass = 0; pass < 2; pass++) for (const order of [loop, [...loop].reverse()]) {
      for (let i = 0; i < order.length; i++) {
        const a = order[i], b = order[(i + 1) % order.length];
        b.limit = Math.min(b.limit, a.limit + 0.28 *
          Math.hypot(a.rim[0] - b.rim[0], a.rim[2] - b.rim[2]));
      }
    }
  }
  const offsets = new Map();
  for (const [id, p] of floor) {
    if (fixed.has(id) || stations.has(id)) continue;
    let best = reach, offset;
    for (const e of nearby(p, reach)) {
      const { t, dx, dz } = nearest(p, e);
      const distance = Math.hypot(dx, dz);
      if (distance >= best) continue;
      const a = stations.get(key(e.a)), b = stations.get(key(e.b));
      const fade = (1 - distance / reach) ** 2;
      offset = [
        ((a?.dx ?? 0) * (a?.limit ?? 0) * (1 - t) + (b?.dx ?? 0) * (b?.limit ?? 0) * t) * fade,
        ((a?.dz ?? 0) * (a?.limit ?? 0) * (1 - t) + (b?.dz ?? 0) * (b?.limit ?? 0) * t) * fade,
      ];
      best = distance;
    }
    if (offset?.some(Boolean)) offsets.set(id, { p, offset, at: p });
  }

  const adjust = p => offsets.get(key(p))?.at ?? p;
  const triangles = surface.faces.filter(f => !f.bank && f.points[0][1] === 0)
    .flatMap(({ points }) => points.slice(1, -1).map((b, i) => [points[0], b, points[i + 2]]))
    .filter(tri => tri.some(p => offsets.has(key(p)) || stations.has(key(p))))
    .map(tri => ({ tri, min: Math.max(0, cross(...tri) * 0.14) }));
  return {
    adjust,
    setScale(scale) {
      for (const point of offsets.values()) {
        const { p, offset } = point;
        point.at = scale ? [p[0] + offset[0] * scale, 0, p[2] + offset[1] * scale] : p;
      }
    },
    valid() {
      return triangles.every(({ tri, min }) => cross(...tri.map(p =>
        stations.get(key(p))?.flat ?? adjust(p))) >= min - 1e-10);
    },
  };
}
