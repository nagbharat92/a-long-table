import type { Point } from '../core/contracts';

export interface BeachRoadMouth {
  boundary: Point;
  outward: Point;
  points: readonly Point[];
  inlandLength: number;
  sandLength: number;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (value: number) => Math.max(0, Math.min(1, value));

export function beachRoadNormal(boundary: Point, isBeach: (x: number, y: number) => boolean): Point | undefined {
  let x = 0, y = 0;
  for (let dy = -6; dy <= 6; dy += 2) for (let dx = -6; dx <= 6; dx += 2) {
    if (dx * dx + dy * dy > 36 || !isBeach(boundary.x + dx, boundary.y + dy)) continue;
    x += dx;
    y += dy;
  }
  const length = Math.hypot(x, y);
  return length > 1e-7 ? { x: x / length, y: y / length } : undefined;
}

export function createBeachRoadMouth(
  start: Point, next: Point, boundary: Point, outward: Point, width: number,
  isDrySand: (x: number, y: number) => boolean,
): BeachRoadMouth {
  const length = distance(start, boundary), heading = distance(start, next);
  const control = Math.min(length * 0.4, width * 1.5);
  const a = heading ? { x: start.x - (next.x - start.x) / heading * control,
    y: start.y - (next.y - start.y) / heading * control } : start;
  const b = { x: boundary.x - outward.x * control, y: boundary.y - outward.y * control };
  const steps = Math.max(2, Math.ceil(length * 2));
  const points = Array.from({ length: steps + 1 }, (_, step) => {
    const t = step / steps, s = 1 - t;
    return { x: s ** 3 * start.x + 3 * s * s * t * a.x + 3 * s * t * t * b.x + t ** 3 * boundary.x,
      y: s ** 3 * start.y + 3 * s * s * t * a.y + 3 * s * t * t * b.y + t ** 3 * boundary.y };
  });
  let sandLength = 0;
  for (let d = 0.5; d <= width * 2; d += 0.5) {
    const point = { x: boundary.x + outward.x * d, y: boundary.y + outward.y * d };
    if (!isDrySand(point.x, point.y)) break;
    points.push(point);
    sandLength = d;
  }
  const inlandLength = points.slice(1, steps + 1)
    .reduce((sum, point, i) => sum + distance(points[i], point), 0);
  return { boundary, outward, points, inlandLength, sandLength };
}

/** Quarter-circle fillets meet the road and the beach boundary tangentially. */
export function beachRoadRadius(inland: number, width: number): number {
  const radius = width * 2, remaining = radius - Math.max(0, Math.min(radius, inland));
  return width / 2 + radius - Math.sqrt(radius * radius - remaining * remaining);
}

export function beachRoadProfile(
  mouth: BeachRoadMouth, along: number, across: number, width: number,
  inland = mouth.inlandLength - along,
) {
  if (along > mouth.inlandLength + 1e-7) return 0;
  return clamp((beachRoadRadius(inland, width) - Math.abs(across)) / 0.75);
}

export function visitBeachRoadMouth(
  mouth: BeachRoadMouth, width: number, inlandAt: (x: number, y: number) => number,
  visit: (x: number, y: number, coverage: number) => boolean,
): boolean {
  let travelled = 0;
  for (let i = 1; i < mouth.points.length && travelled < mouth.inlandLength - 1e-7; i++) {
    const a = mouth.points[i - 1], b = mouth.points[i], dx = b.x - a.x, dy = b.y - a.y;
    const length = distance(a, b), squared = length * length, extent = width * 2.5;
    if (!length) continue;
    for (let y = Math.floor(Math.min(a.y, b.y) - extent); y <= Math.ceil(Math.max(a.y, b.y) + extent); y++) {
      for (let x = Math.floor(Math.min(a.x, b.x) - extent); x <= Math.ceil(Math.max(a.x, b.x) + extent); x++) {
        const t = clamp(((x + 0.5 - a.x) * dx + (y + 0.5 - a.y) * dy) / squared);
        const across = Math.hypot(x + 0.5 - a.x - dx * t, y + 0.5 - a.y - dy * t);
        const value = beachRoadProfile(mouth, travelled + length * t, across, width, inlandAt(x + 0.5, y + 0.5));
        if (value > 0 && !visit(x, y, value)) return false;
      }
    }
    travelled += length;
  }
  return true;
}

export function beachRoadSand(inland: number, edge: number, width: number, variation = 0): number {
  const reach = width * (4 + clamp(edge)) + variation;
  const t = clamp((inland - 1) / reach);
  return 1 - t * t * (3 - 2 * t);
}
