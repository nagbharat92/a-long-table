import { seededRandom } from '../../world-family/core/random';
import { BEACH_WAVE_OFFSHORE } from '../../world-family/render/island-beach-wash';
import type { LaunchPath } from './shore-guides';
import type { traceShore } from './shore-contour';

type Site = { x: number; y: number; distance: number; inland: number; gap: number; support: number };
// The original profile first lifts the crest at front + 0.9, just inside the outer fade.
export const SURF_LAUNCH_DISTANCE = 15.9;
export const ROCK_FIELD_REACH = 3;

export function bakeShoreWaveField(shore: ReturnType<typeof traceShore>, width: number, height: number,
  seed: number, paths: LaunchPath[]) {
  const first = new Float32Array(width * height * 4);
  const second = new Float32Array(first.length);
  const land = new Uint8Array(width * height);
  const phaseStart = seededRandom(seed ^ 0x71a39f)();
  for (const [index, { stations, closed }] of paths.entries()) {
    const phase = Math.floor(256 * ((phaseStart + index * 0.61803398875) % 1));
    const sections = stations.map(({ x, y, launchX, launchY, inland, support }) => {
      const dx = launchX - x, dy = launchY - y;
      const gap = Math.hypot(dx, dy);
      const outer = BEACH_WAVE_OFFSHORE / SURF_LAUNCH_DISTANCE;
      const run = inland / Math.max(0.01, gap);
      const p = { x, y, inland, gap, support, distance: 0 };
      return [
        p,
        { ...p, x: launchX, y: launchY, distance: SURF_LAUNCH_DISTANCE },
        { ...p, x: x + dx * outer, y: y + dy * outer, distance: BEACH_WAVE_OFFSHORE },
        { ...p, x: x - dx * run, y: y - dy * run, distance: -inland },
      ];
    });
    for (let i = 1; i < sections.length + Number(closed); i++) {
      const [a, blueA, outerA, innerA] = sections[i - 1], [b, blueB, outerB, innerB] = sections[i % sections.length];
      raster(a, b, blueB);
      raster(a, blueB, blueA);
      raster(blueA, blueB, outerB);
      raster(blueA, outerB, outerA);
      raster(a, innerB, b);
      raster(a, innerA, innerB);
    }

    function raster(a: Site, b: Site, c: Site) {
      const dx = b.x - a.x, dy = b.y - a.y, ex = c.x - a.x, ey = c.y - a.y;
      const det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-5) return;
      const maxX = Math.min(width, Math.ceil(Math.max(a.x, b.x, c.x)));
      const maxY = Math.min(height, Math.ceil(Math.max(a.y, b.y, c.y)));
      const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
      for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))); y < maxY; y++) {
        const py = y + 0.5 - a.y;
        for (let x = minX; x < maxX; x++) {
          const px = x + 0.5 - a.x;
          const v = (px * ey - py * ex) / det, w = (dx * py - dy * px) / det, u = 1 - v - w;
          if (Math.min(u, v, w) < -1e-6) continue;
          const distance = u * a.distance + v * b.distance + w * c.distance;
          const weight = u * a.support + v * b.support + w * c.support;
          if (weight < 1 / 255) continue;
          const index = y * width + x;
          if (!land[index]) land[index] = shore.onLand(x + 0.5, y + 0.5) ? 2 : 1;
          if ((land[index] === 2) !== (distance < 0)) continue;
          const at = 4 * index;
          const value = phase + weight * 0.5;
          // Keep the strongest two approaches independently. A crossing doesn't splice phases
          // or stack both crests; the existing mesh takes whichever is higher at this sample.
          const score = priority(distance, value);
          const same = Math.floor(first[at + 2]) === phase && first[at + 2] !== phase ? first
            : Math.floor(second[at + 2]) === phase && second[at + 2] !== phase ? second : undefined;
          let layer = same;
          if (!layer) layer = priority(first[at], first[at + 2]) <= priority(second[at], second[at + 2]) ? first : second;
          if (score <= priority(layer[at], layer[at + 2])) continue;
          layer[at] = distance;
          layer[at + 1] = u * a.inland + v * b.inland + w * c.inland;
          layer[at + 2] = value;
          layer[at + 3] = u * a.gap + v * b.gap + w * c.gap;
        }
      }
    }
  }
  const vertices: number[] = [];
  for (let y = 0; y + 1 < height; y++) for (let x = 0; x + 1 < width; x++) {
    const i = 4 * (y * width + x) + 2, j = i + 4 * width;
    if (!(first[i] || first[i + 4] || first[j] || first[j + 4] ||
          second[i] || second[i + 4] || second[j] || second[j + 4])) continue;
    const a = x + 0.5, b = y + 0.5;
    vertices.push(a,b,a + 1,b,a,b + 1, a + 1,b,a + 1,b + 1,a,b + 1);
  }
  return { first, second, rock: bakeRockContact(shore, width, height), width, height, vertices: new Float32Array(vertices) };
}

function priority(distance: number, site: number) {
  const weight = site % 1;
  return weight === 0 ? 0 : weight * (1 - 0.025 * Math.max(distance, 0)) + Number(distance < 0);
}

function bakeRockContact({ edges }: Pick<ReturnType<typeof traceShore>, 'edges'>, width: number, height: number) {
  const rock = new Uint8Array(width * height * 2).fill(255);
  for (const { a, b, length } of edges) {
    const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length, reach = ROCK_FIELD_REACH;
    const maxX = Math.min(width, Math.ceil(Math.max(a.x, b.x) + reach));
    const maxY = Math.min(height, Math.ceil(Math.max(a.y, b.y) + reach));
    const minX = Math.max(0, Math.floor(Math.min(a.x, b.x) - reach));
    for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - reach)); y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        const px = x + 0.5 - a.x, py = y + 0.5 - a.y;
        const t = Math.max(0, Math.min(length, px * dx + py * dy));
        const d = Math.round(255 / reach * Math.hypot(px - t * dx, py - t * dy));
        const at = 2 * (y * width + x);
        if (d >= rock[at]) continue;
        rock[at] = d;
        rock[at + 1] = a.sand && b.sand ? 0 : 255;
      }
    }
  }
  return rock;
}
