import { describe, expect, it } from 'vitest';
import { fixtureCells, fixtures } from '../src/geometry-lab/fixtures';
import {
  addressId, anchor, arrangements, arrangementWater, buildElevatedArrangement, buildFlatArrangement, buildIsolatedColumn,
  buildPrimitive, buildScene, center, connected, edges, inverse, isolatedTileFaces,
  neighbor, orthographicProjection, project, ring, toRendererAxes, validateScene,
  CAMERA_ELEVATION_DEGREES, CAMERA_YAW_DEGREES, CHARACTER_HEIGHT, ELEVATION_STEP, FOUNDATION_LEVEL, HEX_RADIUS,
  SEA_LEVEL, SQUARE_SIDE, TILE_AREA, TOLERANCE, type Cell, type Face, type Point, type Vertex,
} from '../src/geometry-lab/geometry';

const origin = { i: 0, j: 0 };
const cell = (i: number, j: number, level = 0): Cell => ({ address: { i, j }, level, material: 'clay' });
const signedArea = (points: readonly Point[]) => points.reduce((sum, p, k) => {
  const q = points[(k + 1) % points.length];
  return sum + (p.x * q.y - q.x * p.y) / 2;
}, 0);
const withinTolerance = (a: Point, b: Point) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(TOLERANCE);
const zBounds = ({ vertices }: Face) => [Math.min(...vertices.map(p => p.z)), Math.max(...vertices.map(p => p.z))];

// Two convex footprints do not overlap if one footprint's edge separates their interiors.
function separated(a: readonly Point[], b: readonly Point[]): boolean {
  return a.some((start, i) => {
    const end = a[(i + 1) % a.length];
    return b.every(p => (end.x - start.x) * (p.y - start.y) - (end.y - start.y) * (p.x - start.x) <= TOLERANCE);
  });
}

describe('canonical camera', () => {
  it('uses the same projection formula for experimental angles and the canonical reset', () => {
    const vertex = { x: 2, y: 1, z: -0.75 };
    const experiment = orthographicProjection(90, 30);
    withinTolerance(experiment.project(vertex), { x: -1, y: 1 + .75 * Math.cos(Math.PI / 6) });
    withinTolerance(experiment.inverse(experiment.project(vertex), vertex.z), vertex);
    expect(orthographicProjection(45, 40).project(vertex)).toEqual(project(vertex));
    withinTolerance(orthographicProjection(180, 90).project(vertex), { x: -2, y: -1 });
  });

  it('uses the fixed unit-scale oblique basis, with z going up and positive depth going nearer', () => {
    expect([CAMERA_YAW_DEGREES, CAMERA_ELEVATION_DEGREES]).toEqual([45, 40]);
    const b = 40 * Math.PI / 180;
    const h = Math.SQRT1_2;
    const projectedX = project({ x: 1, y: 0, z: 0 });
    const projectedY = project({ x: 0, y: 1, z: 0 });
    const projectedZ = project({ x: 0, y: 0, z: 1 });
    withinTolerance(projectedX, { x: h, y: h * Math.sin(b) });
    withinTolerance(projectedY, { x: -h, y: h * Math.sin(b) });
    withinTolerance(projectedZ, { x: 0, y: -Math.cos(b) });
    expect(projectedX.depth).toBeCloseTo(h * Math.cos(b), 12);
    expect(projectedY.depth).toBeCloseTo(h * Math.cos(b), 12);
    expect(projectedZ.depth).toBeCloseTo(Math.sin(b), 12);
    expect(toRendererAxes({ x: 2, y: -3, z: 4 })).toEqual({ x: 2, y: 4, z: 3 });
  });

  it('round-trips positive, zero, and negative heights and picks a different world point on another height', () => {
    for (const z of [-1.5, -0.75, 0, 0.25, 4]) {
      const world: Vertex = { x: 2.123, y: -7.5, z };
      const picked = inverse(project(world), z);
      withinTolerance(picked, world);
      expect(picked.z).toBe(z);
    }
    const screen = { x: 7.25, y: -3.2 };
    const atSea = inverse(screen, 0);
    const above = inverse(screen, 1);
    expect(above.x).toBeGreaterThan(atSea.x);
    expect(above.y).toBeGreaterThan(atSea.y);
    withinTolerance(project(atSea), screen);
    withinTolerance(project(above), screen);
  });
});

describe.each(['square', 'hex'] as const)('%s geometry', topology => {
  const degree = topology === 'square' ? 4 : 6;

  it('builds a world-space isolated reference from the actual tile and absolute foundation', () => {
    const flat = buildFlatArrangement(topology, 'pair', .25);
    const [first, second] = flat.tiles.map(tile => addressId(tile.address));
    const terrain = buildElevatedArrangement(topology, 'pair', .25, new Map([[first, -8], [second, -3]]));
    const tile = terrain.cells[1];
    const top = terrain.faces.find(face => face.kind === 'top' && face.cellId === second);
    const faces = buildIsolatedColumn(topology, tile, terrain.foundationBottom);
    const walls = faces.filter(face => face.kind === 'side');
    expect(faces[0]).toEqual(top);
    expect(walls).toHaveLength(degree);
    expect(walls.map(zBounds)).toEqual(Array(degree).fill([-2.25, -.75]));
    expect(walls.map(face => face.edgeId)).toEqual(edges(topology, tile.address).map(edge => edge.id));
    expect(buildIsolatedColumn(topology, tile, -.75)).toEqual([top]);
    expect(() => buildIsolatedColumn(topology, tile, 0)).toThrow(RangeError);
    expect(() => buildIsolatedColumn(topology, tile, NaN)).toThrow(RangeError);
    expect(isolatedTileFaces(topology, .25)).toEqual(buildIsolatedColumn(topology, cell(0, 0), -.25));
  });

  it('uses the flat footprints and exposes only the higher neighbor or the foundation', () => {
    const flat = buildFlatArrangement(topology, 'pair', .25);
    const [a, b] = flat.tiles.map(tile => addressId(tile.address));
    const shared = flat.gridEdges.find(edge => !flat.exterior.includes(edge))!;
    const faces = (aLevel: number, bLevel: number, depth = .25) =>
      buildElevatedArrangement(topology, 'pair', depth, new Map([[a, aLevel], [b, bLevel]]));
    const wall = (scene: ReturnType<typeof faces>) => scene.faces.filter(face => face.edgeId === shared.id);
    const zero = faces(0, 0);
    expect(zero.faces.filter(face => face.kind === 'top')).toEqual(flat.tiles.map(tile => tile.top));
    expect(wall(zero)).toEqual([]);
    const raised = faces(4, 0);
    expect(wall(raised)).toHaveLength(1);
    expect(wall(raised)[0].cellId).toBe(a);
    expect(zBounds(wall(raised)[0])).toEqual([0, 1]);
    expect(raised.faces.filter(face => face.kind === 'side' && face.cellId === a && face.edgeId !== shared.id)
      .map(zBounds)).toEqual(Array(degree - 1).fill([-.25, 1]));
    expect(wall(faces(4, 4))).toEqual([]);
    expect(zBounds(wall(faces(4, 1))[0])).toEqual([.25, 1]);
    expect(wall(faces(0, 4))[0].cellId).toBe(b);
    expect(faces(4, 1, 0).faces.filter(face => face.kind === 'top')).toEqual(faces(4, 1, 1.5).faces.filter(face => face.kind === 'top'));
    expect(zBounds(wall(faces(4, 1, 1.5))[0])).toEqual([.25, 1]);
    expect(zBounds(faces(4, 1, 0).faces.find(face => face.kind === 'side' && face.edgeId !== shared.id)!)[0]).toBe(0);
    expect(faces(0, 0, 0).faces.every(face => face.kind === 'top')).toBe(true);
    for (const invalid of [-17, 25, 1.5]) expect(() => faces(invalid, 0)).toThrow(RangeError);
  });

  it('adapts the shared foundation and makes independent zero-height water only over submerged cells', () => {
    const flat = buildFlatArrangement(topology, 'junction', .25);
    const ids = flat.tiles.map(tile => addressId(tile.address));
    const levels = new Map([[ids[0], -3], [ids[1], -1], [ids[2], 0], ...(ids[3] ? [[ids[3], 8] as const] : [])]);
    const terrain = buildElevatedArrangement(topology, 'junction', .25, levels);
    const deeper = buildElevatedArrangement(topology, 'junction', 1.5, levels);
    expect(terrain.foundationBottom).toBe(-1);
    expect(deeper.foundationBottom).toBe(-2.25);
    expect(terrain.faces.filter(face => face.kind === 'top')).toEqual(deeper.faces.filter(face => face.kind === 'top'));
    for (const edge of flat.exterior) {
      expect(zBounds(terrain.faces.find(face => face.edgeId === edge.id)!)[0]).toBe(terrain.foundationBottom);
    }
    const shared = edges(topology, flat.tiles[0].address).find(edge => addressId(edge.neighbor) === ids[1])!;
    expect(zBounds(terrain.faces.find(face => face.edgeId === shared.id)!)).toEqual([-.75, -.25]);
    const wet = arrangementWater(terrain);
    expect(wet).toHaveLength(2);
    expect(wet.map(face => face.cellId)).toEqual(ids.slice(0, 2));
    expect(wet.map(face => face.vertices)).toEqual(flat.tiles.slice(0, 2).map(tile => tile.top.vertices));
    expect(terrain.faces.every(face => face.kind !== 'water')).toBe(true);
    const high = buildElevatedArrangement(topology, 'junction', .25, new Map(ids.map(id => [id, 8])));
    expect(high.foundationBottom).toBe(-.25);
    expect(arrangementWater(high)).toEqual([]);
  });

  it('joins roofs and anchors at a raised junction without internal walls', () => {
    const flat = buildFlatArrangement(topology, 'junction', .25);
    const raised = buildElevatedArrangement(topology, 'junction', .25, new Map(flat.tiles.map(tile => [addressId(tile.address), 8])));
    const vertex = raised.faces.find(face => face.kind === 'top')!.vertices.find(point =>
      flat.tiles.every(tile => tile.top.vertices.some(other => other.x === point.x && other.y === point.y)));
    expect(vertex?.z).toBe(2);
    expect(raised.faces.filter(face => face.kind === 'side')).toHaveLength(flat.exterior.length);
    expect(raised.cells.map(cell => anchor(topology, cell))).toEqual(flat.tiles.map(tile => ({ ...tile.anchor, z: 2 })));
  });

  it.each(arrangements.filter(({ value }) => topology === 'square' || value !== 'island'))('joins the $label arrangement without overlapping tops or emitting internal walls', ({ value }) => {
    const square = topology === 'square';
    const expected = { single: [1, 0], pair: [2, 1], junction: square ? [4, 4] : [3, 3], cluster: square ? [9, 12] : [7, 12], island: [32, 51] };
    const [count, shared] = expected[value];
    const flat = buildFlatArrangement(topology, value, 0);
    const extruded = buildFlatArrangement(topology, value, .75);
    expect(flat.tiles).toHaveLength(count);
    expect(connected(topology, flat.tiles.map(({ address }) => cell(address.i, address.j)))).toBe(true);
    expect(flat.tiles).toEqual(extruded.tiles);
    expect(flat.outline).toEqual(extruded.outline);
    expect(flat.walls).toHaveLength(0);
    expect(flat.area).toBeCloseTo(count * 6.25, 12);
    expect(signedArea(flat.outline)).toBeCloseTo(flat.area, 12);
    expect(flat.gridEdges).toHaveLength(count * degree - shared);
    expect(new Set(flat.gridEdges.map(edge => edge.id)).size).toBe(flat.gridEdges.length);
    expect(flat.exterior).toHaveLength(count * degree - 2 * shared);
    const occupied = new Map(flat.tiles.map(tile => [addressId(tile.address), tile]));
    for (const [i, tile] of flat.tiles.entries()) {
      expect(tile.top.vertices.every(vertex => vertex.z === 0)).toBe(true);
      for (const other of flat.tiles.slice(i + 1)) {
        expect(separated(tile.top.vertices, other.top.vertices) || separated(other.top.vertices, tile.top.vertices)).toBe(true);
      }
      for (const edge of edges(topology, tile.address)) {
        const other = occupied.get(addressId(edge.neighbor));
        if (!other) continue;
        const opposite = edges(topology, other.address).find(candidate => candidate.id === edge.id);
        expect(opposite).toMatchObject({ start: edge.end, end: edge.start });
        expect(Math.hypot(tile.anchor.x - other.anchor.x, tile.anchor.y - other.anchor.y))
          .toBeCloseTo(square ? SQUARE_SIDE : Math.sqrt(3) * HEX_RADIUS, 12);
      }
    }
    expect(extruded.walls.map(zBounds)).toEqual(extruded.outline.map(() => [-.75, 0]));
    const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
    const rimLength = extruded.walls.reduce((sum, { vertices: [a, b] }) => sum + length(a, b), 0);
    expect(rimLength).toBeCloseTo(flat.exterior.reduce((sum, edge) => sum + length(edge.start, edge.end), 0), 12);
    if (value === 'junction') {
      expect(flat.tiles[0].top.vertices.filter(vertex =>
        flat.tiles.every(tile => tile.top.vertices.some(other => other.x === vertex.x && other.y === vertex.y)),
      )).toHaveLength(1);
    }
  });

  it('extrudes the canonical origin footprint downwards without moving the top or anchor', () => {
    const flat = buildPrimitive(topology, 0);
    expect(flat.anchor).toEqual({ x: 0, y: 0, z: 0 });
    expect(flat.top.vertices).toEqual(ring(topology, origin).map(vertex => ({ ...vertex, z: 0 })));
    expect(flat.walls).toHaveLength(0);
    expect(flat.base).toHaveLength(0);
    expect(flat.volume).toBe(0);
    expect(flat.area).toBeCloseTo(6.25, 12);
    expect(flat.width).toBeCloseTo(topology === 'square' ? 2.5 : Math.sqrt(3) * HEX_RADIUS, 12);
    for (const depth of [.25, .5, .75, 1, 1.25, 1.5]) {
      const tile = buildPrimitive(topology, depth);
      expect(tile.top).toEqual(flat.top);
      expect(tile.anchor).toEqual(flat.anchor);
      expect(tile.walls).toHaveLength(degree);
      expect(tile.walls.map(zBounds)).toEqual(Array.from({ length: degree }, () => [-depth, 0]));
      expect(tile.base).toEqual(tile.top.vertices.map(p => ({ ...p, z: -depth })).reverse());
      expect(tile.volume).toBeCloseTo(6.25 * depth, 12);
    }
    for (const invalid of [-0.25, 2.75, NaN]) expect(() => buildPrimitive(topology, invalid)).toThrow(RangeError);
  });

  it('has a regular positive-winding ring of area 6.25 about the exact canonical center', () => {
    expect(SQUARE_SIDE).toBe(2.5);
    expect(TILE_AREA).toBe(6.25);
    expect(HEX_RADIUS).toBeCloseTo(Math.sqrt(12.5 / (3 * Math.sqrt(3))), 14);
    const address = { i: -2, j: 3 };
    const middle = center(topology, address);
    withinTolerance(middle, topology === 'square' ? { x: -5, y: 7.5 }
      : { x: Math.sqrt(3) * HEX_RADIUS * (-2 + 3 / 2), y: 1.5 * HEX_RADIUS * 3 });
    const points = ring(topology, address);
    expect(points).toHaveLength(degree);
    expect(Math.abs(signedArea(points) - 6.25)).toBeLessThanOrEqual(TOLERANCE);
    points.forEach((p, k) => {
      const q = points[(k + 1) % points.length];
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(topology === 'square' ? SQUARE_SIDE : HEX_RADIUS, 12);
      if (topology === 'hex') {
        const angle = (30 + 60 * k) * Math.PI / 180;
        withinTolerance(p, { x: middle.x + HEX_RADIUS * Math.cos(angle), y: middle.y + HEX_RADIUS * Math.sin(angle) });
      }
    });
  });

  it('assigns the same unique edge ID and exactly reversed endpoints on both sides', () => {
    for (const address of [origin, { i: 2, j: -1 }, { i: -4, j: -2 }]) {
      const boundary = edges(topology, address);
      expect(new Set(boundary.map(e => e.id)).size).toBe(degree);
      expect(new Set(boundary.map(e => addressId(e.neighbor))).size).toBe(degree);
      boundary.forEach((edge, k) => {
        expect(neighbor(topology, address, k)).toEqual(edge.neighbor);
        const back = edges(topology, edge.neighbor).find(e => addressId(e.neighbor) === addressId(address))!;
        expect(back).toEqual({ id: edge.id, neighbor: address, start: edge.end, end: edge.start });
      });
    }
  });

  it('gives a single tile a centered anchor, outward walls, and a -1.5 foundation', () => {
    expect(FOUNDATION_LEVEL * ELEVATION_STEP).toBe(-1.5);
    const cells = [cell(-2, 1, -2)];
    const scene = buildScene(topology, cells);
    const top = scene.faces.find(f => f.kind === 'top')!;
    const walls = scene.faces.filter(f => f.kind === 'side');
    const middle = anchor(topology, cells[0]);
    expect(middle).toEqual({ ...center(topology, { i: -2, j: 1 }), z: -0.5 });
    expect(top.vertices.every(p => p.z === middle.z)).toBe(true);
    expect(signedArea(top.vertices.map(project))).toBeGreaterThan(0);
    expect(walls).toHaveLength(degree);
    for (const wall of walls) {
      const e = edges(topology, cells[0].address).find(edge => edge.id === wall.edgeId)!;
      const [a, b, c] = wall.vertices;
      const normal = { x: (b.y - a.y) * (c.z - b.z), y: -(b.x - a.x) * (c.z - b.z) };
      expect(normal.x * ((e.start.x + e.end.x) / 2 - middle.x) + normal.y * ((e.start.y + e.end.y) / 2 - middle.y))
        .toBeGreaterThan(0);
      expect(zBounds(wall)).toEqual([-1.5, -0.5]);
    }
    expect(walls.filter(wall => signedArea(wall.vertices.map(project)) > TOLERANCE)).toHaveLength(degree / 2);
    expect(buildScene(topology, [cell(0, 0, FOUNDATION_LEVEL)]).faces.map(f => f.kind)).toEqual(['top']);
  });

  it('joins a flat cluster at the expected junctions without internal walls', () => {
    const cells = fixtureCells(topology, 'flat');
    const scene = buildScene(topology, cells);
    const counts = new Map<string, number>();
    for (const face of scene.faces.filter(f => f.kind === 'top')) {
      for (const p of face.vertices) {
        const id = `${p.x},${p.y}`;
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    const junctions = [...counts.values()].filter(n => n >= 3);
    expect(junctions).toEqual(topology === 'square' ? [4] : [3, 3]);
    const sides = scene.faces.filter(f => f.kind === 'side');
    const occupied = new Set(cells.map(c => addressId(c.address)));
    const boundary = cells.flatMap(c => edges(topology, c.address).filter(e => !occupied.has(addressId(e.neighbor))).map(e => e.id));
    expect(new Set(sides.map(f => f.edgeId))).toEqual(new Set(boundary));
    expect(sides).toHaveLength(boundary.length);
  });

  it('emits one wall facing the lower cell, spanning only the signed elevation difference', () => {
    const across = neighbor(topology, origin, 0);
    const edge = edges(topology, origin)[0];
    const faces = buildScene(topology, [cell(across.i, across.j, -3), cell(0, 0, 1)]).faces;
    const [wall] = faces.filter(f => f.edgeId === edge.id);
    expect(faces.filter(f => f.edgeId === edge.id)).toHaveLength(1);
    expect(wall.cellId).toBe('0,0');
    expect(wall.vertices).toEqual([
      { ...edge.start, z: -0.75 }, { ...edge.end, z: -0.75 }, { ...edge.end, z: 0.25 }, { ...edge.start, z: 0.25 },
    ]);
  });

  it('provides multiple terrace rises and a raiser completely surrounded by flat ground', () => {
    const terrace = buildScene(topology, fixtureCells(topology, 'terrace'));
    const rises = terrace.faces.filter(f => f.kind === 'side').map(zBounds)
      .filter(([low]) => low > FOUNDATION_LEVEL * ELEVATION_STEP).map(([low, high]) => high - low);
    expect(new Set(rises)).toEqual(new Set([0.25, 0.5]));
    const raiser = buildScene(topology, fixtureCells(topology, 'raiser'));
    const raisedSides = raiser.faces.filter(f => f.kind === 'side' && f.cellId === '0,0');
    expect(raisedSides).toHaveLength(degree);
    expect(raisedSides.map(zBounds)).toEqual(Array.from({ length: degree }, () => [0, 1]));
  });

  it('retains the two submerged roofs, keeps equality dry, and limits optional water to their empty edge fringe', () => {
    const cells = fixtureCells(topology, 'coast');
    const dryView = buildScene(topology, cells);
    const wetView = buildScene(topology, cells, { water: true });
    expect(wetView.faces.filter(f => f.kind !== 'water')).toEqual(dryView.faces);
    const water = wetView.faces.filter(f => f.kind === 'water');
    const occupied = new Set(cells.map(c => addressId(c.address)));
    const belowSea = cells.filter(c => c.level < 0);
    expect(belowSea).toHaveLength(2);
    expect(new Set(belowSea.map(c => c.level))).toEqual(new Set([-1, -3]));
    expect(cells.some(c => c.level === 0)).toBe(true);
    const wetCells = new Set(belowSea.map(c => addressId(c.address)));
    for (const c of belowSea) {
      expect(dryView.faces.find(f => f.kind === 'top' && f.cellId === addressId(c.address))?.vertices.every(p => p.z < 0)).toBe(true);
      for (let k = 0; k < degree; k++) {
        const near = addressId(neighbor(topology, c.address, k));
        if (!occupied.has(near)) wetCells.add(near);
      }
    }
    expect(wetCells.size).toBeGreaterThan(belowSea.length);
    expect(water).toHaveLength(wetCells.size);
    expect(new Set(water.map(f => f.cellId))).toEqual(wetCells);
    for (const patch of water) {
      const [i, j] = patch.cellId!.split(',').map(Number);
      expect(patch.vertices).toEqual(ring(topology, { i, j }).map(p => ({ ...p, z: SEA_LEVEL })));
    }
    expect(buildScene(topology, [cell(0, 0, 0)], { water: true }).faces.some(f => f.kind === 'water')).toBe(false);
  });

  it('uses placeholders without changing the flat-cluster terrain geometry', () => {
    const flat = buildScene(topology, fixtureCells(topology, 'flat'));
    const mixed = buildScene(topology, fixtureCells(topology, 'mixed'));
    expect(new Set(mixed.faces.map(f => f.material))).toEqual(new Set(['clay', 'light', 'dark']));
    expect(mixed.faces.map(f => ({ ...f, material: 'clay' }))).toEqual(flat.faces);
  });

  it('stands three distinct one-unit proxies on one tile, also on a negative-level tile', () => {
    for (const level of [0, -3]) {
      const cells = fixtureCells(topology, 'populated').map(c => c.characters ? { ...c, level } : c);
      const scene = buildScene(topology, cells);
      const proxies = scene.faces.filter(f => f.kind === 'character');
      expect(proxies).toHaveLength(15);
      expect(proxies.every(f => f.cellId === '0,0')).toBe(true);
      expect(CHARACTER_HEIGHT).toBe(1);
      const z = level * ELEVATION_STEP;
      const roofs = proxies.filter(f => f.id.endsWith(':top'));
      expect(roofs.map(zBounds)).toEqual(Array.from({ length: 3 }, () => [z + 1, z + 1]));
      expect(proxies.filter(f => !roofs.includes(f)).map(zBounds)).toEqual(Array.from({ length: 12 }, () => [z, z + 1]));
      const ranges = roofs.map(f => [Math.min(...f.vertices.map(p => p.x)), Math.max(...f.vertices.map(p => p.x))]);
      expect(ranges[0][1]).toBeLessThan(ranges[1][0]);
      expect(ranges[1][1]).toBeLessThan(ranges[2][0]);
      expect(buildScene(topology, cells, { characters: false }).faces).toEqual(scene.faces.filter(f => f.kind !== 'character'));
    }
  });

  it('uses edge-only connectivity and rejects ambiguous or invalid cells', () => {
    expect(connected(topology, [])).toBe(false);
    expect(connected(topology, [cell(0, 0), cell(1, 1)])).toBe(false);
    expect(connected(topology, [cell(0, 0), cell(1, 0), cell(1, 1)])).toBe(true);
    expect(() => buildScene(topology, [cell(0, 0), cell(0, 0)])).toThrow(/Duplicate cell/);
    expect(() => buildScene(topology, [cell(0.5, 0)])).toThrow(RangeError);
    expect(() => buildScene(topology, [cell(0, 0, 0.25)])).toThrow(RangeError);
    expect(() => buildScene(topology, [cell(0, 0, FOUNDATION_LEVEL - 1)])).toThrow(RangeError);
  });

  it('validates all seven fixtures and detects damaged geometry rather than returning fixed passes', () => {
    expect(fixtures.map(f => f.id)).toEqual(['single', 'flat', 'terrace', 'raiser', 'coast', 'mixed', 'populated']);
    for (const { id } of fixtures) {
      const scene = buildScene(topology, fixtureCells(topology, id), { water: id === 'coast' });
      expect(validateScene(scene).filter(check => !check.pass), id).toEqual([]);
    }
    const scene = buildScene(topology, fixtureCells(topology, 'populated'));
    const faces = scene.faces.map(face => {
      if (face.kind === 'character' || face.kind === 'side' || face.id === 'top:0,0') {
        return { ...face, vertices: face.vertices.map(p => ({ ...p, z: p.z + 0.25 })) };
      }
      return face;
    });
    const failures = validateScene({ ...scene, faces }).filter(check => !check.pass);
    expect(failures.map(check => check.label)).toEqual([
      'Canonical area and material', 'Exposed walls only', 'Anchors and inverse projection', 'Character ground contact',
    ]);
  });

  it('rejects a water patch over level-zero land and an added wall on an equal join', () => {
    const scene = buildScene(topology, fixtureCells(topology, 'coast'), { water: true });
    const dry = scene.cells.find(c => c.level === 0)!;
    const dryId = addressId(dry.address);
    const equalJoin = edges(topology, dry.address).find(e =>
      scene.cells.some(c => addressId(c.address) === addressId(e.neighbor) && c.level === dry.level))!;
    const unexpectedFaces: Face[] = [
      { id: `water:${dryId}`, kind: 'water', cellId: dryId, vertices: ring(topology, dry.address).map(p => ({ ...p, z: SEA_LEVEL })) },
      { id: 'unwanted-wall', kind: 'side', cellId: dryId, edgeId: equalJoin.id, vertices: [] },
    ];
    const failures = validateScene({ ...scene, faces: [...scene.faces, ...unexpectedFaces] }).filter(check => !check.pass);
    expect(failures.map(check => check.label)).toEqual(['Exposed walls only', 'Finite water at z=0']);
    expect(failures[0].detail).toContain('1/1 equal joins have walls');
  });
});
