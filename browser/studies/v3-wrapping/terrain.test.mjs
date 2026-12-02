import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brushRadii, makeBrush, makeGrid, sculpt, terrainSurface } from './terrain.js';

const grid = makeGrid();
const seam = grid.edges.find(e => e.border && e.right !== -1);
const seamSlope = mesh => mesh.slopes.filter(s => s.a === seam.a && s.b === seam.b);
const faces = mesh => mesh.owners.map((owner, i) => ({
  owner, bank: mesh.banks[i],
  points: [0, 3, 6].map(offset => mesh.positions.slice(i * 9 + offset, i * 9 + offset + 3)),
}));
const projectedArea = ([[ax, , az], [bx, , bz], [cx, , cz]]) =>
  ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / -2;
const area = mesh => mesh.reduce((sum, { points }) => sum + projectedArea(points), 0);
const within = ([x, z], [a, b], [c, d]) => {
  const scale = (c - a) ** 2 + (d - b) ** 2;
  const dot = (x - a) * (c - a) + (z - b) * (d - b);
  return Math.abs((x - a) * (d - b) - (z - b) * (c - a)) < 1e-8 &&
    dot >= -1e-8 && dot <= scale + 1e-8;
};

test('flat connected field has convex quads, matching seam edges, and no banks', () => {
  const { vertices, cells } = grid;
  assert.equal(new Set(cells.map(cell => cell.patch)).size, 19);
  for (const { corners } of cells) {
    for (let i = 0; i < 4; i++) {
      const [[x, z], [a, b], [c, d]] = [0, 1, 2].map(n => vertices[corners[(i + n) % 4]]);
      assert((a - x) * (d - b) - (b - z) * (c - a) > 0);
    }
  }
  for (const { a, b, left, right } of grid.edges.filter(e => e.border && e.right !== -1)) {
    const from = cells[left].corners;
    const to = cells[right].corners;
    assert.equal(from[(from.indexOf(a) + 1) % 4], b);
    assert.equal(to[(to.indexOf(b) + 1) % 4], a);
  }
  const mesh = terrainSurface(grid, new Uint32Array(cells.length));
  assert.equal(mesh.slopes.length, 0);
  assert.equal(mesh.owners.length, cells.length * 2);
  assert(!mesh.banks.some(Boolean));
});

test('raised tiles keep their full tops and banks extend into the lower neighbor', () => {
  const h = new Uint32Array(grid.cells.length);
  sculpt(h, [seam.left, seam.left], 1);
  const mesh = terrainSurface(grid, h);
  assert.deepEqual(seamSlope(mesh), [{ a: seam.a, b: seam.b, high: seam.left, low: seam.right }]);
  const triangles = faces(mesh);
  const tops = triangles.filter(face => face.owner === seam.left);
  assert(tops.every(face => !face.bank && face.points.every(([, y]) => y === 1)));
  const original = grid.cells[seam.left].corners.map(id => grid.vertices[id]);
  const ring = original.map(([x, z]) => [x, 1, z]);
  const originalArea = projectedArea([ring[0], ring[2], ring[1]]) + projectedArea([ring[0], ring[3], ring[2]]);
  assert(Math.abs(area(tops) - originalArea) < 1e-8);
  const topVertices = new Set(tops.flatMap(({ points }) => points.map(p => p.join(':'))));
  assert(ring.every(p => topVertices.has(p.join(':'))));
  const [a, b] = [grid.vertices[seam.a], grid.vertices[seam.b]];
  const seamLength = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let crestLength = 0;
  for (const { owner, bank, points } of triangles) {
    if (owner !== seam.right || !bank) continue;
    for (let i = 0; i < 3; i++) {
      const [x, y, z] = points[i], [u, v, w] = points[(i + 1) % 3];
      if (y === 1 && v === 1 && within([x, z], a, b) && within([u, w], a, b))
        crestLength += Math.hypot(x - u, z - w);
    }
  }
  assert(Math.abs(crestLength - seamLength) < 1e-8);
  assertConnected(triangles);
  sculpt(h, [seam.left], 1);
  assert.deepEqual(terrainSurface(grid, h), mesh);
  sculpt(h, [seam.left, seam.right], 1);
  assert.equal(h[seam.left], 1);
  assert.equal(h[seam.right], 1);
  assert.equal(seamSlope(terrainSurface(grid, h)).length, 0);
});

test('one continuous sloping bank crosses blue tile seams around a raised corner', () => {
  const high = grid.cells.findIndex(({ patch }) => patch === '0:0');
  const h = Uint32Array.from(grid.cells, (_, id) => Number(id === high));
  const model = terrainSurface(grid, h);
  const corners = new Set(grid.cells[high].corners);
  const cornerSeams = grid.edges.filter(({ a, b, left, right }) => right >= 0 &&
    left !== high && right !== high && corners.has(a) !== corners.has(b));
  assert(cornerSeams.length > 0);
  for (const { left, right } of cornerSeams) {
    const samples = model.lineOwners.flatMap(([l, r], i) => l === left && r === right ?
      [model.lines[i * 6 + 1], model.lines[i * 6 + 4]] : []);
    assert(samples.includes(0.018), 'corner bank must reach the blue floor');
    assert(new Set(samples.filter(y => y > 0.018 && y < 1.018)).size >= 2,
      'bank must continue through the seam across several sloping segments');
  }
  assertConnected(faces(model));
});

test('subtract restores the blue base without underflow or leftover banks', () => {
  const heights = new Uint32Array(grid.cells.length);
  const flat = terrainSurface(grid, heights);
  sculpt(heights, [seam.left, seam.right], 1);
  sculpt(heights, [seam.left, seam.left, -1], 0);
  assert.deepEqual(seamSlope(terrainSurface(grid, heights)), [
    { a: seam.a, b: seam.b, high: seam.right, low: seam.left },
  ]);
  sculpt(heights, [seam.right], 0);
  assert.deepEqual(terrainSurface(grid, heights), flat);
});

test('opposing banks leave a flat channel, and shared corners meet without gaps', () => {
  const cell = grid.cells.findIndex(({ patch }) => patch === '0:0');
  const corners = grid.cells[cell].corners;
  const opposite = [0, 2].map(i => {
    const a = corners[i], b = corners[i + 1];
    const edge = grid.edges.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    return edge.left === cell ? edge.right : edge.left;
  });
  const h = new Uint32Array(grid.cells.length);
  for (const id of opposite) h[id] = 1;
  const model = terrainSurface(grid, h);
  const mesh = faces(model);
  const channel = mesh.filter(face => face.owner === cell);
  const fullArea = area(channel);
  const floorArea = area(channel.filter(({ points }) => points.every(([, y]) => y === 0)));
  assert.equal(model.slopes.filter(({ low }) => low === cell).length, 2);
  assert(floorArea / fullArea >= 0.30, `flat channel area: ${floorArea / fullArea}`);
  assert(mesh.every(({ points }) => projectedArea(points) > 0), 'interior terrain faces must point up');
  assertConnected(mesh);
});

test('mixed elevations close the terrain down to ground along the cropped perimeter', () => {
  const heights = Uint32Array.from(grid.cells, (_, id) => Number(id % 5 < 2));
  assertConnected(faces(terrainSurface(grid, heights)));
});

function assertConnected(mesh) {
  const edgeUses = new Map();
  for (const { points } of mesh) {
    for (let i = 0; i < 3; i++) {
      const a = points[i].join(':'), b = points[(i + 1) % 3].join(':');
      const key = [a, b].sort().join('|');
      const uses = edgeUses.get(key) ?? [];
      uses.push(a);
      edgeUses.set(key, uses);
    }
  }
  const perimeter = grid.edges.filter(e => e.right < 0).map(({ a, b }) => [grid.vertices[a], grid.vertices[b]]);
  for (const [edge, uses] of edgeUses) {
    if (uses.length === 2) {
      assert.notEqual(uses[0], uses[1]);
      continue;
    }
    const ends = edge.split('|').map(p => p.split(':').map(Number));
    assert(uses.length === 1 && ends.every(([, y]) => y === 0) &&
      perimeter.some(([a, b]) => ends.every(([x, , z]) => within([x, z], a, b))), `open interior mesh edge ${edge}`);
  }
}

test('the four brush radii include exactly the polygon centers within range', () => {
  const brush = makeBrush(grid);
  const center = id => grid.cells[id].corners.reduce(([x, z], vertex) => {
    const [a, b] = grid.vertices[vertex];
    return [x + a / 4, z + b / 4];
  }, [0, 0]);
  const [x, z] = center(seam.left);
  const sizes = [];
  for (const radius of brushRadii) {
    const footprint = brush(seam.left, radius);
    assert.deepEqual(footprint, grid.cells.flatMap((_, id) => {
      const [a, b] = center(id);
      return Math.hypot(a - x, b - z) <= radius ? [id] : [];
    }));
    assert.deepEqual(brush(seam.left, radius, true), [seam.left]);
    sizes.push(footprint.length);
  }
  assert(sizes.every((size, i) => !i || size > sizes[i - 1]));
  assert(brush(seam.left, 4).includes(seam.right));
});
