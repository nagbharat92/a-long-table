import { describe, expect, it } from 'vitest';
import type { Point, World } from './core/contracts';
import {
  ascentHeightAt, ascentSectionPolygon, createIslandAscentSources,
  type IslandAscent,
} from './core/island-ascents';
import { islandHeightAtLevel } from './core/island-heights';
import { generateIslandWorld } from './core/world';

const pointAt = (ascent: IslandAscent, along: number, across = 0): Point => ({
  x: ascent.origin.x + ascent.direction.x * along - ascent.direction.y * across,
  y: ascent.origin.y + ascent.direction.y * along + ascent.direction.x * across,
});
const area = (polygon: Point[]) => polygon.reduce((sum, p, i) => {
  const q = polygon[(i + 1) % polygon.length];
  return sum + p.x * q.y - q.x * p.y;
}, 0) / 2;

function fixture(direction: Point): World {
  const width = 40, height = 40, tileSize = 4;
  const highCell = { x: 20, y: 20 };
  const lowCell = { x: highCell.x + direction.x * 3, y: highCell.y + direction.y * 3 };
  return {
    seed: 12, width, height, tileSize, seaLevel: 0,
    heights: new Float32Array(width * height).fill(0.5),
    cells: new Uint8Array(width * height).fill(1),
    elevations: Uint8Array.from({ length: width * height }, (_, i) =>
      ((i % width - highCell.x) * direction.x + (Math.floor(i / width) - highCell.y) * direction.y) <= 1 ? 2 : 1),
    cliffCells: new Uint8Array(width * height),
    provenance: 'test-fixture', generatorVersion: 'ascent-source-test',
    ramps: [{
      highCell, lowCell, direction, upperLevel: 2, lowerLevel: 1,
      rect: { x: Math.min(highCell.x, lowCell.x) - Math.abs(direction.y),
        y: Math.min(highCell.y, lowCell.y) - Math.abs(direction.x),
        width: Math.abs(direction.x) * 3 + Math.abs(direction.y) * 2 + 1,
        height: Math.abs(direction.y) * 3 + Math.abs(direction.x) * 2 + 1 },
    }],
  };
}

function checkSource(world: World, source: IslandAscent): void {
  const ramp = world.ramps![source.id], size = world.tileSize;
  expect(source.kind).toBe('gully');
  expect(source).not.toHaveProperty('stepCount');
  expect(source.origin).toEqual({ x: (ramp.highCell.x + 0.5) * size, y: (ramp.highCell.y + 0.5) * size });
  expect(source.direction).toEqual(ramp.direction);
  expect(source.length).toBe((Math.abs(ramp.highCell.x - ramp.lowCell.x)
    + Math.abs(ramp.highCell.y - ramp.lowCell.y)) * size);
  expect(pointAt(source, source.length)).toEqual({ x: (ramp.lowCell.x + 0.5) * size, y: (ramp.lowCell.y + 0.5) * size });
  expect(source.upperHeight).toBe(islandHeightAtLevel(world, ramp.upperLevel));
  expect(source.lowerHeight).toBe(islandHeightAtLevel(world, ramp.lowerLevel));
  expect(source.upperLevel).toBe(ramp.upperLevel);
  expect(source.lowerLevel).toBe(ramp.lowerLevel);
  expect(source.topWidth).toBe(size * 2);
  expect(source.bottomWidth).toBe(size * 2);
  expect(source.sections).toHaveLength(3);
  const [upper, slope, lower] = source.sections;
  expect(upper).toMatchObject({ role: 'pocket', from: -size / 2, to: 0,
    fromHeight: source.upperHeight, toHeight: source.upperHeight });
  expect(slope).toMatchObject({ role: 'slope', from: 0, to: source.length,
    fromHeight: source.upperHeight, toHeight: source.lowerHeight });
  expect(lower).toMatchObject({ role: 'pocket', from: source.length, to: source.length + size / 2,
    fromHeight: source.lowerHeight, toHeight: source.lowerHeight });
  for (const [index, section] of source.sections.entries()) {
    expect(section.fromWidth).toBe(size * 2);
    expect(section.toWidth).toBe(size * 2);
    expect(section.axis).toBeUndefined();
    expect(section.to).toBeGreaterThan(section.from);
    if (index) {
      expect(section.from).toBe(source.sections[index - 1].to);
      expect(section.fromHeight).toBe(source.sections[index - 1].toHeight);
    }
    const polygon = ascentSectionPolygon(source, section);
    expect(area(polygon)).toBeCloseTo((section.to - section.from) * size * 2);
    for (const p of polygon) {
      expect(p.x).toBeGreaterThanOrEqual(source.bounds.x - 1e-8);
      expect(p.y).toBeGreaterThanOrEqual(source.bounds.y - 1e-8);
      expect(p.x).toBeLessThanOrEqual(source.bounds.x + source.bounds.width + 1e-8);
      expect(p.y).toBeLessThanOrEqual(source.bounds.y + source.bounds.height + 1e-8);
    }
    const middle = (section.from + section.to) / 2;
    expect(ascentHeightAt(source, pointAt(source, middle))).toBeCloseTo((section.fromHeight + section.toHeight) / 2);
    expect(ascentHeightAt(source, pointAt(source, middle, size + 0.01))).toBeUndefined();
  }
  expect(ascentHeightAt(source, pointAt(source, -size / 2 - 0.01))).toBeUndefined();
  expect(ascentHeightAt(source, pointAt(source, source.length + size / 2 + 0.01))).toBeUndefined();
}

describe('raw island ascent source reservations', () => {
  it.each([12, 41, 71, 902479])('preserves the source world and deterministic reservations for seed %i', seed => {
    const world = generateIslandWorld(seed), before = structuredClone(world);
    const sources = createIslandAscentSources(world);
    expect(sources).toEqual(createIslandAscentSources(world));
    expect(sources).toHaveLength(world.ramps!.length);
    sources.forEach(source => checkSource(world, source));
    expect(world).toEqual(before);
    if (sources.length) {
      sources[0].origin.x++;
      expect(world).toEqual(before);
      expect(createIslandAscentSources(world)).not.toEqual(sources);
    }
  });

  it.each([{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }])(
    'keeps the original anchors and continuous profile in cardinal direction %j', direction => {
      const world = fixture(direction);
      checkSource(world, createIslandAscentSources(world)[0]);
    },
  );

  it('does not fit or relocate a source to satisfy a stair corridor or a renderable grade', () => {
    const world = fixture({ x: 1, y: 0 }), before = createIslandAscentSources(world);
    world.heights[20 * world.width + 21] = 0;
    world.heights[20 * world.width + 22] = 0;
    expect(createIslandAscentSources(world)).toEqual(before);
    expect((before[0].upperHeight - before[0].lowerHeight) / before[0].length).toBeGreaterThan(1 / 3);
  });

  it('does not relocate or merge overlapping planning reservations', () => {
    const world = fixture({ x: 1, y: 0 });
    world.ramps!.push(structuredClone(world.ramps![0]));
    const sources = createIslandAscentSources(world);
    expect(sources.map(source => source.id)).toEqual([0, 1]);
    expect(sources[0].origin).toEqual(sources[1].origin);
  });

  it('rejects malformed source directions, anchors, land, levels and heights explicitly', () => {
    const world = fixture({ x: 1, y: 0 });
    expect(() => createIslandAscentSources({ ...world, elevations: undefined })).toThrow();
    for (const change of [
      (copy: World) => { copy.ramps![0].direction = { x: 1, y: 1 }; },
      (copy: World) => { copy.ramps![0].direction = { x: -1, y: 0 }; },
      (copy: World) => { copy.ramps![0].lowCell.y++; },
      (copy: World) => { copy.ramps![0].highCell.x = -1; },
      (copy: World) => { copy.ramps![0].lowCell = { ...copy.ramps![0].highCell }; },
      (copy: World) => { copy.cells[20 * copy.width + 20] = 0; },
      (copy: World) => { copy.cells[20 * copy.width + 23] = 0; },
      (copy: World) => { copy.elevations![20 * copy.width + 23] = 2; },
      (copy: World) => { copy.heights[20 * copy.width + 20] = 0; },
      (copy: World) => { copy.elevationHeights = [0, 8]; },
      (copy: World) => { copy.elevationHeights = [0, 16, 8]; },
    ]) {
      const copy = structuredClone(world);
      change(copy);
      const before = structuredClone(copy);
      expect(() => createIslandAscentSources(copy)).toThrow();
      expect(copy).toEqual(before);
    }
  });
});
