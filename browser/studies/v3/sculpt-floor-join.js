import earcut from 'earcut';

const eps = 1e-9;
const pointKey = p => `${p[0]}:${p[2]}`;
const edgeKey = (a, b) => [pointKey(a), pointKey(b)].sort().join('/');
const area = (a, b, c) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
const mid = (a, b) => [(a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2];
const edgesOf = (points, visit) => points.forEach((p, i) => visit(p, points[(i + 1) % points.length]));
const signedArea = ring => ring.slice(1, -1).reduce((sum, p, i) => sum + area(ring[0], p, ring[i + 2]), 0);
const within = (value, a, b) => value >= Math.min(a, b) - eps && value <= Math.max(a, b) + eps;
const on = (a, b, p) => Math.abs(area(a, b, p)) < eps && within(p[0], a[0], b[0]) && within(p[2], a[2], b[2]);
const bbox = pts => [Math.min(...pts.map(p => p[0])), Math.max(...pts.map(p => p[0])),
  Math.min(...pts.map(p => p[2])), Math.max(...pts.map(p => p[2]))];
const near = ([a, b, c, d], [e, f, g, h]) => a <= f + eps && b >= e - eps && c <= h + eps && d >= g - eps;
const tAlong = (a, b, p) => Math.abs(b[0] - a[0]) > Math.abs(b[2] - a[2])
  ? (p[0] - a[0]) / (b[0] - a[0]) : (p[2] - a[2]) / (b[2] - a[2]);

function inside(edges, p) {
  let odd = false;
  for (const [a, b] of edges) {
    if (on(a, b, p)) return 0;
    if ((a[2] > p[2]) !== (b[2] > p[2]) &&
        p[0] < a[0] + (b[0] - a[0]) * (p[2] - a[2]) / (b[2] - a[2])) odd = !odd;
  }
  return odd ? 1 : -1;
}

function ringsOf(segments) {
  const next = new Map(), rings = [];
  for (const [a, b] of segments) {
    if (next.has(pointKey(a))) return null;
    next.set(pointKey(a), b);
  }
  for (const [a] of segments) {
    const start = pointKey(a);
    if (!next.has(start)) continue;
    const ring = [a];
    let b = next.get(start);
    next.delete(start);
    while (pointKey(b) !== start) {
      ring.push(b);
      const key = pointKey(b);
      b = next.get(key);
      next.delete(key);
      if (!b) return null;
    }
    if (ring.length >= 3 && Math.abs(signedArea(ring)) > eps) rings.push(ring);
  }
  return rings;
}

function triangulate(rings) {
  const output = [];
  for (const outer of rings.filter(ring => signedArea(ring) < 0)) {
    const perimeter = [];
    edgesOf(outer, (a, b) => perimeter.push([a, b]));
    const holes = rings.filter(ring => signedArea(ring) > 0 && inside(perimeter, ring[0]) === 1);
    const pts = [], offsets = [], subdivisions = new Map();
    for (const ring of [outer, ...holes]) {
      if (pts.length) offsets.push(pts.length);
      const start = pts.length;
      const corners = ring.flatMap((p, i) => Math.abs(area(ring.at(i - 1), p, ring[(i + 1) % ring.length])) > 1e-10 ? [i] : []);
      if (corners.length < 3) return null;
      corners.forEach((corner, j) => {
        pts.push(ring[corner]);
        const k = (j + 1) % corners.length, span = [];
        for (let i = (corner + 1) % ring.length; i !== corners[k]; i = (i + 1) % ring.length) span.push(ring[i]);
        subdivisions.set(`${start + j}/${start + k}`, span);
        subdivisions.set(`${start + k}/${start + j}`, span.slice().reverse());
      });
    }
    const indices = earcut(pts.flatMap(([x, , z]) => [x, z]), offsets);
    let covered = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const tri = indices.slice(i, i + 3);
      if (area(...tri.map(id => pts[id])) > 0) tri.reverse();
      const ring = tri.flatMap((id, j) => [pts[id], ...subdivisions.get(`${id}/${tri[(j + 1) % 3]}`) ?? []]);
      if (ring.length === 3) output.push(ring);
      else {
        const [a, b, c] = tri.map(id => pts[id]);
        const center = [(a[0] + b[0] + c[0]) / 3, a[1], (a[2] + b[2] + c[2]) / 3];
        edgesOf(ring, (p, q) => output.push([center, p, q]));
      }
      covered += area(...tri.map(id => pts[id]));
    }
    if (Math.abs(covered - [outer, ...holes].reduce((sum, r) => sum + signedArea(r), 0)) > 1e-7) return null;
  }
  return output;
}

// Keep the incoming toe and its edit-cell supports where they fit. In a tight channel
// the join can split an edge along the toe; it never moves the profile or the old bank.
export function joinSculptFloor(base, patch) {
  const boundary = new Map();
  for (const { points } of patch) edgesOf(points, (a, b) => {
    const key = [a.join(':'), b.join(':')].sort().join('/');
    if (boundary.has(key)) boundary.delete(key);
    else boundary.set(key, { points: [a, b], bbox: bbox([a, b]), splits: [] });
  });
  const seam = [...boundary.values()], perimeter = seam.map(edge => edge.points);
  if (!seam.length) return null;
  const plane = perimeter[0][0][1];
  if (perimeter.some(edge => edge.some(p => p[1] !== plane))) return null;
  const joins = new Map(seam.map(edge => [edgeKey(...edge.points), edge]));
  const envelope = bbox(perimeter.flat());
  const removed = new Set(), receiving = [], cuts = new Map();
  const split = (a, b, others) => [a, ...new Map(others.filter(p => pointKey(p) !== pointKey(a) &&
    pointKey(p) !== pointKey(b)).map(p => [pointKey(p), p])).values(), b].sort((p, q) => tAlong(a, b, p) - tAlong(a, b, q));
  const portions = (points, visit) => {
    for (let i = 1; i < points.length; i++) visit(points[i - 1], points[i]);
  };
  const intersection = (a, b, c, d) => {
    const key = `${edgeKey(a, b)}|${edgeKey(c, d)}`;
    if (cuts.has(key)) return cuts.get(key);
    let result = [a, b, c, d].filter(p => on(a, b, p) && on(c, d, p));
    if (!result.length) {
      const p = area(a, b, c), q = area(a, b, d);
      const u = area(c, d, a), v = area(c, d, b);
      if (p * q < 0 && u * v < 0) {
        const t = u / (u - v);
        result = [[a[0] + (b[0] - a[0]) * t, a[1], a[2] + (b[2] - a[2]) * t]];
      }
    }
    cuts.set(key, result);
    return result;
  };
  for (const face of base) {
    const { points, i } = face, box = bbox(points);
    if (!near(box, envelope)) continue;
    const segments = new Map(), triangle = [];
    edgesOf(points, (a, b) => triangle.push([a, b]));
    const nearby = seam.filter(edge => near(box, edge.bbox));
    const add = (a, b) => {
      const key = edgeKey(a, b);
      if (segments.has(key) && pointKey(segments.get(key)[0]) === pointKey(b)) segments.delete(key);
      else segments.set(key, [a, b]);
    };
    for (const [a, b] of triangle) {
      const intersections = nearby.flatMap(({ points: [c, d] }) => intersection(a, b, c, d));
      portions(split(a, b, intersections), (p, q) => { if (inside(perimeter, mid(p, q)) >= 0) return; add(p, q); });
    }
    for (const edge of nearby) {
      const [a, b] = edge.points;
      const intersections = triangle.flatMap(([c, d]) => intersection(c, d, a, b));
      edge.splits.push(...intersections);
      portions(split(a, b, intersections), (p, q) => {
        const m = mid(p, q);
        if (inside(triangle, m) === 1) add(q, p);
        else if (inside(triangle, m) === 0) {
          // A collinear seam is retained only on the outward side of the patch.
          const side = triangle.find(([c, d]) => on(c, d, m));
          if (side && tAlong(...side, p) > tAlong(...side, q)) add(q, p);
        }
      });
    }
    const rings = ringsOf([...segments.values()]);
    if (!rings) return null;
    if (rings.length === 1 && rings[0].length === 3 &&
        rings[0].every(p => points.includes(p))) continue;
    removed.add(i);
    const tris = triangulate(rings);
    if (!tris) return null;
    for (const tri of tris) receiving.push({ ...face, points: tri });
  }
  const support = [];
  for (const face of patch) {
    const ring = face.points.flatMap((a, i) => {
      const b = face.points[(i + 1) % face.points.length];
      const edge = a[1] === plane && b[1] === plane ? joins.get(edgeKey(a, b)) : undefined;
      return split(a, b, edge?.splits ?? []).slice(0, -1);
    });
    if (ring.length === 3) support.push(face);
    else if (face.protected) {
      // Only a planar toe edge can be split. Fan from the original off-plane point
      // so all emitted faces stay on the original bank triangle.
      const tip = ring.findIndex(p => p[1] !== plane);
      if (tip < 0 || ring.filter(p => p[1] !== plane).length !== 1) return null;
      const [a, ...path] = [...ring.slice(tip), ...ring.slice(0, tip)];
      for (let i = 1; i < path.length; i++) support.push({ ...face, points: [a, path[i - 1], path[i]] });
    }
    else {
      const tris = triangulate([ring]);
      if (!tris) return null;
      for (const points of tris) support.push({ ...face, points });
    }
  }
  return { removed, receiving, support };
}
