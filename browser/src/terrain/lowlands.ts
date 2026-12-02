import { carveBaseCoast } from '../shape-study/base-coast';
import { defaultCoastSettings, readCoastSettings, type CoastSettings } from '../shape-study/coast-settings';
import { planCoastStrait } from '../shape-study/coast-strait';
import { generateIslandLandform } from '../world-family/core/island-landform';
import { activeIslandLandTriangles } from '../world-family/core/island-layers';
import { defineTerrainComponent } from './component';

function generateLowlandsV1(seed: number) {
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

export const LOWLANDS_REVISION_PARAM = 'lowlandsRevision';
export const LOWLANDS_BASELINE_REVISION = 'v1';
const reviewedDefaults: Readonly<CoastSettings> = Object.freeze({
  grid: 2, variation: 4, size: 19, seed: 144,
  coverage: 100, lobe: 18, reach: 16, channel: 2, beach: 10,
  relief: 8, heightScale: 24, spread: 75, pixel: 100, mesh: 4,
  taper: 4, ledge: 1, beachWidth: 0,
  shelfWidth: 18, shelfDepth: 2.5, shelfCount: 3, shelfFlow: 65, shelfBreakup: 100,
  reefCoverage: 100, reefGap: 1,
});
export const lowlands = defineTerrainComponent<CoastSettings, ReturnType<typeof generateLowlandsV1>>(
  'Lowlands',
  'v2',
  {
    v1: { defaults: defaultCoastSettings, generate: generateLowlandsV1 },
    v2: { defaults: reviewedDefaults, generate: generateLowlandsV1 },
  },
);

export function resolveLowlands(params: URLSearchParams) {
  return lowlands.resolve(params.get(LOWLANDS_REVISION_PARAM) ?? undefined);
}

export function readLowlandsSettings(params: URLSearchParams, revision = resolveLowlands(params)) {
  return readCoastSettings(params, revision.defaults);
}

export function readLowlandsPresentation(params: URLSearchParams, source = resolveLowlands(params).id) {
  const defaultOblique = source === 'v2';
  return {
    projection: (params.has('coastView') ? params.get('coastView') === 'oblique' : defaultOblique)
      ? 'oblique' as const : 'plan' as const,
    showSeabed: params.has('coastSeabed') ? params.get('coastSeabed') === '1' : source === 'v2',
  };
}
