import { describe, expect, it } from 'vitest';
import type { World } from './core/contracts';
import { createIslandGroundField, type GroundInfluences } from './render/island-ground-field';
import { createIslandGroundField as createLegacyGroundField } from '../render/island-ground-field';

function fixture(): World {
  const width = 32, height = 24;
  const world: World = {
    width, height, tileSize: 4, seed: 42, seaLevel: 0,
    generatorVersion: 'ground-wear-fixture', provenance: 'test-fixture',
    cells: new Uint8Array(width * height).fill(1),
    heights: new Float32Array(width * height).fill(0.35),
    elevations: new Uint8Array(width * height),
    rampIds: new Int32Array(width * height).fill(-1),
    cliffCells: new Uint8Array(width * height),
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const index = y * width + x;
    if (!x || !y || x === width - 1 || y === height - 1) {
      world.cells[index] = 0;
      world.heights[index] = -0.5;
    }
    if (x >= 4 && x <= 8 && y >= 4 && y <= 8) world.elevations![index] = 1;
  }
  world.rampIds![12 * width + 12] = 0;
  world.rampIds![17 * width + 23] = 1;
  return world;
}

function points(world: World): [number, number][] {
  const result: [number, number][] = [[50, 50], [94, 70]];
  for (let y = 0; y < world.height; y += 3) for (let x = 0; x < world.width; x += 3) {
    result.push([(x + 0.3) * world.tileSize, (y + 0.7) * world.tileSize]);
  }
  return result;
}

describe('optional source-connection ground wear', () => {
  it('disables only ramp wear, exactly matching a world with cleared ramp IDs', () => {
    const world = fixture(), before = structuredClone(world), cleared = structuredClone(world);
    cleared.rampIds!.fill(-1);
    const disabled = createIslandGroundField(world, { sourceConnectionWear: false });
    const reference = createIslandGroundField(cleared);
    for (const [x, y] of points(world)) expect(disabled.sample(x, y)).toEqual(reference.sample(x, y));
    expect(world).toEqual(before);
  });

  it('preserves enabled-by-default wear and the unchanged legacy ground field', () => {
    const world = fixture();
    const defaults = createIslandGroundField(world);
    const enabled = createIslandGroundField(world, { sourceConnectionWear: true });
    const disabled = createIslandGroundField(world, { sourceConnectionWear: false });
    const legacy = createLegacyGroundField(world);
    for (const [x, y] of points(world)) {
      expect(defaults.sample(x, y)).toEqual(enabled.sample(x, y));
      expect(defaults.sample(x, y)).toEqual(legacy.sample(x, y));
    }
    expect(defaults.sample(50, 50).earth).toBeGreaterThan(disabled.sample(50, 50).earth);
    expect(defaults.sample(50, 50).moss).toBeLessThan(disabled.sample(50, 50).moss);
  });

  it.each(['canopy', 'disturbance', 'both'] as const)(
    'retains explicit %s influences when source wear is disabled', kind => {
      const world = fixture(), cleared = structuredClone(world);
      cleared.rampIds!.fill(-1);
      const influences: GroundInfluences = {};
      if (kind !== 'disturbance') influences.canopy = new Float32Array(world.cells.length).fill(0.75);
      if (kind !== 'canopy') influences.disturbance = new Float32Array(world.cells.length).fill(1);
      const before = structuredClone({ world, influences });
      const disabled = createIslandGroundField(world, { ...influences, sourceConnectionWear: false });
      const reference = createIslandGroundField(cleared, influences);
      const unmodified = createIslandGroundField(world, { sourceConnectionWear: false });
      for (const [x, y] of points(world)) expect(disabled.sample(x, y)).toEqual(reference.sample(x, y));
      if (influences.canopy) expect(disabled.sample(50, 50).shelter).toBeGreaterThan(unmodified.sample(50, 50).shelter);
      if (influences.disturbance) expect(disabled.sample(50, 50).earth).toBeGreaterThan(unmodified.sample(50, 50).earth);
      expect({ world, influences }).toEqual(before);
    },
  );
});
