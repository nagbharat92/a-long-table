import type { Point } from './geometry';

export type TextureCoverage = Readonly<{ enabled: boolean; distance: number; showFilled: boolean }>;
export const MAX_PADDING_DISTANCE = 12;
export const DEFAULT_TEXTURE_COVERAGE: TextureCoverage = { enabled: true, distance: 4, showFilled: false };
export const PARTIAL_BACKING_ALPHA_LIMIT = 128;
export const filledInk = [69, 244, 162] as const;

function terrainColor(rgba: Uint8ClampedArray, i: number) {
  const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
  if (g - r >= 8 && g - b >= 12) return 'grass';
  if (r - g >= 12 && g - b >= 6) return 'soil';
}

export function paddingMaterialGuard(rgba: Uint8ClampedArray, width: number, trace: readonly Point[]) {
  const segments = trace.slice(1).map((b, i) => ({ a: trace[i], b }));
  const point = (offset: number) => ({ x: (offset / 4) % width + .5, y: Math.floor(offset / (width * 4)) + .5 });
  const side = (a: Point, b: Point, p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  return (foreground: number, donor: number): boolean => {
    const front = terrainColor(rgba, foreground), back = terrainColor(rgba, donor);
    if (front && back && front !== back) return false;
    if (!segments.length) return true;
    const p = point(foreground), q = point(donor);
    return !segments.some(({ a, b }) => {
      if (Math.max(p.x, q.x) < Math.min(a.x, b.x) || Math.min(p.x, q.x) > Math.max(a.x, b.x) ||
        Math.max(p.y, q.y) < Math.min(a.y, b.y) || Math.min(p.y, q.y) > Math.max(a.y, b.y)) return false;
      return side(a, b, p) * side(a, b, q) <= 0 && side(p, q, a) * side(p, q, b) <= 0;
    });
  };
}

const offsets = Array.from({ length: 2 * MAX_PADDING_DISTANCE + 1 }, (_, i) => i - MAX_PADDING_DISTANCE)
  .flatMap(dy => Array.from({ length: 2 * MAX_PADDING_DISTANCE + 1 }, (_, i) => {
    const dx = i - MAX_PADDING_DISTANCE;
    return { dx, dy, distance: Math.hypot(dx, dy) };
  })).filter(p => p.distance <= MAX_PADDING_DISTANCE)
  .sort((a, b) => a.distance - b.distance || a.dy - b.dy || a.dx - b.dx);

/** Search reference texels, not viewport pixels. Cached hits never become donors. */
export function createEdgePadding(
  distance: number, width: number, height: number,
  donor: (surface: number, x: number, y: number) => number,
) {
  const radius = Math.max(0, Math.min(MAX_PADDING_DISTANCE, distance));
  const candidates = offsets.filter(p => p.distance <= radius);
  const bySurface = new Map<number, Map<number, { source: number; x: number; y: number } | null>>();
  return (surface: number, x: number, y: number, accept?: (source: number) => boolean) => {
    const column = Math.floor(x), row = Math.floor(y);
    if (!radius || column < 0 || column >= width || row < 0 || row >= height) return -1;
    if (accept) {
      // Unlike the hole-fill cache, material compatibility depends on the foreground sample.
      for (const { dx, dy } of candidates) {
        const px = column + dx + .5, py = row + dy + .5;
        if (Math.hypot(px - x, py - y) > radius) continue;
        const source = donor(surface, px, py);
        if (source >= 0 && accept(source)) return source;
      }
      return -1;
    }
    let cache = bySurface.get(surface);
    if (!cache) { cache = new Map(); bySurface.set(surface, cache); }
    const key = row * width + column;
    let hit = cache.get(key);
    if (hit === undefined) {
      hit = null;
      for (const { dx, dy } of candidates) {
        const px = column + dx + .5, py = row + dy + .5;
        const source = donor(surface, px, py);
        if (source < 0) continue;
        hit = { source, x: px, y: py };
        break;
      }
      cache.set(key, hit);
    }
    // Keep the continuous radius bound even when a fragment lands off the texel center.
    return hit && Math.hypot(hit.x - x, hit.y - y) <= radius ? hit.source : -1;
  };
}
