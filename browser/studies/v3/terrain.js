import { bankCell, bankEdge, bevelCorners, floorPoint } from './bank-geometry.js';

const edgeKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
const ringEdges = ring => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);
const average = points => points.reduce(([x, z], [a, b]) =>
  [x + a / points.length, z + b / points.length], [0, 0]);

export function makeGrid() {
  const columns = 24, rows = 28, spacing = 2.5;
  const vertices = [], cells = [], midpoints = new Map(), triangles = [];
  const vertex = (x, z) => z * (columns + 1) + x;
  for (let z = 0; z <= rows; z++) for (let x = 0; x <= columns; x++) {
    vertices.push([(x - columns / 2 + (z % 2 - 0.5) / 2) * spacing,
      (z - rows / 2) * spacing * Math.sqrt(3) / 2]);
  }
  for (let z = 0; z < rows; z++) for (let x = 0; x < columns; x++) {
    const a = vertex(x, z), b = vertex(x + 1, z), c = vertex(x + 1, z + 1), d = vertex(x, z + 1);
    if (z % 2) triangles.push([a, b, c], [a, c, d]);
    else triangles.push([a, b, d], [b, c, d]);
  }
  const insert = point => (vertices.push(point), vertices.length - 1);
  const midpoint = (a, b) => {
    const key = edgeKey(a, b);
    if (!midpoints.has(key)) midpoints.set(key, insert(average([vertices[a], vertices[b]])));
    return midpoints.get(key);
  };
  let seed = 73856093;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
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
      cells.push({ corners: [id, midpoint(id, next), center, midpoint(id, prev)] });
    });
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
  for (const { a, b, right } of edges) {
    if (right < 0) { pinned.add(a); pinned.add(b); }
  }
  // Relax the plane's interior while keeping its outer rim fixed.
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
  const positions = [], owners = [], slopes = [], lines = [], lineOwners = [], shade = [], banks = [];
  const render = bevelCorners(grid, heights, edgeKey);
  const at = (id, y) => [render.vertices[id][0], y, render.vertices[id][1]];
  const tri = (a, b, c, owner, bank = false, tint = 1) => {
    positions.push(...a, ...b, ...c);
    owners.push(owner);
    banks.push(bank);
    shade.push(tint);
  };
  const bankFace = (points, owner) => {
    const a = points[0];
    let nx = 0, ny = 0, nz = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const [ux, uy, uz] = points[i + 1].map((value, j) => value - a[j]);
      const [vx, vy, vz] = points[i].map((value, j) => value - a[j]);
      nx += uy * vz - uz * vy;
      ny += uz * vx - ux * vz;
      nz += ux * vy - uy * vx;
    }
    // Both render triangles of a quad use the face's shade and share no wire.
    const tint = 0.73 + 0.16 * (nx + ny + nz) / Math.hypot(nx, ny, nz) / Math.sqrt(3);
    for (let i = 1; i < points.length - 1; i++) tri(a, points[i + 1], points[i], owner, true, tint);
  };
  const above = ([x, y, z], lift) => [x, y + lift, z];
  const line = (p, q, left, right = -1) => {
    lines.push(...above(p, 0.018), ...above(q, 0.018));
    lineOwners.push([left, right]);
  };
  const flatFace = (points, owner) => {
    for (let i = 1; i < points.length - 1; i++) tri(points[0], points[i + 1], points[i], owner);
  };
  const edgePaths = new Map();
  const crestPoint = render.incident.map(ids => [...ids].some(id => heights[id]));
  for (const { a, b, left, right } of grid.edges) {
    if (right >= 0 && heights[left] !== heights[right])
      slopes.push({ a, b, high: heights[left] ? left : right, low: heights[left] ? right : left });
  }
  const wireOwner = (id, a, b) => {
    const cell = render.cells[id];
    if (!cell?.owners) return id;
    const i = cell.corners.indexOf(a);
    return cell.owners[cell.corners[(i + 1) % cell.corners.length] === b ? i : cell.corners.indexOf(b)];
  };
  for (const { a, b, left, right } of render.edges) {
    const crest = Boolean(heights[left] || heights[right]);
    const path = bankEdge(at(a, Number(crestPoint[a])), at(b, Number(crestPoint[b])), crest);
    edgePaths.set(edgeKey(a, b), { a, crest, path });
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1], q = path[i];
      line(p, q, wireOwner(left, a, b), wireOwner(right, a, b));
      // Close the cropped map perimeter down to the original ground plane.
      if (right < 0) {
        const bottomP = floorPoint(p), bottomQ = floorPoint(q);
        const face = [p, ...(p[1] ? [bottomP] : []), ...(q[1] ? [bottomQ] : []), q];
        if (face.length > 2) bankFace(face, left);
      }
    }
  }
  render.cells.forEach(({ corners, owners: capOwners }, id) => {
    const edges = ringEdges(corners).map(([a, b]) => {
      const edge = edgePaths.get(edgeKey(a, b));
      return { crest: edge.crest,
        path: a === edge.a ? edge.path : edge.path.slice().reverse() };
    });
    if (heights[id] || edges.every(({ path }) => !path[0][1])) {
      flatFace(edges.map(({ path }) => path[0]), id);
      return;
    }
    const [x, z] = average(corners.map(i => render.vertices[i]));
    const owner = side => capOwners ? capOwners[side] : id;
    bankCell(edges, [x, 0, z], (points, side) => bankFace(points, owner(side)),
      (a, b, c, side) => tri(a, b, c, owner(side)), (a, b, side) => line(a, b, owner(side)));
  });
  return { positions, owners, shade, banks, slopes, lines, lineOwners };
}
