import { DEFAULT_BEACH_SETTINGS } from './beach-settings';
import { DEFAULT_CLIFF_SETTINGS } from './cliff-settings';
import { createCoastGpu } from './lowlands';
import type { SeaFogFrame } from './lowlands/sea-fog';
import { BEACH_PALETTE } from './palettes';
import { DEFAULT_SEABED_SETTINGS } from './seabed-settings';
import { DEFAULT_GROUND_COLOR, groundColorRgb } from './settings';

export { createTextureLowlands, LOWLANDS_DEFAULTS } from './lowlands';
export { COAST_BUFFER_SCALE } from './lowlands/coast-gpu';
export { fitSeaFogView, readSeaFog, persistSeaFog } from './lowlands/sea-fog';
export { createSeaFogControls } from './sea-fog-controls';
export { readWaves, persistWaves, wavesAnimating } from '../water-plane/wave-settings';
export { createWaveControls } from '../water-plane/wave-controls';

const ground = groundColorRgb(DEFAULT_GROUND_COLOR);
const beach = { ...DEFAULT_BEACH_SETTINGS, colors: BEACH_PALETTE.map(() => BEACH_PALETTE[2]) };
const seabed = { ...DEFAULT_SEABED_SETTINGS, dither: 0 };
const cliffs = { ...DEFAULT_CLIFF_SETTINGS, rimReach: 0 };
export const LOWLANDS_FLOOR = groundColorRgb(seabed.colors[0]);

export function createFlatLowlandsTerrain(canvas: HTMLCanvasElement, onLost: () => void) {
  const gpu = createCoastGpu(canvas, onLost, true, true);
  return {
    upload: gpu.upload,
    destroy: gpu.destroy,
    render(
      frame: Parameters<typeof gpu.render>[0], camera: Parameters<typeof gpu.render>[1],
      plan: boolean, settings: Parameters<typeof gpu.render>[3], sun: Parameters<typeof gpu.render>[5],
      showSeabed: boolean, strait: Parameters<typeof gpu.render>[7],
      beaches: boolean, water: Parameters<typeof gpu.render>[12], fog?: SeaFogFrame, waves?: Parameters<typeof gpu.render>[14],
    ) {
      gpu.render(frame, camera, plan, settings, ground, sun, showSeabed, strait,
        false, cliffs, seabed, beaches ? beach : { ...beach, reach: 0 }, water, fog, waves);
    },
  };
}
