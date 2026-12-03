const lifted = ([x, y, z]) => [x, y + 0.018, z];
const key = (a, b) => `${a.join(':')}/${b.join(':')}`;
const area = (a, b, c) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
const triangle = (model, i) => [0, 3, 6].map(k => model.positions.slice(i * 9 + k, i * 9 + k + 3));
const pointKey = p => `${p[0]}:${p[2]}`;
const edgesOf = (points, visit) => points.forEach((p, j) => visit(p, points[(j + 1) % points.length]));
const onPlane = (model, i, plane) => !model.banks[i] &&
  [1, 4, 7].every(k => model.positions[i * 9 + k] === plane);

function edgeBalance(boundary, a, b) {
  const forward = key(a, b), reverse = key(b, a);
  if (boundary.has(reverse)) boundary.delete(reverse);
  else boundary.set(forward, [a, b]);
}

function appendTriangles(target, source, indices) {
  for (const i of indices) {
    target.positions.push(...source.positions.slice(i * 9, i * 9 + 9));
    for (const attr of ['owners', 'tops', 'shade', 'banks']) target[attr].push(source[attr][i]);
  }
}

function appendGuides(target, source, allow, seen) {
  source.lineOwners.forEach((owners, i) => {
    const line = source.lines.slice(i * 6, i * 6 + 6);
    const a = line.slice(0, 3), b = line.slice(3);
    const forward = key(a, b), reverse = key(b, a);
    if (seen.has(forward) || seen.has(reverse) || !allow(forward, reverse)) return;
    seen.add(forward);
    target.lines.push(...a, ...b);
    target.lineOwners.push(owners);
  });
}

function wireEdges(model, indices, only) {
  const edges = new Set();
  for (const i of indices) edgesOf(triangle(model, i).map(lifted), (a, b) => {
    const edge = key(a, b);
    if (!only || only.has(edge) || only.has(key(b, a))) edges.add(edge);
  });
  return edges;
}

function removeStraightCaps(faces, banks) {
  const length = (a, b) => (a[0] - b[0]) ** 2 + (a[2] - b[2]) ** 2;
  for (let i = 0; i < faces.length;) {
    const { points } = faces[i];
    if (Math.abs(area(...points)) > 1e-10) { i++; continue; }
    // A clipped corner can leave three collinear toe stations with no flat area.
    // Fold that zero-area face into its flat neighbor without removing a station.
    const [a, b, mid] = points.map((p, j) => [p, points[(j + 1) % 3], points[(j + 2) % 3]])
      .sort(([p, q], [r, s]) => length(r, s) - length(p, q))[0];
    const same = (p, q) => pointKey(p) === pointKey(q);
    const reverse = f => f !== faces[i] && f.points.some((p, k) =>
      same(p, b) && same(f.points[(k + 1) % 3], a));
    const neighbors = faces.some(reverse) ? faces : banks;
    const j = neighbors.findIndex(reverse);
    if (j === -1) return false;
    const neighbor = neighbors[j], tip = neighbor.points.find(p => !same(p, a) && !same(p, b));
    neighbors[j] = { ...neighbor, points: [b, mid, tip] };
    neighbors.push({ ...neighbor, points: [mid, a, tip] });
    faces.splice(i, 1);
    if (neighbors === faces && j < i) i = j;
  }
  return true;
}

export function swapFlatPatch(base, raised, plane, heights) {
  const faces = [], insert = [], toes = new Set(), receiving = [], blockers = [];
  const faceOf = (model, i) => ({ i, points: triangle(model, i), owner: model.owners[i],
    bank: model.banks[i], tint: model.shade[i], top: model.tops[i] });
  raised.owners.forEach((_, i) => {
    const face = faceOf(raised, i);
    if (!face.points.some(p => p[1] !== plane)) return;
    for (const p of face.points) if (p[1] === plane) toes.add(pointKey(p));
    insert.push({ ...face, protected: true });
  });
  if (!insert.length) return null;
  const extents = bounds(insert.flatMap(({ points }) => points)).map((v, i) => v + (i % 2 ? 2 : -2));
  base.owners.forEach((_, i) => {
    const face = faceOf(base, i);
    const box = bounds(face.points);
    if (!near(extents, box)) return;
    if (onPlane(base, i, plane)) receiving.push(face);
    else if (area(...face.points) < -1e-12) blockers.push({ ...face, box });
  });
  const blocked = ({ points }) => {
    const box = bounds(points);
    return blockers.some(p => near(box, p.box) && intersects(points, p.points));
  };
  if (insert.some(f => area(...f.points) < -1e-12 && blocked(f))) return null;
  raised.owners.forEach((owner, i) => {
    if (heights[owner] !== plane || !onPlane(raised, i, plane)) return;
    const face = faceOf(raised, i);
    if (area(...face.points) <= 1e-10 && face.points.some(p => toes.has(pointKey(p))) && !blocked(face))
      faces.push(face);
  });
  if (!removeStraightCaps(faces, insert)) return null;
  const patch = joinSculptFloor(receiving, [...insert, ...faces]);
  if (!patch) return null;
  const boundary = new Map(), liftedEdges = new Map();
  const balance = (points, reversed = false) => edgesOf(points, (a, b) => {
    if (reversed) edgeBalance(boundary, b, a);
    else edgeBalance(boundary, a, b);
  });
  for (const i of patch.removed) balance(triangle(base, i), true);
  for (const { points, protected: original } of [...patch.receiving, ...patch.support]) {
    if (!original && area(...points.map(p => p.map(Math.fround))) >= -1e-12) return null;
    balance(points);
  }
  if (boundary.size) return null;
  const keep = base.owners.flatMap((_, i) => patch.removed.has(i) ? [] : [i]);
  const next = { positions: [], owners: [], tops: [], shade: [], banks: [], lines: [], lineOwners: [], slopes: [] };
  appendTriangles(next, base, keep);
  for (const { points, owner, bank, tint, top } of [...patch.receiving, ...patch.support]) {
    next.positions.push(...points.flat());
    next.owners.push(owner);
    next.banks.push(bank);
    next.shade.push(tint);
    next.tops.push(top);
    edgesOf(points.map(lifted), (a, b) => {
      const id = key(a, b), reverse = key(b, a), edge = liftedEdges.get(reverse);
      if (edge) edge.owners.push(owner);
      else liftedEdges.set(id, { a, b, owners: [owner] });
    });
  }
  const removedEdges = wireEdges(base, patch.removed);
  const keptEdges = wireEdges(base, keep, removedEdges);
  const seen = new Set();
  appendGuides(next, base, (a, b) => !(removedEdges.has(a) || removedEdges.has(b)) ||
    keptEdges.has(a) || keptEdges.has(b) || liftedEdges.has(a) || liftedEdges.has(b), seen);
  appendGuides(next, raised, (a, b) => liftedEdges.has(a) || liftedEdges.has(b), seen);
  for (const [id, { a, b, owners }] of liftedEdges) {
    // Retriangulation may split edit edges. Re-emit their real mesh spans, never fan diagonals.
    if (a[1] !== plane + 0.018 || b[1] !== a[1] || owners.length !== 2 || owners[0] === owners[1] ||
        seen.has(id) || seen.has(key(b, a))) continue;
    next.lines.push(...a, ...b);
    next.lineOwners.push(owners);
  }
  return next;
}

const bounds = points => [Math.min(...points.map(p => p[0])), Math.max(...points.map(p => p[0])),
  Math.min(...points.map(p => p[2])), Math.max(...points.map(p => p[2]))];
const near = ([x0, x1, z0, z1], [u0, u1, v0, v1]) => x0 < u1 && x1 > u0 && z0 < v1 && z1 > v0;

// Separating axes for projected triangles. A shared point/edge is not area overlap.
function intersects(a, b) {
  return [[a, b], [b, a]].every(([p, q]) => p.every((v, i) => {
    const w = p[(i + 1) % 3];
    return q.some(r => area(v, w, r) < -1e-9);
  }));
}

export function overlapsRaisedPatch(base, raised, plane) {
  const candidates = [];
  raised.owners.forEach((_, i) => {
    const points = triangle(raised, i);
    if (points.some(p => p[1] !== plane) && area(...points) < -1e-12)
      candidates.push({ points, bounds: bounds(points) });
  });
  if (!candidates.length) return true;
  const extents = bounds(candidates.flatMap(({ points }) => points));
  return base.owners.some((_, i) => {
    if (onPlane(base, i, plane)) return false;
    const points = triangle(base, i);
    const box = bounds(points);
    return near(extents, box) && area(...points) < -1e-12 &&
      candidates.some(part => near(part.bounds, box) && intersects(part.points, points));
  });
}
import { joinSculptFloor } from './sculpt-floor-join.js';
