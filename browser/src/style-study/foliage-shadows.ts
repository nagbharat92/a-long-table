import { coverage, qualityMask } from '../foliage-family/core/tree-shadow-study';
import type { LandVertex } from '../world-family/core/landform-study';
import type { IslandSun } from '../world-family/render/island-sun';
import type { FoliageGround, FoliagePlacement } from './foliage-scatter';

export interface ShadowSprite {
  canvas: Pick<HTMLCanvasElement, 'width' | 'height'>;
  pixels: Uint8ClampedArray;
  baseline: number;
}

/** Project the approved cutout, facing the light rather than the camera, onto its support plane. */
export function treeShadowPoint(p: FoliagePlacement, across: number, height: number, direction: IslandSun['direction']): LandVertex {
  const horizontal = Math.hypot(direction.x, direction.y);
  const ux = horizontal > 0 ? -direction.y / horizontal : 1;
  const uy = horizontal > 0 ? direction.x / horizontal : 0;
  return {
    x: p.x + across * ux - height * direction.x / direction.z,
    y: p.y + across * uy - height * direction.y / direction.z,
    z: p.z,
  };
}

/** World-space masks reuse the tree study's hard/filtered/contact and quality sampling. */
export function prepareFoliageShadows(placements: readonly FoliagePlacement[], ground: FoliageGround,
  spriteFor: (p: FoliagePlacement) => ShadowSprite, sun: IslandSun): (point: LandVertex) => number {
  if (!sun.settings.intensity || !sun.settings.shadowStrength) return () => 1;
  const { width, height } = ground;
  const masks = new Map<number, Uint16Array>();
  for (const p of placements) {
    if (p.kind !== 'tree') continue;
    const sprite = spriteFor(p);
    let mask = masks.get(p.z);
    if (!mask) { mask = new Uint16Array(width * height); masks.set(p.z, mask); }
    for (let y = 0; y < Math.min(sprite.baseline, sprite.canvas.height); y++) {
      const elevation = (sprite.baseline - y) * p.scale;
      for (let x = 0; x < sprite.canvas.width; x++) {
        if (sprite.pixels[(y * sprite.canvas.width + x) * 4 + 3] < 128) continue;
        const point = treeShadowPoint(p, (x + 0.5 - sprite.canvas.width / 2) * p.scale, elevation, sun.direction);
        const ix = Math.floor(point.x), iy = Math.floor(point.y);
        if (ix < 0 || iy < 0 || ix >= width || iy >= height) continue;
        if (ground.at(ix + 0.5, iy + 0.5)?.z !== p.z) continue;
        const index = iy * width + ix;
        mask[index] = Math.max(mask[index], Math.ceil(elevation));
      }
    }
  }
  masks.forEach((mask, z) => masks.set(z, qualityMask(mask, width, height, sun.settings.mapSize)));
  return point => {
    const site = ground.at(point.x, point.y);
    if (!site || Math.abs(site.z - point.z) > 0.01) return 1;
    const mask = masks.get(site.z);
    if (!mask) return 1;
    return 1 - coverage(mask, width, height, Math.floor(point.x), Math.floor(point.y), sun.settings);
  };
}
