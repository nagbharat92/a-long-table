import { bankSteps, floorPoint, splitBankTriangle, surfaceEdge, wrappingBanks } from './wrapping-banks.js';

const directions = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
const edgeKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
const ringEdges = ring => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);
const average = points => points.reduce(([x, z], [a, b]) =>
  [x + a / points.length, z + b / points.length], [0, 0]);

export function makeGrid(rings = 2, resolution = 4) {
  const vertices = [], cells = [], lookup = new Map(), midpoints = new Map();
  const scale = 10 / resolution;
  const vertex = (u, v) => {
    const key = `${u}:${v}`;
    if (!lookup.has(key)) {
      lookup.set(key, vertices.length);
      vertices.push([scale * Math.sqrt(3) / 2 * u, scale * (v + u / 2)]);
    }
    return lookup.get(key);
  };
  const insert = point => (vertices.push(point), vertices.length - 1);
  const midpoint = (a, b) => {
    const key = edgeKey(a, b);
    if (!midpoints.has(key)) midpoints.set(key, insert(average([vertices[a], vertices[b]])));
    return midpoints.get(key);
  };
  for (let q = -rings; q <= rings; q++) for (let r = -rings; r <= rings; r++) {
    if (Math.abs(q + r) > rings) continue;
    const patch = `${q}:${r}`;
    let seed = (((q + 31) * 73856093) ^ ((r + 37) * 19349663)) >>> 0;
    const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
    const triangles = [];
    for (let s = 0; s < 6; s++) {
      const [[a, b], [c, d]] = [directions[s], directions[(s + 1) % 6]];
      const point = (i, j) => vertex(resolution * (q * 2 + r) + a * i + c * j,
        resolution * (-q + r) + b * i + d * j);
      for (let i = 0; i < resolution; i++) for (let j = 0; j < resolution - i; j++) {
        triangles.push([point(i, j), point(i + 1, j), point(i, j + 1)]);
        if (i + j < resolution - 1) triangles.push([point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)]);
      }
    }
    const shared = new Map();
    triangles.forEach((tri, i) => {
      for (const [a, b] of ringEdges(tri)) {
        const key = edgeKey(a, b);
        const pair = shared.get(key) ?? [];
        pair.push(i);
        shared.set(key, pair);
      }
    });
    const candidates = [...shared.values()].filter(pair => pair.length === 2);
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = next() % (i + 1);
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const used = new Set(), faces = [];
    for (const [a, b] of candidates) {
      if (used.has(a) || used.has(b)) continue;
      const corners = [...new Set([...triangles[a], ...triangles[b]])];
      const [x, z] = average(corners.map(i => vertices[i]));
      const angle = i => Math.atan2(vertices[i][1] - z, vertices[i][0] - x);
      corners.sort((a, b) => angle(a) - angle(b));
      faces.push(corners);
      used.add(a);
      used.add(b);
    }
    triangles.forEach((tri, i) => { if (!used.has(i)) faces.push(tri); });
    for (const face of faces) {
      const center = insert(average(face.map(i => vertices[i])));
      face.forEach((id, i) => {
        const prev = face[(i + face.length - 1) % face.length];
        const next = face[(i + 1) % face.length];
        cells.push({ patch, corners: [id, midpoint(id, next), center, midpoint(id, prev)] });
      });
    }
  }
  const edgeIndex = new Map();
  const neighbors = Array.from(vertices, () => new Set());
  const incident = Array.from(vertices, () => new Set());
  cells.forEach(({ corners }, id) => {
    for (const [a, b] of ringEdges(corners)) {
      const key = edgeKey(a, b);
      const edge = edgeIndex.get(key) ?? { a, b, left: id, right: -1 };
      if (edgeIndex.has(key)) edge.right = id;
      else edgeIndex.set(key, edge);
      neighbors[a].add(b);
      neighbors[b].add(a);
      incident[a].add(id);
    }
  });
  const edges = [...edgeIndex.values()];
  const pinned = new Set();
  for (const edge of edges) {
    edge.border = edge.right === -1 || cells[edge.left].patch !== cells[edge.right].patch;
    if (edge.border) { pinned.add(edge.a); pinned.add(edge.b); }
  }
  // Relax interior vertices without moving the shared hex seams.
  for (let i = 0; i < 2; i++) {
    const smoothed = vertices.map((p, id) => {
      if (pinned.has(id)) return p;
      const next = average([...neighbors[id]].map(n => vertices[n]));
      return p.map((c, axis) => c * 0.8 + next[axis] * 0.2);
    });
    vertices.splice(0, vertices.length, ...smoothed);
  }
  return { vertices, cells, edges, incident };
}

export const brushRadii = [1, 2, 4, 8];

export function makeBrush(grid) {
  const centers = grid.cells.map(({ corners }) => average(corners.map(id => grid.vertices[id])));
  const footprints = new Map(brushRadii.map(radius => [radius, new Map()]));
  return (id, radius, single = false) => {
    if (id < 0) return [];
    if (single) return [id];
    const cache = footprints.get(radius);
    if (!cache.has(id)) {
      const [x, z] = centers[id];
      cache.set(id, centers.flatMap(([a, b], index) =>
        (a - x) ** 2 + (b - z) ** 2 <= radius ** 2 ? [index] : []));
    }
    return cache.get(id);
  };
}

export function canSculpt(heights, id, height) {
  return (height === 0 || height === 1) && heights[id] === 1 - height;
}

export function sculpt(heights, selected, height) {
  for (const id of selected) if (canSculpt(heights, id, height)) heights[id] = height;
}

export function terrainSurface(grid, heights) {
  const positions = [], owners = [], slopes = [], lines = [], lineOwners = [], borders = [], shade = [], banks = [];
  const at = (id, y) => [grid.vertices[id][0], y, grid.vertices[id][1]];
  const tri = (a, b, c, owner, bank = false) => {
    positions.push(...a, ...b, ...c);
    owners.push(owner);
    banks.push(bank);
    if (!bank) { shade.push(1); return; }
    const [ux, uy, uz] = b.map((value, i) => value - a[i]);
    const [vx, vy, vz] = c.map((value, i) => value - a[i]);
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    shade.push(0.73 + 0.16 * (nx + ny + nz) / Math.hypot(nx, ny, nz) / Math.sqrt(3));
  };
  for (const { a, b, left, right } of grid.edges) {
    if (right < 0 || heights[left] === heights[right]) continue;
    slopes.push({ a, b, high: heights[left] ? left : right, low: heights[left] ? right : left });
  }
  const { active, sample } = wrappingBanks(grid, heights, slopes);
  const edgeSamples = new Map();
  const crestPoint = grid.incident.map(ids => [...ids].some(id => heights[id]));
  for (const edge of grid.edges) {
    const { a, b, left, right } = edge;
    const high = heights[left] || heights[right];
    const p = at(a, crestPoint[a] ? 1 : -1), q = at(b, crestPoint[b] ? 1 : -1);
    const steps = active[left] || active[right] ? bankSteps : 1;
    const samples = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const x = i === steps ? q[0] : p[0] + (q[0] - p[0]) * t;
      const z = i === steps ? q[2] : p[2] + (q[2] - p[2]) * t;
      return high || (i === 0 && p[1] === 1) || (i === steps && q[1] === 1) ? [x, 1, z] : sample(x, z);
    });
    const path = surfaceEdge(samples);
    edgeSamples.set(edgeKey(a, b), { a, samples, path });
    const above = ([x, y, z], lift) => [x, y + lift, z];
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1], q = path[i];
      lines.push(...above(p, 0.018), ...above(q, 0.018));
      lineOwners.push([left, right]);
      if (edge.border) borders.push(...above(p, 0.025), ...above(q, 0.025));
      // Close the cropped map perimeter down to the original ground plane.
      if (right < 0) {
        const bottomP = floorPoint(p), bottomQ = floorPoint(q);
        if (p[1]) tri(p, q, bottomP, left, true);
        if (q[1]) tri(q, bottomQ, bottomP, left, true);
      }
    }
  }
  const quad = ([a, b, c, d], owner) => {
    tri(a, c, b, owner);
    tri(a, d, c, owner);
  };
  grid.cells.forEach(({ corners }, id) => {
    const edges = ringEdges(corners).map(([a, b]) => {
      const edge = edgeSamples.get(edgeKey(a, b));
      return { samples: a === edge.a ? edge.samples : edge.samples.slice().reverse(),
        path: a === edge.a ? edge.path : edge.path.slice().reverse() };
    });
    if (!active[id]) {
      if (edges.every(edge => edge.path.length === 2)) {
        quad(edges.map(edge => edge.path[0]), id);
      } else {
        const [x, z] = average(corners.map(i => grid.vertices[i]));
        const center = [x, heights[id], z];
        for (const { path } of edges) for (let i = 1; i < path.length; i++)
          tri(center, path[i], path[i - 1], id);
      }
      return;
    }
    const n = bankSteps;
    const points = Array.from({ length: n + 1 }, (_, j) => Array.from({ length: n + 1 }, (_, i) => {
      if (j === 0) return edges[0].samples[i];
      if (i === n) return edges[1].samples[j];
      if (j === n) return edges[2].samples[n - i];
      if (i === 0) return edges[3].samples[n - j];
      const a = edges[0].samples[i], b = edges[2].samples[n - i], t = j / n;
      return sample(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t);
    }));
    const emit = (a, b, c, bank) => tri(a, b, c, id, bank);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [points[j][i], points[j][i + 1], points[j + 1][i + 1], points[j + 1][i]];
      splitBankTriangle([a, c, b], emit);
      splitBankTriangle([a, d, c], emit);
    }
  });
  return { positions, owners, shade, banks, slopes, lines, lineOwners, borders };
}
