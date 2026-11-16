import type { Point } from '../core/contracts';
import { createGroundBeachClearance } from './island-ground-mask';

/** Close only small reentrant corners in the combined beach/road silhouette. */
export function roundBeachRoadJunctions(
  width: number, height: number, coverage: Uint8Array, sand: Uint8Array,
  allowed: (x: number, y: number) => boolean, mouths: readonly Point[], roadWidth: number,
): void {
  const radius = roadWidth * 0.75;
  const roadDistance = createGroundBeachClearance(width, height, Uint8Array.from(coverage, value => Number(value > 0)));
  const unionDistance = createGroundBeachClearance(width, height,
    Uint8Array.from(coverage, (value, i) => Number(value >= 128 || sand[i])));
  const outside = Uint8Array.from(coverage, (_, i) => {
    const x = i % width + 0.5, y = Math.floor(i / width) + 0.5;
    return Number(!sand[i] && (!allowed(x, y) || unionDistance({ x, y, z: 0 }) > radius));
  });
  const inside = createGroundBeachClearance(width, height, outside);
  for (const mouth of mouths) {
    const extent = roadWidth * 4;
    for (let y = Math.max(0, Math.floor(mouth.y - extent)); y <= Math.min(height - 1, Math.ceil(mouth.y + extent)); y++) {
      for (let x = Math.max(0, Math.floor(mouth.x - extent)); x <= Math.min(width - 1, Math.ceil(mouth.x + extent)); x++) {
        const index = y * width + x, point = { x: x + 0.5, y: y + 0.5, z: 0 };
        if (sand[index] || !allowed(point.x, point.y) || roadDistance(point) > radius) continue;
        const value = Math.max(0, Math.min(1, inside(point) - radius));
        coverage[index] = Math.max(coverage[index], Math.round(value * 255));
      }
    }
  }
}
