import { describe, expect, it } from 'vitest';
import { generateShapeMesh } from '../src/shape-study/mesh';
import { classifyTriangleLayer } from '../src/world-family/core/island-layers';
import { generateIslandLandform } from '../src/world-family/core/island-landform';
import { carveBaseCoast, proposedBaseCoast } from '../src/shape-study/base-coast';
import { coastDirections, footprintRegions } from '../src/shape-study/coast-footprint';
import { chooseReliefAxis } from '../src/shape-study/relief-axis';

function footprint(landAt: (x: number, y: number) => boolean) {
  const width = 90, height = 72;
  return { width, height, seed: 903, cells: Uint8Array.from({ length: width * height },
    (_, i) => Number(landAt(i % width, Math.floor(i / width)))) };
}
const disk = (x: number, y: number, cx: number, cy: number, r: number) => (x - cx) ** 2 + (y - cy) ** 2 <= r ** 2;

describe('isolated shape meshes', () => {
  it('anchors relief to a sandy shore and the opposite rocky rim', () => {
    const width = 24, height = 12, tile = 4;
    const land = new Uint8Array(width * height).fill(1);
    const beaches = Array.from({ length: height }, (_, y) => y * width);
    const { low, high, gradient } = chooseReliefAxis(land, width, height, tile, beaches);
    expect(low.x).toBe(tile / 2);
    expect(high.x).toBe(width * tile);
    expect((high.x - low.x) * gradient.x + (high.y - low.y) * gradient.y).toBeCloseTo(1);
    const rockOnly = chooseReliefAxis(land, width, height, tile, []);
    expect(Math.hypot(rockOnly.high.x - rockOnly.low.x, rockOnly.high.y - rockOnly.low.y)).toBeGreaterThan(width * tile / 2);
  });
  it('preserves an existing bay and the narrow neck on the seed used in the review', () => {
    for (const [seed, character] of [[902479, 'bay'], [381452, 'neck']] as const) {
      const { world } = generateIslandLandform(seed);
      expect(carveBaseCoast(world)).toEqual({ land: world.cells, inlets: [], character });
    }
  });
  it('keeps a long peninsula without forcing a cut', () => {
    const world = footprint((x, y) => disk(x, y, 34, 36, 22) || (x >= 53 && x < 82 && Math.abs(y - 36) <= 3));
    expect(carveBaseCoast(world)).toMatchObject({ land: world.cells, inlets: [] });
  });
  it('adds at most one broad, open bay to a quiet footprint without splitting the island', () => {
    const world = footprint((x, y) => disk(x, y, 45, 36, 27));
    const result = carveBaseCoast(world);
    const { land, inlets, character } = result;
    expect(carveBaseCoast(world)).toEqual(result);
    expect(character).toBe('carved-bay');
    expect(inlets).toHaveLength(1);
    const removed = Array.from(world.cells.keys()).filter(i => world.cells[i] && !land[i]);
    expect(removed).toHaveLength(inlets[0].removed);
    expect(removed.length / world.cells.filter(Boolean).length).toBeLessThanOrEqual(0.08);
    expect(land.every((value, i) => !value || Boolean(world.cells[i]))).toBe(true);
    expect(footprintRegions(world.width, removed, i => !!world.cells[i] && !land[i])).toEqual([removed.length]);
    expect(removed.some(i => coastDirections.some(d => !world.cells[i + d.x + d.y * world.width]))).toBe(true);
    expect(footprintRegions(world.width, Array.from(land.keys()), i => !!land[i])).toEqual([land.filter(Boolean).length]);
  });
  it('does not move the foundation vertically', () => {
    const { world } = generateIslandLandform(236098);
    const { triangles } = proposedBaseCoast(world);
    expect(new Set(triangles.map(triangle => classifyTriangleLayer(triangle)))).toEqual(new Set(['base']));
    expect(new Set(triangles.flatMap(triangle => triangle.vertices.map(vertex => vertex.z)))).toEqual(new Set([0, -4]));
  });
  it.each([902479, 902486])('isolates the base and uplands for seed %s', seed => {
    const base = generateShapeMesh(seed, 'base');
    const uplands = generateShapeMesh(seed, 'uplands');
    expect(base.length).toBeGreaterThan(0);
    expect(uplands.length).toBeGreaterThan(0);
    expect(new Set(base.map(triangle => classifyTriangleLayer(triangle)))).toEqual(new Set(['base']));
    expect(new Set(uplands.map(triangle => classifyTriangleLayer(triangle)))).toEqual(new Set(['uplands']));
    expect(base.every(triangle => triangle.vertices.every(vertex => vertex.z <= 0))).toBe(true);
    expect(uplands.some(triangle => triangle.vertices.some(vertex => vertex.z > 0))).toBe(true);
  });
});
