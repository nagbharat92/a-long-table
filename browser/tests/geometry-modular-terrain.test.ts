import { describe, expect, it } from 'vitest';
import { addressId, anchor, arrangements, arrangementWater, buildElevatedArrangement, edges, signedArea, TILE_AREA, type Face } from '../src/geometry-lab/geometry';
import { BLOCK_BEVEL, BLOCK_HEIGHT, buildModularTerrain, partitionBlockHeights } from '../src/geometry-lab/modular-terrain';
import { rasterize, referenceFrame } from '../src/geometry-lab/reference';

const sharp = { top: 0, bottom: 0, vertical: 0, segments: 1 };
const max = { top: .2, bottom: .2, vertical: .2, segments: 6 };
const bandFaces = (faces: readonly Face[]) => faces.filter(face => face.id.includes(':band:'));
const edgeKey = (a: Face['vertices'][number], b: Face['vertices'][number]) =>
  [a, b].map(p => [p.x, p.y, p.z].map(v => Math.round(v * 1e9)).join(',')).sort().join('|');

describe.each(['square', 'hex'] as const)('%s modular terrain', topology => {
  it.each([.5, 1.25, 2.5])('stacks the full elevation range with a preferred height of %f', preferred => {
    const terrain = buildElevatedArrangement(topology, 'pair', preferred, new Map([['0,0', 24], ['1,0', -16]]));
    const { blocks, scene } = buildModularTerrain(terrain, max, preferred);
    expect(terrain.foundationBottom).toBe(-4 - preferred);
    expect(arrangementWater(terrain)).toMatchObject([{ cellId: '1,0' }]);
    expect(arrangementWater(terrain)[0].vertices.every(p => p.z === 0)).toBe(true);

    for (const [id, elevation] of [['0,0', 6], ['1,0', -4]] as const) {
      const column = blocks.filter(block => block.cellId === id);
      expect(column[0].bottom).toBe(terrain.foundationBottom);
      expect(column.at(-1)?.top).toBe(elevation);
      expect(column.filter(({ fromTop }) => fromTop === 0)).toHaveLength(1);
      for (const [index, block] of column.entries()) {
        expect(block.bottom).toBe(index === 0 ? terrain.foundationBottom : column[index - 1].top);
        expect(block.top - block.bottom).toBeGreaterThanOrEqual(BLOCK_HEIGHT.min);
        expect(block.top - block.bottom).toBeLessThanOrEqual(BLOCK_HEIGHT.max);
        const bevels = scene.faces.filter(face => face.blockId === block.id && face.kind === 'bevel');
        expect(bevels.some(face => face.cutInsets)).toBe(true);
        expect(bevels.some(face => face.vertices.some(p => p.z === block.top))).toBe(true);
        expect(bevels.every(face => face.vertices.every(p => p.z >= block.bottom && p.z <= block.top))).toBe(true);
      }
    }
  });

  it.each([.5, 1, 2.5])('uses the selected height of %f as the exact depth at sea level', height => {
    const terrain = buildElevatedArrangement(topology, 'single', height, new Map());
    const { blocks, scene } = buildModularTerrain(terrain, BLOCK_BEVEL, height);
    expect(terrain.foundationBottom).toBe(-height);
    expect(blocks).toEqual([{ id: '0,0:0', cellId: '0,0', bottom: -height, top: 0, fromTop: 0, columnSize: 1 }]);
    expect(Math.max(...scene.faces.flatMap(face => face.vertices.map(p => p.z)))).toBe(0);
    expect(Math.min(...scene.faces.flatMap(face => face.vertices.map(p => p.z)))).toBe(-height);
    expect(arrangementWater(terrain)).toEqual([]);
  });

  it('backs the enclosed corner opening without filling bevel grooves or capping perimeter corners', () => {
    const terrain = buildElevatedArrangement(topology, 'junction', 1, new Map());
    const { scene } = buildModularTerrain(terrain, max);
    const backings = scene.faces.filter(face => face.id.includes(':junction-base:'));
    expect(backings).toHaveLength(terrain.cells.length * max.segments);
    expect(backings.every(face => signedArea(face.vertices) > 0 && face.vertices.every(p => p.z === terrain.foundationBottom))).toBe(true);
    const corner = backings[0].vertices[0];
    const frame = { width: 1, height: 1, origin: { x: .5 - corner.x * 32, y: .5 - corner.y * 32 }, pixelsPerUnit: 32 };
    expect(rasterize(scene, frame, 'plan').rgba[3]).toBe(255);
    expect(rasterize({ ...scene, faces: scene.faces.filter(face => !backings.includes(face)) }, frame, 'plan').rgba[3]).toBe(0);
    const pair = buildElevatedArrangement(topology, 'pair', 1, new Map());
    expect(buildModularTerrain(pair, max).scene.faces.some(face => face.id.includes(':junction-base:'))).toBe(false);
  });

  it.each([sharp, BLOCK_BEVEL, max])('constructs a closed nondegenerate single block with %o', settings => {
    const terrain = buildElevatedArrangement(topology, 'single', .5, new Map());
    const { blocks, scene } = buildModularTerrain(terrain, settings);
    expect(blocks).toEqual([{ id: '0,0:0', cellId: '0,0', bottom: -.5, top: 0, fromTop: 0, columnSize: 1 }]);
    const perimeter = edges(topology, terrain.cells[0].address);
    const joins = new Map<string, number>();
    for (const { vertices } of scene.faces) {
      for (const [i, p] of vertices.entries()) {
        expect(p.z >= -.5 && p.z <= 0).toBe(true);
        for (const { start, end } of perimeter) expect(
          (end.x - start.x) * (p.y - start.y) - (end.y - start.y) * (p.x - start.x),
        ).toBeGreaterThanOrEqual(-1e-9);
        const key = edgeKey(p, vertices[(i + 1) % vertices.length]);
        joins.set(key, (joins.get(key) ?? 0) + 1);
      }
      const [a, b] = vertices;
      const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
      for (const c of vertices.slice(2)) expect(Math.hypot(
        d.y * (c.z - a.z) - d.z * (c.y - a.y),
        d.z * (c.x - a.x) - d.x * (c.z - a.z),
        d.x * (c.y - a.y) - d.y * (c.x - a.x),
      )).toBeGreaterThan(0);
    }
    expect([...joins.values()].every(count => count === 2)).toBe(true);
    const floor = scene.faces.find(face => face.kind === 'bottom')!;
    const roof = scene.faces.find(face => face.kind === 'top')!;
    expect(signedArea(floor.vertices)).toBeLessThan(0);
    expect(signedArea(roof.vertices)).toBeGreaterThan(0);
    if (settings === sharp) expect(signedArea(roof.vertices)).toBeCloseTo(TILE_AREA, 12);
  });

  it.each([2, 3, 4])('repeats the same profile through %i layers and only emits exposed cap strips', count => {
    const terrain = buildElevatedArrangement(topology, 'single', .5, new Map([['0,0', (count - 1) * 2]]));
    const { blocks, scene } = buildModularTerrain(terrain, BLOCK_BEVEL);
    expect(blocks).toHaveLength(count);
    expect(scene.faces.filter(face => face.id.endsWith(':top'))).toHaveLength(1);
    expect(scene.faces.filter(face => face.id.endsWith(':bottom'))).toHaveLength(1);
    expect(scene.faces.filter(face => face.id.includes(':ledge:'))).toHaveLength((count - 1) * (topology === 'square' ? 12 : 18));
    const base = bandFaces(scene.faces).filter(face => face.id.startsWith('0,0:0:'));
    for (const [i, block] of blocks.entries()) {
      expect(block.bottom).toBe(-.5 + i * BLOCK_HEIGHT.min);
      expect(block.top - block.bottom).toBe(BLOCK_HEIGHT.min);
      const band = bandFaces(scene.faces).filter(face => face.id.startsWith(`${block.id}:`));
      expect(band).toHaveLength(base.length);
      band.forEach(({ vertices }, f) => vertices.forEach((v, k) => {
        expect(v.x).toBe(base[f].vertices[k].x);
        expect(v.y).toBe(base[f].vertices[k].y);
        expect(v.z - i * BLOCK_HEIGHT.min).toBeCloseTo(base[f].vertices[k].z, 14);
      }));
    }
  });

  it.each(arrangements.map(({ value }) => value))('hides shared belts in %s without losing bevels, water or logical anchors', arrangement => {
    const terrain = buildElevatedArrangement(topology, arrangement, 1, new Map([['0,0', -2], ['1,0', 2]]));
    const { blocks, scene } = buildModularTerrain(terrain, max);
    const top = new Map(terrain.cells.map(cell => [addressId(cell.address), anchor(topology, cell).z]));
    expect(scene.cells).toBe(terrain.cells);
    expect(arrangementWater(scene)).toEqual(arrangementWater(terrain));
    expect(scene.faces.filter(face => face.id.includes(':ledge:'))).toHaveLength(0);
    const cornerCount = topology === 'square' ? 4 : 6;
    for (const block of blocks) {
      const cell = terrain.cells.find(cell => addressId(cell.address) === block.cellId)!;
      const shared = edges(topology, cell.address).filter(edge => (top.get(addressId(edge.neighbor)) ?? -Infinity) >= block.top);
      const surfaces = bandFaces(scene.faces).filter(face => face.id.startsWith(`${block.id}:`));
      expect(surfaces.filter(face => face.kind === 'side')).toHaveLength(cornerCount - shared.length);
      expect(surfaces.filter(face => face.kind === 'bevel')).toHaveLength(cornerCount * (7 * 12 + 6));
      expect(block.bottom).toBeGreaterThanOrEqual(terrain.foundationBottom);
    }
    const frame = referenceFrame([terrain], 'oblique', 32);
    const flat = rasterize(scene, frame);
    const smooth = rasterize(scene, frame, 'oblique', undefined, undefined, { smoothNormals: true });
    expect(smooth.owner).toEqual(flat.owner);
    expect(smooth.rgba.some((value, i) => value !== flat.rgba[i])).toBe(true);
  });

  describe('variable-height square stacks', () => {
    it.each([
      [5.5, 2.5, [.5, 2.5, 2.5]], [2, .75, [.5, .75, .75]], [2, 1.75, [.5, 1.5]],
      [2, 2.5, [2]], [.75, .5, [.75]],
    ] as const)('fills %f units from an exact common base at a target of %f', (depth, target, layers) => {
      expect(partitionBlockHeights(depth, target)).toEqual(layers);
    });

    it('splits a shared wall at the neighbouring belts rather than culling the complete wall', () => {
      const terrain = buildElevatedArrangement('square', 'pair', 1.5, new Map([['1,0', 2]]));
      const { blocks, scene } = buildModularTerrain(terrain, sharp, 1);
      expect(blocks.map(({ cellId, bottom, top }) => [cellId, bottom, top]))
        .toEqual([['0,0', -1.5, -1], ['0,0', -1, 0], ['1,0', -1.5, -.5], ['1,0', -.5, .5]]);
      const edge = edges('square', { i: 0, j: 0 }).find(edge => addressId(edge.neighbor) === '1,0')!;
      const exposed = scene.faces.filter(face => face.kind === 'side' && face.edgeId === edge.id);
      expect(exposed).toHaveLength(1);
      expect(exposed[0].cellId).toBe('1,0');
      expect(exposed[0].vertices.map(vertex => vertex.z)).toEqual([0, 0, .5, .5]);
      expect(() => partitionBlockHeights(.25, 1)).toThrow(/cannot be filled/);
    });
  });
});
