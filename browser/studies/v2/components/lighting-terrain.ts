import { lightingV2RenderInputs, type LightingV2Settings } from '../lighting-v2/settings';
import type { createFlatLowlandsTerrain } from './terrain-surface';

type Surface = ReturnType<typeof createFlatLowlandsTerrain>;
type Frame = Parameters<Surface['render']>;
type Scene = {
  frame: Frame[0];
  camera: Frame[1];
  plan: Frame[2];
  terrain: Frame[3];
  showSeabed: Frame[5];
  strait: Frame[6];
  beaches: Frame[7];
  water: Frame[8];
  fog?: Frame[9];
  waves?: Frame[10];
};

export function renderLightingV2Terrain(surface: Surface, scene: Scene, lighting: LightingV2Settings) {
  const { sun, castShadows, skyColor, ambientOcclusion, beachBounce } = lightingV2RenderInputs(lighting);
  return surface.render(scene.frame, scene.camera, scene.plan, scene.terrain, sun,
    scene.showSeabed, scene.strait, scene.beaches, scene.water, scene.fog, scene.waves,
    castShadows, skyColor, ambientOcclusion, beachBounce);
}
