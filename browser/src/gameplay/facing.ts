import type { LandVertex } from '../world-family/core/landform-study';

export function islandFacingTarget<T extends { x: number; y: number }>(anchor: T, centerlineX: number): T {
  return { ...anchor, x: centerlineX };
}

export function mirrorToward(anchor: LandVertex, target: LandVertex, project: (point: LandVertex) => { x: number },
  native: 'left' | 'right' = 'right') {
  const dx = project(target).x - project(anchor).x;
  const tolerance = Math.hypot(target.x - anchor.x, target.y - anchor.y) * 1e-6;
  // Two-sided sprites keep their authored pose when the direction is edge-on.
  return native === 'right' ? dx < -tolerance : dx > tolerance;
}
