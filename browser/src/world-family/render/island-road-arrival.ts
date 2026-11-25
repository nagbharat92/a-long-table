import type { Point } from '../core/contracts';
import type { LandRaster } from './landform-study';
import { pixelMaskDistances } from './pixel-mask';
import { fitRoadArrival } from './island-road-layout';

export const UPLAND_ARRIVAL_CLEARANCE_WIDTHS = 2.5;

export function planIslandRoadArrival(
  summit: Point, outward: Point, upperLevel: number, upperHeight: number,
  width: number, height: number, raster: Pick<LandRaster, 'depth' | 'levels'>,
  isGrass: (x: number, y: number) => boolean, roadWidth: number,
): Point[] | undefined {
  const blocked = Uint8Array.from(raster.depth, (z, i) => Number(
    i % width === 0 || i % width === width - 1 || i < width || i >= width * (height - 1)
    || Math.abs(z - upperHeight) > 1e-7 || raster.levels[i] !== upperLevel
    || !isGrass(i % width + 0.5, Math.floor(i / width) + 0.5),
  ));
  const distances = pixelMaskDistances(width, height, blocked, roadWidth * 6);
  const indexAt = (point: Point) => point.x < 0 || point.y < 0 || point.x >= width || point.y >= height
    ? -1 : Math.floor(point.y) * width + Math.floor(point.x);
  const clearance = (point: Point) => {
    const index = indexAt(point);
    return index < 0 ? 0 : distances[index] - 0.75;
  };
  const ahead = (point: Point) => (point.x - summit.x) * outward.x + (point.y - summit.y) * outward.y;
  const margin = roadWidth / 2 + 0.5, arrivalMargin = roadWidth * UPLAND_ARRIVAL_CLEARANCE_WIDTHS;
  const segmentFits = (a: Point, b: Point) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
    for (let step = 0; step <= steps; step++) {
      if (clearance({ x: a.x + (b.x - a.x) * step / steps, y: a.y + (b.y - a.y) * step / steps }) < margin) return false;
    }
    return true;
  };
  const reach = roadWidth * 12;
  const candidates: { point: Point; score: number }[] = [];
  for (let y = Math.max(1, Math.floor((summit.y - reach) / 2) * 2 + 1); y < Math.min(height - 1, summit.y + reach); y += 2) {
    for (let x = Math.max(1, Math.floor((summit.x - reach) / 2) * 2 + 1); x < Math.min(width - 1, summit.x + reach); x += 2) {
      const point = { x, y }, distance = Math.hypot(x - summit.x, y - summit.y), room = clearance(point);
      if (distance < roadWidth * 2 || distance > reach || ahead(point) < roadWidth || room < arrivalMargin) continue;
      candidates.push({ point, score: Math.abs(distance - roadWidth * 5) * 0.4 - Math.min(room, roadWidth * 4) });
    }
  }
  let best: { points: Point[]; score: number } | undefined;
  for (const candidate of candidates.sort((a, b) => a.score - b.score)) {
    if (best && candidate.score >= best.score) break;
    const arrival = candidate.point;
    let fits = true;
    for (let y = Math.floor(arrival.y - arrivalMargin); y <= Math.ceil(arrival.y + arrivalMargin) && fits; y++) {
      for (let x = Math.floor(arrival.x - arrivalMargin); x <= Math.ceil(arrival.x + arrivalMargin); x++) {
        const distance = Math.hypot(Math.max(x - arrival.x, 0, arrival.x - x - 1),
          Math.max(y - arrival.y, 0, arrival.y - y - 1));
        if (distance >= arrivalMargin) continue;
        const index = indexAt({ x, y });
        if (index < 0 || blocked[index]) { fits = false; break; }
      }
    }
    if (!fits) continue;
    const curve = fitRoadArrival(summit, outward, arrival, roadWidth, segmentFits);
    if (!curve) continue;
    const score = candidate.score + curve.turn * roadWidth + Math.max(0, roadWidth * 3 - curve.radius)
      + Math.max(0, curve.length - roadWidth * 5) * 0.2;
    if (!best || score < best.score) best = { points: curve.points, score };
  }
  return best?.points;
}
