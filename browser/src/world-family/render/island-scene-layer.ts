import type { IslandLandform } from '../core/island-landform';
import type { LandCamera, LandProjection, LandVertex } from '../core/landform-study';
import type { createIslandEnvironment, IslandViewport } from './island-environment';
import type { LandDiagnostics } from './landform-diagnostics';
import type { LandRaster } from './landform-study';

/** Optional study-owned content, drawn into the terrain's depth-tested scene. */
export interface IslandSceneLayer {
  prepare?(diagnostics: LandDiagnostics): void;
  groundVisibility?(point: LandVertex): number;
  drawGPU(gl: WebGLRenderingContext, projection: LandProjection, viewport: IslandViewport,
    camera: LandCamera, range: number, diagnostics: LandDiagnostics): void;
  paintCPU(image: ImageData, raster: LandRaster, projection: LandProjection,
    camera: LandCamera, diagnostics: LandDiagnostics): void;
  snapshot(): Readonly<Record<string, unknown>>;
  destroy(): void;
}

export type IslandSceneLayerFactory = (
  island: IslandLandform, environment: ReturnType<typeof createIslandEnvironment>,
) => IslandSceneLayer;
