import { describe, expect, it } from 'vitest';
import { generateIslandLandform } from './core/island-landform';
import { createIslandEnvironment } from './render/island-environment';
import { DEFAULT_SETTLEMENT_SETTINGS } from './render/island-settlements';

describe('settlement study integration', () => {
  it.each([902479, 5])('preserves terrain, roads and materials on seed %i', seed => {
    const island = generateIslandLandform(seed), before = structuredClone(island);
    const baseline = createIslandEnvironment(island, undefined, undefined, { mainRoad: true });
    const marked = createIslandEnvironment(island, undefined, undefined,
      { mainRoad: true, settlements: DEFAULT_SETTLEMENT_SETTINGS });
    expect(marked.surface.settlements).toBeDefined();
    expect(marked.surface.settlements!.message.length).toBeGreaterThan(10);
    expect(marked.surface.mainRoad?.commons).toEqual(baseline.surface.mainRoad?.commons);
    expect(marked.surface.mainRoad?.routes).toEqual(baseline.surface.mainRoad?.routes);
    expect(JSON.stringify(marked.surface.mainRoad?.ascentRoad)).toBe(JSON.stringify(baseline.surface.mainRoad?.ascentRoad));
    expect(island).toEqual(before);
    const { width, height, tileSize } = island.world;
    for (let y = 0; y < height * tileSize; y += 7) for (let x = 0; x < width * tileSize; x += 7) {
      expect(marked.surface.material(x, y)).toBe(baseline.surface.material(x, y));
      expect(marked.surface.mainRoad?.coverage(x, y)).toBe(baseline.surface.mainRoad?.coverage(x, y));
    }
  });

  it('can show settlement envelopes without painting the hidden planning roads', () => {
    const island = generateIslandLandform(5);
    const environment = createIslandEnvironment(island, undefined, undefined, { settlements: DEFAULT_SETTLEMENT_SETTINGS });
    expect(environment.surface.mainRoad).toBeUndefined();
    expect(environment.surface.settlements).toBeDefined();
    expect(environment.surface.settlements!.circles.length).toBeGreaterThan(0);
    const plain = createIslandEnvironment(island);
    const view = { width: island.world.width * island.world.tileSize,
      height: island.world.height * island.world.tileSize, origin: { x: 0, y: 0 } };
    const marked = environment.render('plan', view).raster;
    const baseline = plain.render('plan', view).raster;
    expect(marked.depth).toEqual(baseline.depth);
    expect(marked.pixels.some((value, i) => value !== baseline.pixels[i])).toBe(true);
    const diagnostics = { regions: true };
    expect(environment.render('plan', view, undefined, diagnostics).raster.pixels)
      .toEqual(plain.render('plan', view, undefined, diagnostics).raster.pixels);
  });
});
