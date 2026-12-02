import { generateIslandLandform } from '../../world-family/core/island-landform';
import { activeIslandLandTriangles } from '../../world-family/core/island-layers';
import { carveBaseCoast } from '../../shape-study/base-coast';
import type { CoastSettings } from './coast-settings';
import { planCoastStrait } from '../../shape-study/coast-strait';

export { createCoastGpu } from './coast-gpu';

// Standalone Lowlands v2, from terrain-components/browser/src/terrain/lowlands.ts.
export const LOWLANDS_DEFAULTS: Readonly<CoastSettings> = Object.freeze({
  grid: 2, variation: 4, size: 19, seed: 144,
  coverage: 100, lobe: 18, reach: 16, channel: 2, beach: 10,
  relief: 8, heightScale: 24, spread: 75, pixel: 100, mesh: 4,
  taper: 4, ledge: 1, beachWidth: 0,
  shelfWidth: 18, shelfDepth: 2.5, shelfCount: 3, shelfFlow: 65, shelfBreakup: 100,
  reefCoverage: 100, reefGap: 1,
});

export function createTextureLowlands(seed: number) {
  const island = generateIslandLandform(seed);
  const { world } = island;
  const coast = carveBaseCoast(world);
  return {
    triangles: activeIslandLandTriangles(island, { base: true, uplands: false, beaches: false }),
    ...coast,
    world,
    beachCells: island.beach.landSurfaces,
    strait: planCoastStrait({ ...world, cells: coast.land }),
  };
}
