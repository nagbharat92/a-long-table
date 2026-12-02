import { describe, expect, it } from 'vitest';
import { scatterFoliage, type FoliageGround } from '../src/style-study/foliage-scatter';
import { foliageGround, foliageQuad, paintFoliageSprite } from '../src/style-study/foliage';
import { generateIslandLandform } from '../src/world-family/core/island-landform';
import { createIslandSurface } from '../src/world-family/render/island-surface';
import { createIslandShoreField } from '../src/world-family/render/island-shore-field';
import { prepareFoliageShadows, treeShadowPoint } from '../src/style-study/foliage-shadows';
import { createIslandSun, DEFAULT_SUN } from '../src/world-family/render/island-sun';

const ground: FoliageGround = {
  width: 300, height: 240,
  at(x, y) {
    if (x < 15 || y < 15 || x >= 285 || y >= 225 || (x >= 140 && x < 150)) return;
    return { x, y, z: y > 120 ? 16 : 0, level: y > 120 ? 1 : 0 };
  },
};

describe('style-only deterministic woodland scatter', () => {
  it('repeats a seed, varies another, keeps open space and respects footprint bounds and spacing', () => {
    const placements = scatterFoliage(902479, ground);
    expect(placements).toEqual(scatterFoliage(902479, ground));
    expect(placements).not.toEqual(scatterFoliage(902486, ground));
    expect(placements.filter(p => p.kind === 'tree').length).toBeGreaterThan(20);
    expect(placements.filter(p => p.kind === 'bush').length).toBeGreaterThan(20);
    for (const [i, p] of placements.entries()) {
      for (let dy = -Math.floor(p.radius); dy <= p.radius; dy++) {
        for (let dx = -Math.floor(p.radius); dx <= p.radius; dx++) {
          if (dx * dx + dy * dy > p.radius ** 2) continue;
          expect(ground.at(p.x + dx, p.y + dy)?.z).toBe(p.z);
        }
      }
      for (const other of placements.slice(i + 1)) {
        expect(Math.hypot(p.x - other.x, p.y - other.y)).toBeGreaterThanOrEqual(p.spacing! + other.spacing! + 0.5);
      }
    }
    expect(placements.reduce((sum, p) => sum + Math.PI * p.spacing! ** 2, 0) / (ground.width * ground.height)).toBeLessThan(0.3);
    expect(scatterFoliage(9, { ...ground, at: () => undefined })).toEqual([]);
  });

  it.each([902479, 902486, 5])('grounds seed %i on actual flat grass, never roads, commons, sand, slopes or cliffs', seed => {
    const island = generateIslandLandform(seed);
    const surface = createIslandSurface(island.world, createIslandShoreField(island.world), island.ascents,
      island.edges, island.beach, undefined, island.coast ?? island.cove, island.triangles, true, true);
    const sites = foliageGround(island, surface);
    const placements = scatterFoliage(seed, sites);
    expect(placements.length).toBeGreaterThan(30);
    for (const type of ['thicket', 'grove', 'mixed']) {
      const pockets = [...new Set(placements.filter(p => p.pocketType === type).map(p => p.pocket))];
      expect(pockets.length).toBeGreaterThan(0);
      expect(pockets.some(id => {
        const group = placements.filter(p => p.pocket === id);
        const trees = group.filter(p => p.kind === 'tree').length, bushes = group.length - trees;
        if (type === 'thicket') return bushes >= 10 && bushes >= trees * 4;
        if (type === 'grove') return trees >= 5 && trees >= bushes * 3;
        return trees >= 3 && bushes >= 5;
      })).toBe(true);
    }
    // Sample open, otherwise plantable land: more plants must not fill the clearings.
    let open = 0, eligible = 0;
    for (let y = 0; y < sites.height; y += 5) for (let x = 0; x < sites.width; x += 5) {
      if (!sites.at(x, y)) continue;
      eligible++;
      if (placements.every(p => Math.hypot(p.x - x, p.y - y) > 12)) open++;
    }
    expect(open / eligible).toBeGreaterThan(0.3);
    for (const p of placements) {
      expect(sites.at(p.x, p.y)?.z).toBeCloseTo(p.z, 7);
      expect(surface.mainRoad?.coverage(p.x, p.y, p.z)).toBe(0);
      expect(['dry-sand', 'wet-sand']).not.toContain(surface.material(p.x, p.y));
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 12) {
        expect(sites.at(p.x + Math.cos(angle) * (p.radius - 1), p.y + Math.sin(angle) * (p.radius - 1))?.z).toBeCloseTo(p.z, 7);
      }
      const commons = surface.mainRoad?.commons;
      if (commons && !p.z) expect(Math.hypot(p.x - commons.center.x, p.y - commons.center.y))
        .toBeGreaterThan(commons.radius + commons.frontage + p.radius - 1);
    }
  }, 20000);

  it('keeps sprite widths camera-facing while elevation contributes to per-pixel depth', () => {
    const p = scatterFoliage(2, ground)[0];
    const sprite = { canvas: { width: 80, height: 176 } as HTMLCanvasElement, baseline: 169 };
    const a = foliageQuad(p, sprite, 'oblique', { yaw: 0, center: { x: 150, y: 120 } }, { x: 0, y: 0 });
    const b = foliageQuad(p, sprite, 'oblique', { yaw: Math.PI / 2, center: { x: 150, y: 120 } }, { x: 0, y: 0 });
    expect(a.width).toBe(b.width);
    expect(a.height).toBe(b.height);
    expect(a.near).toBeGreaterThan(a.far);
    expect(b.near).toBeGreaterThan(b.far);
    const plan = foliageQuad(p, sprite, 'plan', { yaw: 0, center: { x: 150, y: 120 } }, { x: 0, y: 0 });
    expect(plan.height).toBe(plan.width);
    expect(plan.near).toBeCloseTo(p.z + 0.02);
    expect(plan.near).toBe(plan.far);
  });

  describe('world-space tree cast shadows', () => {
    const tree = { x: 65, y: 65, z: 0, level: 0, kind: 'tree' as const, radius: 5, scale: 1, recipe: 0 };
    const sprite = { canvas: { width: 10, height: 24 }, baseline: 24,
      pixels: new Uint8ClampedArray(10 * 24 * 4).fill(255) };
    const floor: FoliageGround = { width: 160, height: 160, at: (x, y) => x >= 0 && y >= 0 && x < 160 && y < 160
      ? { x, y, z: 0, level: 0 } : undefined };
    const sun = (settings = {}) => createIslandSun([], { ...DEFAULT_SUN, shadowMode: 'hard', mapSize: 2048, ...settings });
    it('projects opposite sunlight, changes reach with elevation and never depends on camera', () => {
      const light = sun({ azimuth: 0, elevation: 45 });
      expect(treeShadowPoint(tree, 0, 20, light.direction)).toMatchObject({ x: 45, y: 65, z: 0 });
      const low = treeShadowPoint(tree, 0, 20, sun({ azimuth: 0, elevation: 20 }).direction);
      expect(low.x).toBeLessThan(45);
      const reversed = treeShadowPoint(tree, 0, 20, sun({ azimuth: 180 }).direction);
      expect(reversed.x).toBeGreaterThan(tree.x);
    });
    it('casts only from opaque tree pixels and only onto supported terrain at the support height', () => {
      const light = sun({ azimuth: 0, elevation: 45 });
      const shadow = prepareFoliageShadows([tree], floor, () => sprite, light);
      expect(shadow({ x: 50, y: 65, z: 0 })).toBe(0);
      expect(shadow({ x: 75, y: 65, z: 0 })).toBe(1);
      expect(shadow({ x: 50, y: 65, z: -16 })).toBe(1);
      const clipped = prepareFoliageShadows([tree], { ...floor, at: (x, y) => x > 55 ? floor.at(x, y) : undefined }, () => sprite, light);
      expect(clipped({ x: 50, y: 65, z: 0 })).toBe(1);
      const bush = prepareFoliageShadows([{ ...tree, kind: 'bush' }], floor, () => sprite, light);
      expect(bush({ x: 50, y: 65, z: 0 })).toBe(1);
      const transparent = prepareFoliageShadows([tree], floor,
        () => ({ ...sprite, pixels: new Uint8ClampedArray(sprite.pixels.length) }), light);
      expect(transparent({ x: 50, y: 65, z: 0 })).toBe(1);
    });
    it('honors no direct light/zero strength and softens only when requested', () => {
      for (const settings of [{ intensity: 0 }, { shadowStrength: 0 }]) {
        const shadow = prepareFoliageShadows([tree], floor, () => sprite, sun(settings));
        expect(shadow({ x: 50, y: 65, z: 0 })).toBe(1);
      }
      const hard = prepareFoliageShadows([tree], floor, () => sprite, sun());
      const soft = prepareFoliageShadows([tree], floor, () => sprite, sun({ shadowMode: 'filtered', softness: 5 }));
      let fractional = 0, differences = 0;
      for (let y = 45; y < 100; y++) for (let x = 60; x < 115; x++) {
        const point = { x, y, z: 0 }, value = soft(point);
        if (value > 0 && value < 1) fractional++;
        if (value !== hard(point)) differences++;
      }
      expect(fractional).toBeGreaterThan(0);
      expect(differences).toBeGreaterThan(0);
    });
  });

  it('depth-tests every sprite pixel against cliffs and other sprites, leaving cutouts untouched', () => {
    const image = { width: 40, height: 40, data: new Uint8ClampedArray(40 * 40 * 4) } as ImageData;
    const depth = new Float64Array(40 * 40).fill(-Infinity);
    // A nearer cliff occupying the right half of the frame.
    for (let y = 0; y < 40; y++) for (let x = 20; x < 40; x++) depth[y * 40 + x] = 100;
    const p = { x: 20, y: 30, z: 0, level: 0, kind: 'tree' as const, radius: 5, scale: 1, recipe: 0 };
    const sprite = { canvas: { width: 8, height: 12 } as HTMLCanvasElement, baseline: 12,
      pixels: new Uint8ClampedArray(8 * 12 * 4).fill(255) };
    sprite.pixels.fill(0, 0, 4);
    paintFoliageSprite(image, depth, p, sprite, 'current', { yaw: 0, center: { x: 20, y: 20 } }, { x: 0, y: 0 });
    expect(image.data[(18 * 40 + 16) * 4 + 3]).toBe(0);
    expect(image.data[(20 * 40 + 17) * 4 + 3]).toBe(255);
    expect(image.data[(20 * 40 + 21) * 4 + 3]).toBe(0);
    const before = image.data.slice();
    sprite.pixels.fill(127);
    paintFoliageSprite(image, depth, { ...p, y: 29, z: -1 }, sprite, 'current',
      { yaw: 0, center: { x: 20, y: 20 } }, { x: 0, y: 0 });
    expect(image.data[(20 * 40 + 17) * 4]).toBe(before[(20 * 40 + 17) * 4]);
  });
});
