import type { LandVertex } from '../core/landform-study';
import type { IslandMaterial, TextureColor } from './island-textures';
import type { SurfaceNormal } from './surface-projection';
import type { IslandGPUFinish } from './island-orbit-renderer';

/** Optional, route-owned color treatment. Geometry and lighting remain authoritative. */
export interface IslandTreatment {
  readonly id: string;
  terrain(color: TextureColor, material: IslandMaterial | 'road', point: LandVertex, normal: SurfaceNormal): TextureColor;
  foliage(color: TextureColor, x: number, y: number): TextureColor;
  water(color: TextureColor, x: number, y: number): TextureColor;
  /** Defines studyWater(vec3 color, vec2 worldPoint), with colors in 0..1. */
  readonly waterGLSL: string;
}

export interface IslandTreatmentControl {
  current(): IslandTreatment | undefined;
  connect(redraw: () => void): void;
  readonly finish?: IslandGPUFinish;
  connectFinish?(redraw: () => boolean): void;
  parameters?(): URLSearchParams;
}
