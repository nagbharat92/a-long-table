import assert from 'node:assert/strict';
import test from 'node:test';
import { sculptFootprint, sculptSurface } from './sculpt-levels.js';
import { cliffExample, makeBrush, makeGrid } from './terrain.js';

const grid = makeGrid();
const nearest = (x, z) => grid.cells.reduce((best, { center: [u, v] }, id) => {
  const distance = Math.hypot(u - x, v - z);
  return distance < best.distance ? { id, distance } : best;
}, { distance: Infinity }).id;
const triangles = model => model.owners.map((owner, i) => ({ owner, bank: model.banks[i],
  points: [0, 3, 6].map(k => model.positions.slice(i * 9 + k, i * 9 + k + 3)) }));
const cross = (a, b, c) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);

function audit(model) {
  const edges = new Map(), backfaces = [];
  let coverage = 0;
  for (const { points } of triangles(model)) {
    const ring = points.map(p => p.map(Math.fround));
    const area = cross(...ring);
    if (area > 1e-8) backfaces.push(JSON.stringify(ring));
    coverage -= area;
    ring.forEach((point, i) => {
      const a = point.join(':'), b = ring[(i + 1) % 3].join(':');
      const key = [a, b].sort().join('/');
      const directions = edges.get(key) ?? [];
      directions.push(a < b);
      edges.set(key, directions);
    });
  }
  const boundary = [];
  for (const [key, directions] of edges) {
    if (directions.length === 1) boundary.push(key);
    else assert(directions.length === 2 && directions[0] !== directions[1], 'each interior edge must weld');
  }
  return { coverage, backfaces, boundary };
}

test('half plateau joins leave the Float32 canvas boundary and projected coverage unchanged', () => {
  const options = { smooth: true, bevel: 0.24, segments: 2 };
  const heights = Float32Array.from(cliffExample(grid));
  const base = audit(sculptSurface(grid, heights, options));
  const pick = makeBrush(grid);
  for (const [x, z] of [[-13, -8], [-5, 0]]) {
    for (const cell of pick(nearest(x, z), 2)) heights[cell] += 0.5;
  }
  const mesh = sculptSurface(grid, heights, options);
  assert(mesh);
  const next = audit(mesh);
  assert.deepEqual(next.boundary.sort(), base.boundary.sort());
  assert.deepEqual(next.backfaces, base.backfaces);
  assert(Math.abs(next.coverage - base.coverage) < 1e-4);
  for (const { owner, bank, points } of triangles(mesh)) {
    if (!bank) assert(points.every(p => p[1] === heights[owner]), 'flat face ownership follows its layer');
  }
});

test('half footprints allow valid cells within height limits', () => {
  const heights = Float32Array.from(cliffExample(grid));
  const near = nearest(1, 0), blocked = nearest(2, 0);
  assert.equal(heights[near], 1);
  assert.deepEqual(sculptFootprint(grid, heights, near, [near], 0.5), [near]);
  assert.deepEqual(sculptFootprint(grid, heights, blocked, [blocked], 0.5), [blocked]);
  const clear = nearest(-5, 0), cells = makeBrush(grid)(clear, 2);
  assert.deepEqual(sculptFootprint(grid, heights, clear, cells, 0.5), cells);
});

test('a second radius-two plateau raise keeps the first half bank and allows the offshore raise', () => {
  const heights = Float32Array.from(cliffExample(grid));
  const options = { smooth: true, bevel: 0.24 };
  const brush = makeBrush(grid);
  let existing = new Set();
  for (const [x, z] of [[-5, 0], [-8, -4], [-13, -8]]) {
    const id = nearest(x, z), footprint = brush(id, 2);
    assert.deepEqual(sculptFootprint(grid, heights, id, footprint, 0.5, options), footprint);
    for (const cell of footprint) heights[cell] += 0.5;
    const mesh = sculptSurface(grid, heights, options);
    assert(mesh);
    const banks = new Set(triangles(mesh).flatMap(({ bank, points }) =>
      bank && points.some(p => p[1] > 1) ? [JSON.stringify(points)] : []));
    assert(banks.size > existing.size || z === -8);
    for (const panel of existing) assert(banks.has(panel), 'a detached raise must not refit the earlier profile');
    existing = banks;
  }
});
