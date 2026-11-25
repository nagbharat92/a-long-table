import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brushRadii, makeBrush, makeGrid, sculpt, terrainSurface } from './terrain.js';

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

test('brush radii stay in world units and Alt selects one hex', () => {
  const brush = makeBrush(grid);
  const [x, z] = grid.cells[center].center;
  for (const radius of brushRadii) {
    assert.deepEqual(brush(center, radius), grid.cells.flatMap(({ center: [a, b] }, id) =>
      Math.hypot(a - x, b - z) <= radius ? [id] : []));
    assert.deepEqual(brush(center, radius, true), [center]);
  }
});
