import assert from 'node:assert/strict';
import test from 'node:test';
import { sculptFootprint, sculptSurface } from './sculpt-levels.js';
import { cliffExample, makeBrush, makeGrid, terrainSurface } from './terrain.js';

const grid = makeGrid();
const brush = makeBrush(grid);
const nearest = (x, z) => grid.cells.reduce((best, { center: [u, v] }, id) => {
  const distance = Math.hypot(x - u, z - v);
  return distance < best.distance ? { id, distance } : best;
}, { distance: Infinity }).id;
const initial = () => Float32Array.from(cliffExample(grid));
const options = { smooth: true, bevel: 0.24 };
const approved = (mask, segments = 0) => terrainSurface(grid, mask, { ...options, strip: true, footBevel: options.bevel,
  crestSegments: segments + 1, footSegments: segments + 1 });
const banks = model => model.owners.flatMap((_, i) => model.banks[i] ?
  [[0, 3, 6].map(k => model.positions.slice(i * 9 + k, i * 9 + k + 3))] : []);
const guides = model => model.lineOwners.map((_, i) => model.lines.slice(i * 6, i * 6 + 6));
const panelKeys = panels => panels.map(points => JSON.stringify(points)).sort();

test('one-unit steps keep the approved mesh at zero, one or two added segments', () => {
  const heights = initial();
  assert.deepEqual(sculptSurface(grid, heights, options), approved(heights));
  for (const segments of [1, 2]) {
    assert.deepEqual(sculptSurface(grid, heights, { ...options, segments }), approved(heights, segments));
  }
});

test('a half raise on the blank canvas changes only the height of the one-unit mesh', () => {
  const anchor = nearest(0, 0), cells = new Set(brush(anchor, 2));
  const heights = Float32Array.from(grid.cells, (_, id) => cells.has(id) ? 0.5 : 0);
  const full = approved(Uint8Array.from(heights, y => Number(y > 0)));
  const half = sculptSurface(grid, heights, options);
  assert.deepEqual(half.positions, full.positions.map((p, i) => i % 3 === 1 ? p / 2 : p));
  assert.deepEqual(half.lineOwners, full.lineOwners);
  assert.deepEqual(half.banks, full.banks);
});

test('radius-two half raises use the same bank faces with only Y changing on water and on land', () => {
  const heights = initial();
  const before = sculptSurface(grid, heights, options);
  for (const [x, z, y] of [[-13, -8, 0], [-5, 0, 1]]) {
    const anchor = nearest(x, z);
    const cells = sculptFootprint(grid, heights, anchor, brush(anchor, 2), 0.5);
    assert(cells.length > 1);
    const mask = new Uint8Array(heights.length);
    for (const id of cells) { mask[id] = 1; heights[id] += 0.5; }
    const expect = banks(approved(mask)).map(panel => panel.map(([x, h, z]) => [x, y + h / 2, z]));
    const after = sculptSurface(grid, heights, options);
    assert(after);
    const newFaces = new Set(panelKeys(banks(after)));
    assert(expect.length > 100 && panelKeys(expect).every(k => newFaces.has(k)));
    assert(panelKeys(banks(before)).every(k => newFaces.has(k)), 'no original cliff panel may move');
    assert.deepEqual(guides(after).filter(([x, , , u]) => x >= 5 && u >= 5),
      guides(before).filter(([x, , , u]) => x >= 5 && u >= 5), 'the detached island guides must not change');
  }
});

test('a half raise allows a mixed brush, adjoining rim, existing half raise and downward step within limits', () => {
  const heights = initial();
  const anchor = nearest(-5, 0);
  const coast = grid.edges.find(({ left, right }) => right >= 0 && heights[left] !== heights[right]);
  const across = id => id === coast.left ? coast.right : coast.left;
  for (const id of [coast.left, coast.right]) {
    assert.deepEqual(sculptFootprint(grid, heights, id, [id], 0.5), [id]);
    assert.deepEqual(sculptFootprint(grid, heights, id, [id, across(id)], 0.5), [id, across(id)]);
    assert.deepEqual(sculptFootprint(grid, heights, id, [id], -0.5), [id]);
  }
  heights[anchor] += 0.5;
  assert.deepEqual(sculptFootprint(grid, heights, anchor, [anchor], 0.5), []);
  const neighbor = grid.cells[anchor].edges.map(({ left, right }) => left === anchor ? right : left)[0];
  assert.deepEqual(sculptFootprint(grid, heights, neighbor, [neighbor], 0.5), [neighbor]);
});

test('flat edit edges join the foot of a plateau raise as real mesh edges', () => {
  const heights = initial(), id = nearest(-5, 0);
  const ground = new Float32Array(heights.length);
  for (const cell of brush(id, 2)) {
    heights[cell] += 0.5;
    ground[cell] = 0.5;
  }
  const rimConnections = (model, plane) => {
    const rim = new Set(), flat = new Set(), connections = new Set();
    const vertex = ([x, , z]) => `${x}:${z}`;
    const edge = (a, b) => [a, b].sort().join('/');
    model.banks.forEach((bank, i) => {
      const points = [0, 3, 6].map(k => model.positions.slice(i * 9 + k, i * 9 + k + 3));
      const atPlane = points.filter(p => p[1] === plane).map(vertex);
      if (bank && atPlane.length === 2 && points.some(p => p[1] > plane)) {
        atPlane.forEach(p => rim.add(p));
      } else if (!bank && atPlane.length === 3) {
        atPlane.forEach((p, j) => flat.add(edge(p, atPlane[(j + 1) % 3])));
      }
    });
    for (const [x, y, z, u, v, w] of guides(model)) {
      if (y !== plane + 0.018 || v !== y) continue;
      const a = vertex([x, y, z]), b = vertex([u, v, w]);
      if (rim.has(a) === rim.has(b)) continue;
      assert(flat.has(edge(a, b)), 'a toe guide must follow a real flat face edge');
      connections.add(rim.has(a) ? a : b);
    }
    return connections.size;
  };
  const standalone = rimConnections(sculptSurface(grid, ground, options), 0);
  assert(standalone >= 10);
  assert(rimConnections(sculptSurface(grid, heights, options), 1) >= standalone / 2,
    'the receiving plateau must not lose its grid around the new foot');
});
