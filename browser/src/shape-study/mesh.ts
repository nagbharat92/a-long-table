import { generateIslandLandform } from '../world-family/core/island-landform';
import { activeIslandLandTriangles } from '../world-family/core/island-layers';

export type ShapeStudy = 'base' | 'uplands';

export function generateShapeMesh(seed: number, layer: ShapeStudy) {
  return shapeMeshForIsland(generateIslandLandform(seed), layer);
}

export function shapeMeshForIsland(island: ReturnType<typeof generateIslandLandform>, layer: ShapeStudy) {
  return activeIslandLandTriangles(island, {
    base: layer === 'base',
    uplands: layer === 'uplands',
    beaches: false,
  });
}
