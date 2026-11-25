import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brushRadii, makeBrush, makeGrid, sculpt, terrainSurface } from './terrain.js';

const grid = makeGrid();
const center = grid.cells.map(({ corners }, id) => {
  const [x, z] = corners.reduce(([a, b], v) => [a + grid.vertices[v][0] / 4, b + grid.vertices[v][1] / 4], [0, 0]);
  return { id, distance: Math.hypot(x, z) };
}).filter(({ id }) => grid.cells[id].corners.every(v => grid.incident[v].size >= 4))
  .sort((a, b) => a.distance - b.distance)[0].id;
const seam = grid.edges.find(e => e.left === center && e.right !== -1);
const seamSlope = mesh => mesh.slopes.filter(s => s.a === seam.a && s.b === seam.b);
const faces = mesh => mesh.owners.map((owner, i) => ({
  owner, bank: mesh.banks[i], shade: mesh.shade[i],
  points: [0, 3, 6].map(offset => mesh.positions.slice(i * 9 + offset, i * 9 + offset + 3)),
}));
const edgeKey = (a, b) => [a.join(':'), b.join(':')].sort().join('|');
const projectedArea = ([[ax, , az], [bx, , bz], [cx, , cz]]) =>
  ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / -2;
const area = mesh => mesh.reduce((sum, { points }) => sum + projectedArea(points), 0);
const within = ([x, z], [a, b], [c, d]) => {
  const scale = (c - a) ** 2 + (d - b) ** 2;
  const dot = (x - a) * (c - a) + (z - b) * (d - b);
  return Math.abs((x - a) * (d - b) - (z - b) * (c - a)) < 1e-8 &&
    dot >= -1e-8 && dot <= scale + 1e-8;
};

test('one continuous flat plane has convex quads, shared edges, and no patch groups', () => {
  const { vertices, cells } = grid;
  assert(cells.every(cell => !('patch' in cell)));
  assert(grid.edges.every(edge => !('border' in edge)));
  for (const { corners } of cells) {
    for (let i = 0; i < 4; i++) {
      const [[x, z], [a, b], [c, d]] = [0, 1, 2].map(n => vertices[corners[(i + n) % 4]]);
      assert((a - x) * (d - b) - (b - z) * (c - a) > 0);
    }
  }
  for (const { a, b, left, right } of grid.edges.filter(e => e.right !== -1)) {
    const from = cells[left].corners;
    const to = cells[right].corners;
    assert.equal(from[(from.indexOf(a) + 1) % 4], b);
    assert.equal(to[(to.indexOf(b) + 1) % 4], a);
  }
  const mesh = terrainSurface(grid, new Uint32Array(cells.length));
  assert.equal(mesh.slopes.length, 0);
  assert.equal(mesh.owners.length, cells.length * 2);
  assert(!mesh.banks.some(Boolean));
  const original = new Set(vertices.map(([x, z]) => `${x}:${z}`));
  assert(faces(mesh).some(({ points }) => points.some(([x, , z]) => !original.has(`${x}:${z}`))));
  assert(faces(mesh).every(({ points }) => projectedArea(points) > 0));
  assertConnected(faces(mesh));
});

test('raised tops stay flat and banks follow the retained part of each exposed edge', () => {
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
  assert(area(tops) > originalArea * 0.80 && area(tops) < originalArea, 'the wider bevels retain most of the flat top');
  const flat = terrainSurface(grid, new Uint32Array(grid.cells.length));
  const edgeIndex = flat.lineOwners.findIndex(([a, b]) => a === seam.left && b === seam.right);
  const [x, , z, u, , w] = flat.lines.slice(edgeIndex * 6, edgeIndex * 6 + 6);
  const a = [x, z], b = [u, w];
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
  assert(crestLength >= seamLength * 0.32 && crestLength < seamLength);
  assertConnected(triangles);
  sculpt(h, [seam.left], 1);
  assert.deepEqual(terrainSurface(grid, h), mesh);
  sculpt(h, [seam.left, seam.right], 1);
  assert.equal(h[seam.left], 1);
  assert.equal(h[seam.right], 1);
  assert.equal(seamSlope(terrainSurface(grid, h)).length, 0);
});

test('clipped top corners create broad four-sided bank faces with shared wire edges', () => {
  const high = center;
  const h = Uint32Array.from(grid.cells, (_, id) => Number(id === high));
  const model = terrainSurface(grid, h);
  const mesh = faces(model);
  const corners = grid.cells[high].corners;
  const bankFaces = mesh.filter(({ bank }) => bank);
  const crestLengths = [];
  assert.equal(bankFaces.length, (model.slopes.length + corners.length) * 2);
  for (let i = 0; i < bankFaces.length; i += 2) {
    const [a, b] = bankFaces.slice(i, i + 2);
    const quad = [...new Set([...a.points, ...b.points].map(p => p.join(':')))];
    assert.equal(quad.length, 4);
    assert.equal(quad.filter(p => p.split(':')[1] === '1').length, 2, 'each quad has a real crest edge');
    assert.equal(a.shade, b.shade, 'the quad has one flat shade');
    const [[x, , z], [u, , w]] = quad.filter(p => p.split(':')[1] === '1').map(p => p.split(':').map(Number));
    crestLengths.push(Math.hypot(x - u, z - w));
  }
  assert(Math.min(...crestLengths) >= 0.50 * Math.max(...crestLengths), 'bevels do not bunch up between long crest edges');
  assert(!bankFaces.some(({ points }) => points.some(([x, y, z]) =>
    y && corners.some(id => x === grid.vertices[id][0] && z === grid.vertices[id][1]))));

  const shared = new Map(), wire = new Set();
  for (const { points, bank } of mesh) for (let i = 0; i < 3; i++) {
    const key = edgeKey(points[i], points[(i + 1) % 3]);
    shared.set(key, [...(shared.get(key) ?? []), bank]);
  }
  model.lineOwners.forEach(([owner, other], i) => {
    if (other !== -1) return;
    const [a, b] = [i * 6, i * 6 + 3].map(offset => model.lines.slice(offset, offset + 3));
    if (a[1] !== 0.018 || b[1] !== 0.018) return;
    a[1] = b[1] = 0;
    wire.add(edgeKey(a, b));
  });
  const base = [...shared].filter(([, uses]) => uses.length === 2 && uses[0] !== uses[1]);
  const floorEdges = base.map(([key]) => key).filter(key => key.split('|').every(p => +p.split(':')[1] === 0));
  assert.equal(floorEdges.length, model.slopes.length + corners.length);
  assert(floorEdges.every(key => wire.has(key)), 'every bank-to-floor edge is on the wireframe');
  assertConnected(mesh);
});

test('raised tops have only their footprint boundary on the wireframe, without an inset row', () => {
  const high = center;
  const model = terrainSurface(grid, Uint32Array.from(grid.cells, (_, id) => Number(id === high)));
  const mesh = faces(model), wire = new Set();
  for (let i = 0; i < model.lines.length; i += 6) {
    const [a, b] = [i, i + 3].map(offset => model.lines.slice(offset, offset + 3));
    if (a[1] !== 1.018 || b[1] !== 1.018) continue;
    a[1] = b[1] = 1;
    wire.add(edgeKey(a, b));
  }
  const top = mesh.filter(({ owner }) => owner === high), edges = new Map();
  for (const { points } of top) for (let i = 0; i < 3; i++) {
    const edge = edgeKey(points[i], points[(i + 1) % 3]);
    edges.set(edge, (edges.get(edge) ?? 0) + 1);
  }
  const boundary = [...edges].filter(([, count]) => count === 1).map(([edge]) => edge);
  assert.equal(boundary.length, 8, 'the four corners keep their bevel cuts');
  assert.equal(top.length, boundary.length - 2, 'the top has no interior vertices');
  assert.deepEqual(wire, new Set(boundary), 'the inset ring and spokes are absent');
});

test('the cliff crests and blue floor feet keep comparable widths along a sculpted bend', () => {
  const raised = new Set(makeBrush(grid)(center, 4));
  const heights = Uint32Array.from(grid.cells, (_, id) => Number(raised.has(id)));
  const crest = [], feet = [];
  for (const { bank, points } of faces(terrainSurface(grid, heights))) {
    if (!bank) continue;
    const high = points.filter(([, y]) => y === 1);
    const [[a, , b], [c, , d]] = high.length === 2 ? high : points.filter(([, y]) => y === 0);
    (high.length === 2 ? crest : feet).push(Math.hypot(a - c, b - d));
  }
  assert.equal(crest.length, feet.length);
  assert(Math.min(...crest) > Math.max(...crest) * 0.36, 'the narrowest crest is no longer pinched');
  assert(Math.min(...feet) > Math.max(...feet) * 0.29, 'spacing carries through to the blue floor');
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
  const cell = center;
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

test('diagonally raised tiles leave a continuous blue passage with width through the old corner', () => {
  const vertex = grid.cells[center].corners
    .find(v => grid.incident[v].size === 4);
  const [a, ...rest] = grid.incident[vertex];
  const b = rest.find(id => grid.cells[id].corners.filter(v => grid.cells[a].corners.includes(v)).length === 1);
  const low = rest.filter(id => id !== b);
  const h = Uint32Array.from(grid.cells, (_, id) => Number(id === a || id === b));
  const mesh = faces(terrainSurface(grid, h));
  const [x, z] = grid.vertices[vertex];
  const floor = mesh.filter(({ points }) => points.every(([, y]) => y === 0)).filter(({ points }) =>
    points.some(([u, , w]) => Math.hypot(u - x, w - z) < 2));
  const onFloor = (u, w) => floor.some(({ points }) => points.every(([px, , pz], i) => {
    const [qx, , qz] = points[(i + 1) % points.length];
    return (qx - px) * (w - pz) - (qz - pz) * (u - px) <= 1e-8;
  }));
  for (const id of low) {
    const ring = grid.cells[id].corners.map(v => grid.vertices[v]);
    const [u, w] = ring.reduce(([p, q], [r, s]) => [p + r / 4, q + s / 4], [0, 0]);
    const length = Math.hypot(u - x, w - z);
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      for (const offset of [-0.025, 0, 0.025]) {
        assert(onFloor(x + t * (u - x) - offset * (w - z) / length,
          z + t * (w - z) + offset * (u - x) / length), 'a 0.05-unit strip stays flat from corner to tile center');
      }
    }
  }
  assert(mesh.every(({ owner }) => owner >= 0 && owner < grid.cells.length));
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
