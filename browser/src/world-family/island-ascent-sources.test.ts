import { describe, expect, it } from 'vitest';
import { createIslandAscentSources } from './core/island-ascents';
import { buildIslandLandform } from './core/island-landform';
import { generateTerracedIslandWorld } from './core/island-terraces';
import { generateIslandWorld } from './core/world';
import type { World } from './core/contracts';

const seeds = [...new Set([...Array.from({ length: 128 }, (_, seed) => seed),
  153025, 12, 77, 91, 902479, 71])];

function checkReservations(world: World): void {
  const sources = createIslandAscentSources(world), size = world.tileSize;
  expect(sources).toHaveLength(world.ramps!.length);
  for (const source of sources) {
    const ramp = world.ramps![source.id];
    expect(source.origin).toEqual({ x: (ramp.highCell.x + 0.5) * size, y: (ramp.highCell.y + 0.5) * size });
    expect({
      x: source.origin.x + source.direction.x * source.length,
      y: source.origin.y + source.direction.y * source.length,
    }).toEqual({ x: (ramp.lowCell.x + 0.5) * size, y: (ramp.lowCell.y + 0.5) * size });
    expect(source.sections.map(section => section.role)).toEqual(['pocket', 'slope', 'pocket']);
    expect(source.sections.every(section => section.fromWidth === size * 2 && section.toWidth === size * 2)).toBe(true);
    expect(source.sections[0].to - source.sections[0].from).toBe(size / 2);
    expect(source.sections.at(-1)!.to - source.sections.at(-1)!.from).toBe(size / 2);
    expect(source).not.toHaveProperty('stepCount');
  }
}

describe('island ascent reservations are not rendered connections', () => {
  it.each([
    ['source', generateIslandWorld],
    ['terraces', generateTerracedIslandWorld],
  ] as const)('preserves raw connections across %s seeds without stair fitting', (_, generate) => {
    const failures: string[] = [];
    for (const seed of seeds) {
      try {
        checkReservations(generate(seed));
      } catch (error) {
        failures.push(`${seed}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    expect(failures).toEqual([]);
  }, 120000);

  it.each([12, 41, 71, 77, 91, 153025, 902479])('never renders unconverted sources when natural ascent is disabled: seed %i', seed => {
    const world = generateTerracedIslandWorld(seed), before = structuredClone(world);
    const island = buildIslandLandform(world, { naturalAscent: false });
    expect(island.ascents).toEqual([]);
    expect(island.triangles.every(triangle => triangle.ascentId === undefined)).toBe(true);
    expect(world).toEqual(before);
  });
});
