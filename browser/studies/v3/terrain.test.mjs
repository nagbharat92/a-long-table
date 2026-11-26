import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brushRadii, cliffExample, makeBrush, makeGrid, sculpt, terrainSurface } from './terrain.js';

const grid = makeGrid();
const nearest = (x, z) => grid.cells.reduce((best, { center: [u, w] }, id) => {
  const distance = Math.hypot(u - x, w - z);
  return distance < best.distance ? { id, distance } : best;
}, { distance: Infinity }).id;
const center = nearest(0, 0);
const neighbor = (id, side) => {
  const edge = grid.cells[id].edges[side];
  return edge.left === id ? edge.right : edge.left;
};
const heightsFor = ids => Uint32Array.from(grid.cells, (_, id) => Number(ids.has(id)));
const faces = model => model.owners.map((owner, i) => ({
  owner, top: model.tops[i], bank: model.banks[i], shade: model.shade[i],
  points: [0, 3, 6].map(d => model.positions.slice(i * 9 + d, i * 9 + d + 3)),
}));
const cross = ([x, z], [a, b], [c, d]) => (a - x) * (d - z) - (b - z) * (c - x);
const plan = points => points.map(([x, , z]) => [x, z]);
const area = ({ points }) => -cross(...plan(points)) / 2;
const contains = ({ points }, point) => {
  const ring = plan(points);
  return ring.every((p, i) => cross(p, ring[(i + 1) % 3], point) <= 1e-8);
};
const perimeter = grid.edges.filter(e => e.right < 0).map(e => [grid.vertices[e.a], grid.vertices[e.b]]);
const liesOn = ([x, z], [a, b], [c, d]) => Math.abs(cross([a, b], [c, d], [x, z])) < 1e-8
  && (x - a) * (x - c) + (z - b) * (z - d) <= 1e-8;

function assertContinuous(model) {
  const uses = new Map(), mesh = faces(model);
  for (const { points } of mesh) for (let i = 0; i < 3; i++) {
    const a = points[i].join(':'), b = points[(i + 1) % 3].join(':');
    const key = [a, b].sort().join('|');
    const edge = uses.get(key) ?? [];
    edge.push(a);
    uses.set(key, edge);
  }
  assert(model.shade.every(Number.isFinite));
  assert(mesh.every(f => area(f) >= -1e-10));
  for (const [edge, sides] of uses) {
    if (sides.length === 2) {
      assert.notEqual(sides[0], sides[1]);
    } else {
      const ends = edge.split('|').map(p => p.split(':').map(Number));
      assert(sides.length === 1 && ends.every(([, y]) => y === 0)
        && perimeter.some(([a, b]) => ends.every(([x, , z]) => liesOn([x, z], a, b))), `open mesh edge ${edge}`);
    }
  }
}

test('one continuous plane has six-sided edit cells and one guide per shared side', () => {
  for (const { corners, center } of grid.cells) {
    assert.equal(corners.length, 6);
    const ring = corners.map(id => grid.vertices[id]);
    ring.forEach((p, i) => {
      assert(cross(p, ring[(i + 1) % 6], ring[(i + 2) % 6]) > 0);
      assert(cross(p, ring[(i + 1) % 6], center) > 0);
    });
  }
  for (const { a, b, left, right } of grid.edges.filter(e => e.right >= 0)) {
    const from = grid.cells[left].corners, to = grid.cells[right].corners;
    assert.equal(from[(from.indexOf(a) + 1) % 6], b);
    assert.equal(to[(to.indexOf(b) + 1) % 6], a);
  }
  assert.equal(new Set(grid.cells[center].edges.map((_, side) => neighbor(center, side))).size, 6);
  const model = terrainSurface(grid, heightsFor(new Set()));
  assert.equal(model.lineOwners.length, grid.edges.length);
  assert(model.lines.every((v, i) => i % 3 !== 1 || v === 0.018));
  assert(!model.banks.some(Boolean) && !model.tops.some(Boolean));
  assertContinuous(model);
});

test('exposed hex tips bevel into broad banks with one shade per face and a flat crest', () => {
  const right = neighbor(center, 0), h = heightsFor(new Set([center]));
  const first = terrainSurface(grid, h);
  assert.equal(first.slopes.length, 6);
  const mesh = faces(first);
  const top = mesh.filter(f => f.owner === center);
  assert(top.every(f => f.top && !f.bank));
  assert(mesh.some(f => f.owner === right && f.bank));
  assert(mesh.some(f => f.top && contains(f, grid.cells[center].center)));
  assert(top.every(f => f.points.every(([, y]) => y === 1)));
  const banks = mesh.filter(f => f.bank);
  assert.equal(banks.length, 24, 'one face for each of the six sides and six bevels');
  const crestSpans = [];
  for (let i = 0; i < banks.length; i += 2) {
    const [a, b] = banks.slice(i, i + 2);
    assert.equal(a.shade, b.shade);
    const corners = new Map([...a.points, ...b.points].map(p => [p.join(':'), p]));
    assert.equal(corners.size, 4);
    const [[x, , z], [u, , w]] = [...corners.values()].filter(([, y]) => y === 1);
    crestSpans.push(Math.hypot(u - x, w - z));
  }
  assert(Math.min(...crestSpans) > Math.max(...crestSpans) * 0.5);
  assertContinuous(first);
  const shared = grid.cells[center].edges[0];
  sculpt(h, [right], 1);
  const joined = terrainSurface(grid, h);
  assert(!joined.slopes.some(e => e.a === shared.a && e.b === shared.b));
  const [x, z] = grid.vertices[shared.a], [u, w] = grid.vertices[shared.b];
  assert(faces(joined).some(f => f.top && contains(f, [(x + u) / 2, (z + w) / 2])));
  sculpt(h, [right, -1], 0);
  assert.deepEqual(terrainSurface(grid, h), first);
});

test('even a low hex surrounded by raised banks retains a flat floor and reliable picking', () => {
  const neighbors = new Set(grid.cells[center].edges.map((_, side) => neighbor(center, side)));
  const model = terrainSurface(grid, heightsFor(neighbors));
  const channel = faces(model).filter(f => f.owner === center);
  const floor = channel.filter(f => !f.top && !f.bank);
  const fullArea = channel.reduce((sum, f) => sum + area(f), 0);
  assert(floor.reduce((sum, f) => sum + area(f), 0) > fullArea * 0.16);
  assert(floor.some(f => contains(f, grid.cells[center].center)));
  assertContinuous(model);
});

test('mixed perimeter closes without gaps and a carved cove has an uninterrupted flat floor', () => {
  assertContinuous(terrainSurface(grid, Uint32Array.from(grid.cells, (_, id) => Number(id % 5 < 3))));
  const h = Uint32Array.from(grid.cells, ({ center: [x, z] }) =>
    Number(Math.hypot(x, z) < 6 && !(x >= -1 && x <= 1 && z >= 1)));
  const model = terrainSurface(grid, h);
  const floor = faces(model).filter(f => !f.top && !f.bank);
  for (let z = 2; z <= 6; z += 0.25) {
    for (const x of [-0.12, 0, 0.12]) assert(floor.some(f => contains(f, [x, z])));
  }
  assertContinuous(model);
});

function crestRoughness(model, heights) {
  const edges = [];
  model.lineOwners.forEach(([a, b], i) => {
    if (b < 0 || Boolean(heights[a]) === Boolean(heights[b])) return;
    const p = model.lines.slice(i * 6, i * 6 + 3), q = model.lines.slice(i * 6 + 3, i * 6 + 6);
    if (p[1] === 1.018 && q[1] === 1.018) edges.push([p, q]);
  });
  return contourRoughness(edges);
}

function footRoughness(model) {
  const edges = faces(model).filter(f => f.bank).map(f => f.points.filter(p => p[1] === 0));
  return contourRoughness(edges.filter(edge => edge.length === 2));
}

function contourRoughness(edges) {
  const adjacent = new Map(), points = new Map();
  for (const [p, q] of edges) {
    for (const [from, to] of [[p, q], [q, p]]) {
      const k = from.join(':'), toKey = to.join(':');
      if (!adjacent.has(k)) adjacent.set(k, new Set());
      adjacent.get(k).add(toKey);
      points.set(k, from);
    }
  }
  let sum = 0;
  for (const [id, neighbors] of adjacent) {
    if (neighbors.size !== 2) continue;
    const [x, , z] = points.get(id);
    const [[a, b], [c, d]] = [...neighbors].map(k => {
      const [u, , w] = points.get(k);
      return [u - x, w - z];
    });
    const cos = (a * c + b * d) / (Math.hypot(a, b) * Math.hypot(c, d));
    sum += (Math.PI - Math.acos(Math.max(-1, Math.min(1, cos)))) ** 2;
  }
  return sum;
}

test('outline smoothing reduces crest zigzags without changing height, topology, or edit ownership', () => {
  const h = cliffExample(grid);
  const original = terrainSurface(grid, h);
  const crestOnly = terrainSurface(grid, h, { smooth: true, smoothFoot: false });
  const smoothed = terrainSurface(grid, h, { smooth: true });
  assert(crestRoughness(smoothed, h) < crestRoughness(original, h) * 0.65);
  assert(footRoughness(smoothed) < footRoughness(crestOnly) * 0.5);
  assert(footRoughness(smoothed) < footRoughness(original) * 0.65);
  for (const field of ['owners', 'tops', 'banks', 'slopes', 'lineOwners']) {
    assert.deepEqual(smoothed[field], original[field]);
  }
  for (let i = 0; i < original.positions.length; i += 3) {
    const height = original.positions[i + 1];
    assert.equal(smoothed.positions[i + 1], height);
    if (height === 1) assert.deepEqual(smoothed.positions.slice(i, i + 3), crestOnly.positions.slice(i, i + 3));
    assert(Math.hypot(smoothed.positions[i] - original.positions[i],
      smoothed.positions[i + 2] - original.positions[i + 2]) <= (height === 1 ? 0.27 : 0.36) + 1e-8);
  }
  assertContinuous(smoothed);
});

test('smoothing preserves a narrow flat channel and leaves flat maps and small rocks unchanged', () => {
  for (const h of [heightsFor(new Set()), heightsFor(new Set([center]))]) {
    assert.deepEqual(terrainSurface(grid, h, { smooth: true }), terrainSurface(grid, h));
  }
  const h = Uint32Array.from(grid.cells, ({ center: [x, z] }) =>
    Number(Math.hypot(x, z) < 6 && Math.abs(x) > 0.65));
  const original = faces(terrainSurface(grid, h));
  const model = terrainSurface(grid, h, { smooth: true });
  const smoothed = faces(model);
  assert.notDeepEqual(smoothed, original, 'The coast away from the constriction should still smooth');
  for (const [id, { center: [x, z] }] of grid.cells.entries()) {
    if (Math.abs(x) > 0.65 || Math.abs(z) > 3) continue;
    const owned = ({ owner }) => owner === id;
    assert.deepEqual(smoothed.filter(owned), original.filter(owned));
  }
  assertContinuous(model);
});

test('brush radii stay in world units and Alt selects one hex', () => {
  const brush = makeBrush(grid);
  const [x, z] = grid.cells[center].center;
  for (const radius of brushRadii) {
    assert.deepEqual(brush(center, radius), grid.cells.flatMap(({ center: [a, b] }, id) =>
      Math.hypot(a - x, b - z) <= radius ? [id] : []));
    assert.deepEqual(brush(center, radius, true), [center]);
  }
});

test('paired crest and foot rims form closed bands, one quad per span', () => {
  const h = cliffExample(grid);
  const baseline = terrainSurface(grid, h, { smooth: true });
  const trial = terrainSurface(grid, h, { smooth: true, strip: true });
  assert.notDeepEqual(trial.positions, baseline.positions);
  assert.deepEqual(trial.owners.filter((_, i) => trial.banks[i]),
    baseline.owners.filter((_, i) => baseline.banks[i]));
  assert.deepEqual(trial.slopes, baseline.slopes);
  assert.equal(trial.strips.length, 2);
  const edgeKey = (a, b) => [a.join(':'), b.join(':')].sort().join('/');
  const bankFaces = faces(trial).filter(f => f.bank);
  const panels = new Set();
  for (let i = 0; i < bankFaces.length; i += 2) {
    const [a, b] = bankFaces.slice(i, i + 2);
    assert.equal(a.shade, b.shade);
    panels.add([...new Set([...a.points, ...b.points].map(p => p.join(':')))].sort().join('/'));
  }
  const count = trial.strips.reduce((n, loop) => n + loop.length, 0);
  assert.equal(bankFaces.length, count * 2);
  const rails = new Set(trial.railLines.map(i => {
    const a = trial.lines.slice(i * 6, i * 6 + 3), b = trial.lines.slice(i * 6 + 3, i * 6 + 6);
    a[1] = Math.round(a[1]); b[1] = Math.round(b[1]);
    return edgeKey(a, b);
  }));
  assert(rails.size > count * 2);
  const mesh = faces(trial);
  const rowTriangles = trial.rimRows.map(i => mesh[i]);
  assert(rowTriangles.some(({ points }) => points.every(p => p[1] === 1)));
  assert(rowTriangles.some(({ points }) => points.every(p => p[1] === 0)));
  const rowEdges = new Set(rowTriangles.flatMap(({ points }) =>
    points.map((a, i) => edgeKey(a, points[(i + 1) % 3]))));
  for (const loop of trial.strips) loop.forEach(([crest, foot], i) => {
    assert.equal(crest[1], 1);
    assert.equal(foot[1], 0);
    const [nextCrest, nextFoot] = loop[(i + 1) % loop.length];
    assert(rails.has(edgeKey(crest, nextCrest)));
    assert(rails.has(edgeKey(foot, nextFoot)));
    assert(rowEdges.has(edgeKey(crest, nextCrest)));
    assert(rowEdges.has(edgeKey(foot, nextFoot)));
    assert(panels.has([crest, foot, nextCrest, nextFoot].map(p => p.join(':')).sort().join('/')));
  });
  assertContinuous(trial);
});

test('bevel width separates the two crest loops without moving the cliff foot', () => {
  const heights = cliffExample(grid);
  const mesh = bevel => terrainSurface(grid, heights, { smooth: true, strip: true, bevel });
  const sharp = mesh(0), narrow = mesh(0.14), wide = mesh(0.24), max = mesh(0.5);
  assert.equal(sharp.shoulders.length, 0);
  const spans = sharp.strips.reduce((sum, loop) => sum + loop.length, 0);
  const footEdges = model => faces(model).filter(f => f.bank).flatMap(({ points }) => {
    const edge = points.filter(p => p[1] === 0);
    return edge.length === 2 ? [edge.map(p => p.join(':')).sort().join('/')] : [];
  }).sort();
  for (const model of [narrow, wide, max]) {
    assert.equal(model.shoulders.length, spans);
    assert(model.shoulders.every(([a, b, c, d]) => a[1] === 1 && b[1] === 1
      && c[1] > 0 && c[1] < 1 && d[1] > 0 && d[1] < 1));
    assert.deepEqual(model.strips, sharp.strips);
    assert.deepEqual(footEdges(model), footEdges(sharp));
    assertContinuous(model);
  }
  const gap = ([a, , , d]) => Math.hypot(...a.map((value, i) => value - d[i]));
  assert(wide.shoulders.every((panel, i) => gap(panel) > gap(narrow.shoulders[i])));
  assert(max.shoulders.some((panel, i) => gap(panel) > gap(wide.shoulders[i])));
});

test('paired stations preserve the surface in a one-cell channel', () => {
  const h = Uint32Array.from(grid.cells, ({ center: [x, z] }) =>
    Number(Math.hypot(x, z) < 6 && Math.abs(x) > 0.65));
  const baseline = faces(terrainSurface(grid, h, { smooth: true }));
  const trial = terrainSurface(grid, h, { smooth: true, strip: true });
  const channel = ({ owner }) => {
    const [x, z] = grid.cells[owner].center;
    return Math.abs(x) <= 0.65 && Math.abs(z) <= 3;
  };
  const after = faces(trial).filter(channel), before = baseline.filter(channel);
  assert.deepEqual(after.filter(f => f.bank), before.filter(f => f.bank));
  for (const [id, { center: [x, z] }] of grid.cells.entries()) {
    if (Math.abs(x) > 0.65 || Math.abs(z) > 3) continue;
    const floor = mesh => mesh.filter(f => f.owner === id && !f.bank).reduce((sum, f) => sum + area(f), 0);
    assert(Math.abs(floor(after) - floor(before)) < 1e-8);
  }
  assertContinuous(trial);
});

test('bottom bevel widens one strip at the base without moving the top bevel', () => {
  const heights = cliffExample(grid);
  const mesh = (footBevel, bevel = 0.24) =>
    terrainSurface(grid, heights, { smooth: true, strip: true, bevel, footBevel });
  const topOnly = mesh(0), narrow = mesh(0.08), wide = mesh(0.24), max = mesh(0.5, 0.5);
  const bottomOnly = mesh(0.24, 0);
  const count = topOnly.strips.reduce((sum, loop) => sum + loop.length, 0);
  const width = model => model.toes.reduce((sum, band) => sum + band.reduce((total, a, i) => {
    const b = band[(i + 1) % band.length];
    return total + ((a[1] > 0) !== (b[1] > 0) ? Math.hypot(...a.map((value, j) => value - b[j])) : 0);
  }, 0), 0);
  assert.equal(topOnly.toes.length, 0);
  assert.equal(bottomOnly.shoulders.length, 0);
  assert(width(wide) > width(narrow));
  assert(width(max) > width(wide));
  for (const model of [narrow, wide, max, bottomOnly]) {
    assert.equal(model.toes.length, count);
    const joins = new Map();
    for (const [a, b, c, d] of model.toes) {
      assert(a[1] > 0 && a[1] <= 0.5 && b[1] > 0 && b[1] <= 0.5 && c[1] === 0 && d[1] === 0);
      for (const [wall, floor] of [[a, d], [b, c]]) {
        const join = `${wall.join(':')}/${floor.join(':')}`;
        joins.set(join, (joins.get(join) ?? 0) + 1);
      }
    }
    assert.equal(joins.size, count);
    assert([...joins.values()].every(n => n === 2), 'Every strip station must join its neighbors without a collapsed face');
    assert.deepEqual(model.slopes, topOnly.slopes);
    assertContinuous(model);
  }
  assert.deepEqual(wide.shoulders, topOnly.shoulders);
  assert.deepEqual(max.shoulders, mesh(0, 0.5).shoulders);
  assert.deepEqual(faces(wide).filter(f => f.top), faces(topOnly).filter(f => f.top));
});

test('the bevel leaves a flat lane through opposing banks and only refits the local floor', () => {
  const h = Uint32Array.from(grid.cells, ({ center: [x, z] }) =>
    Number(Math.hypot(x, z) < 6 && Math.abs(x) > 0.65));
  const options = { smooth: true, strip: true, bevel: 0.24 };
  const original = terrainSurface(grid, h, options);
  const result = terrainSurface(grid, h, { ...options, footBevel: 0.5, crestSegments: 3, footSegments: 3 });
  const a = faces(original), b = faces(result);
  const farFloor = face => !face.bank && !face.top && face.points.every(p => Math.hypot(p[0], p[2]) > 9);
  assert.deepEqual(a.filter(farFloor), b.filter(farFloor));
  const floor = b.filter(f => !f.bank && !f.top && f.points.some(p => Math.abs(p[0]) < 1.5));
  let previous;
  for (let z = -3; z <= 3; z += 0.12) {
    const crossings = result.toes.flatMap(([, , a, b]) => {
      if ((a[2] > z) === (b[2] > z)) return [];
      return [a[0] + (b[0] - a[0]) * (z - a[2]) / (b[2] - a[2])];
    }).sort((a, b) => a - b);
    assert.equal(crossings.length, 4);
    const [, left, right] = crossings;
    assert(right - left > 0.24, `The flat lane pinched at z=${z}`);
    for (const t of [0.2, 0.5, 0.8]) {
      assert(floor.some(f => contains(f, [left + t * (right - left), z])));
    }
    if (previous) assert(previous[0] < right && left < previous[1], 'Successive lane sections must overlap');
    previous = [left, right];
  }
  assert.equal(result.toes.length, result.strips.reduce((sum, loop) => sum + loop.length, 0));
  assertContinuous(result);
});

test('one or two added rows bend each bevel independently without shifting either rim', () => {
  const h = cliffExample(grid);
  const mesh = (crestSegments, footSegments) => terrainSurface(grid, h, {
    smooth: true, strip: true, bevel: 0.24, footBevel: 0.24, crestSegments, footSegments,
  });
  const chamfer = mesh(1, 1);
  const top = mesh(2, 1), bottom = mesh(1, 2), both = mesh(3, 3);
  const vertices = model => new Set(faces(model).flatMap(({ points }) => points.map(p => p.join(':'))));
  const original = vertices(chamfer);
  for (const [model, side, count] of [
    [top, 'shoulders', 2], [bottom, 'toes', 2], [both, 'shoulders', 3], [both, 'toes', 3],
  ]) {
    const points = vertices(model);
    for (const [a, , , d] of model[side]) {
      const [flat, wall] = side === 'shoulders' ? [a, d] : [d, a];
      assert(points.has(flat.join(':')) && points.has(wall.join(':')));
      for (let i = 1; i < count; i++) {
        const t = i / count;
        const p = flat.map((value, j) => value + (wall[j] - value) * t);
        const chord = p.join(':');
        p[1] = flat[1] + (wall[1] - flat[1]) * t * t;
        assert(points.has(p.join(':')), 'The added row must follow the curved profile');
        assert(!original.has(p.join(':')) && !points.has(chord), 'Do not merely subdivide the straight chamfer');
      }
    }
    assert.deepEqual(model[side], chamfer[side]);
  }
  const meshFaces = faces(chamfer);
  assert.deepEqual(faces(top).filter(f => f.points.every(p => p[1] < 0.5)),
    meshFaces.filter(f => f.points.every(p => p[1] < 0.5)));
  assert.deepEqual(faces(bottom).filter(f => f.points.every(p => p[1] > 0.5)),
    meshFaces.filter(f => f.points.every(p => p[1] > 0.5)));
  for (const model of [top, bottom, both]) {
    assert(model.owners.length > chamfer.owners.length);
    assertContinuous(model);
  }
});
