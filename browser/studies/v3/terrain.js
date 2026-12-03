import { bankCell, bankEdge, bevelCorners, floorPoint } from './bank-geometry.js';
import { smoothOutline } from './cliff-outline.js';
import { stitchCliffStrip } from './cliff-strip.js';
import { addRimRows } from './rim-rows.js';
import { bevelRims, maxBevel, maxBevelSegments } from './rim-bevel.js';

export { maxBevel, maxBevelSegments };

const spacing = 1.2;
const corners = [[1, 1], [0, 2], [-1, 1], [-1, -1], [0, -2], [1, -1]];
const edgeKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
const ringEdges = ring => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);
const average = points => points.reduce(([x, z], [a, b]) =>
  [x + a / points.length, z + b / points.length], [0, 0]);

export function makeGrid() {
  const columns = 51, rows = 57;
  const vertices = [], cells = [], vertexIds = new Map(), edgeIndex = new Map(), incident = [];
  const point = (column, row) => {
    const x = (column - columns + 1) * spacing / 2;
    const z = (row - (rows - 1) * 1.5) * spacing / (2 * Math.sqrt(3));
    return [x + 0.15 * Math.sin(z * 0.43 + x * 0.24) + 0.07 * Math.sin(x * 0.81 - z * 0.54),
      z + 0.15 * Math.sin(x * 0.39 - z * 0.24) + 0.07 * Math.sin(z * 0.79 + x * 0.41)];
  };
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const id = cells.length, x = 2 * c + (r & 1), z = 3 * r;
    const ring = corners.map(([dx, dz]) => {
      const key = `${x + dx}:${z + dz}`;
      if (!vertexIds.has(key)) {
        vertexIds.set(key, vertices.length);
        vertices.push(point(x + dx, z + dz));
        incident.push(new Set());
      }
      const v = vertexIds.get(key);
      incident[v].add(id);
      return v;
    });
    const edges = ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length], key = edgeKey(a, b);
      if (!edgeIndex.has(key)) edgeIndex.set(key, { a, b, left: id, right: -1 });
      else edgeIndex.get(key).right = id;
      return edgeIndex.get(key);
    });
    cells.push({ corners: ring, center: point(x, z), edges });
  }
  return { vertices, cells, edges: [...edgeIndex.values()], incident };
}

export const brushRadii = [1, 2, 4, 8];

export function cliffExample(grid) {
  return Uint32Array.from(grid.cells, ({ center: [x, z] }) => Number(
    (Math.hypot((x + 4.5) * 0.83, z * 0.9) < 7.3
      && Math.hypot(x + 4.5, (z - 7) * 0.85) > 3.45 && x < 3.2)
    || Math.hypot((x - 9.2) * 0.94, (z + 1) * 1.15) < 4.55));
}

export function makeBrush(grid) {
  const centers = grid.cells.map(({ center }) => center);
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

export function terrainSurface(grid, heights, {
  smooth = false, smoothFoot = true, strip = false, bevel = 0, footBevel = 0, crestSegments = 1, footSegments = 1,
} = {}) {
  const positions = [], owners = [], tops = [], slopes = [], lines = [], lineOwners = [], shade = [], banks = [];
  const rimRows = [];
  const render = bevelCorners(grid, heights, edgeKey);
  const faces = [], guides = [];
  const at = (id, y) => [render.vertices[id][0], y, render.vertices[id][1]];
  const tri = (a, b, c, owner, bank = false, tint = 1) => {
    positions.push(...a, ...b, ...c);
    owners.push(owner);
    tops.push(!bank && a[1] === 1);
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
    guides.push({ p, q, left, right });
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
      if (right < 0) {
        const bottomP = floorPoint(p), bottomQ = floorPoint(q);
        const face = [p, ...(p[1] ? [bottomP] : []), ...(q[1] ? [bottomQ] : []), q];
        if (face.length > 2) faces.push({ points: face, owner: left, bank: true, perimeter: true });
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
      faces.push({ points: edges.map(({ path }) => path[0]), owner: id });
      return;
    }
    const [x, z] = average(corners.map(i => render.vertices[i]));
    const owner = side => capOwners ? capOwners[side] : id;
    bankCell(edges, [x, 0, z], (points, side) => faces.push({ points, owner: owner(side), bank: true }),
      (a, b, c, side) => faces.push({ points: [a, c, b], owner: owner(side) }),
      (a, b, side) => line(a, b, owner(side)));
  });
  const adjust = smooth && slopes.length ? smoothOutline(grid, heights, faces, smoothFoot) : p => p;
  const stitched = strip && slopes.length ? stitchCliffStrip(grid, heights,
    faces.map(face => ({ ...face, points: face.points.map(adjust) })),
    guides.map(guide => ({ ...guide, p: adjust(guide.p), q: adjust(guide.q) }))) : null;
  const surface = stitched && (bevel > 0 || footBevel > 0
    ? bevelRims(stitched, Math.min(bevel, maxBevel), Math.min(footBevel, maxBevel),
      crestSegments, footSegments) : addRimRows(stitched));
  for (const { points, owner, bank, rimRow } of surface?.faces ?? faces) {
    const ring = surface ? points : points.map(adjust);
    if (bank) bankFace(ring, owner);
    else for (let i = 1; i < ring.length - 1; i++) {
      if (rimRow) rimRows.push(owners.length);
      tri(ring[0], ring[i + 1], ring[i], owner);
    }
  }
  const railLines = [];
  for (const { p, q, left, right, rail } of surface?.guides ?? guides) {
    if (rail) railLines.push(lineOwners.length);
    lines.push(...above(surface ? p : adjust(p), 0.018), ...above(surface ? q : adjust(q), 0.018));
    lineOwners.push([left, right]);
  }
  return { positions, owners, tops, shade, banks, slopes, lines, lineOwners,
    ...(surface ? { strips: surface.strips, railLines, rimRows, shoulders: surface.shoulders ?? [],
      toes: surface.toes ?? [] } : {}) };
}
