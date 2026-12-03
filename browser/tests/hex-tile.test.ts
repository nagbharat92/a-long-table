import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { HEX_TILE_TYPES, hexTileGeometry, hexTop } from '../src/components/hex-tile';
import { mountainRockVariant } from '../src/components/mountain-rocks';
import { animationFrame, environmentLoopTime } from '../src/components/animation';
import { treeWindPhase } from '../src/components/tile-props';
import { terrainTargetStyle, terrainVariantIndex, terrainVariantSurface, terrainTileVariants, treeTileVariants, WATER_SURFACES } from '../src/components/terrain-tile';
import { getHex } from '../src/gameplay/board';
import { drawGameplayBoard, gameplayView } from '../src/gameplay/scene';

describe('Gameplay hex drawing baseline', () => {
  it('keeps terrain, sea grid, coast and selection drawing stable across camera angles', () => {
    const hashes = [0, Math.PI / 2].map(yaw => {
      const operations: unknown[][] = [];
      const path = (name: string) => (...args: number[]) =>
        operations.push([name, ...args.map(value => Math.round(value * 1e6) / 1e6)]);
      const context = {
        fillStyle: '', strokeStyle: '', lineWidth: 0,
        beginPath: path('begin'), closePath: path('close'), moveTo: path('move'), lineTo: path('line'),
        fill() { operations.push(['fill', this.fillStyle]); },
        fillRect(...rect: number[]) { operations.push(['rect', this.fillStyle, ...rect]); },
        stroke() { operations.push(['stroke', this.strokeStyle, this.lineWidth]); },
        drawImage() {}, save() {}, restore() {},
      };
      const width = 720, height = 480;
      const water = getHex('7,10')!;
      drawGameplayBoard(context as unknown as CanvasRenderingContext2D, width, height, gameplayView(width, height, yaw),
        [water], water, undefined, { at: water, toward: water, image: {} as HTMLImageElement }, [], [], new Map(), 0);
      expect(operations.filter(([op]) => op === 'rect')).toHaveLength(1);
      expect(operations).toContainEqual(['fill', '#79a863']);
      expect(operations).toContainEqual(['fill', '#5a7d53']);
      expect(operations).toContainEqual(['fill', WATER_SURFACES.shallow]);
      const paletteIndependent = JSON.stringify(operations)
        .replaceAll('#79a863', '#8fa173').replaceAll('#5a7d53', '#505d43');
      return createHash('sha256').update(paletteIndependent).digest('hex');
    });
    // Grass colors are normalized above to compare geometry and other drawing operations.
    expect(hashes).toEqual([
      '858a03bb8aaefee0b5f58051cde349569b96c100261e3bc103c8fa6c0b630808',
      'e5dcdc64ff6b87265d12655e63a371ac781c31f21d4ac71709eceb693a3e3bf7',
    ]);
  });
});

describe('shared hex tile instances', () => {
  it('varies land brightness, keeps forests darker, and gives water only two surface colors', () => {
    for (const terrain of ['land', 'beach', 'mountain'] as const) {
      const tile = hexTileGeometry({ x: 0, y: 0, terrain });
      expect(new Set(terrainTileVariants[terrain].map(variant => terrainVariantSurface(tile, variant.id).top)).size).toBe(3);
    }
    const land = hexTileGeometry({ x: 0, y: 0, terrain: 'land' });
    const forest = treeTileVariants.map(variant => terrainVariantSurface(land, variant.id).top);
    expect(new Set(forest).size).toBe(3);
    const darkestGrass = Math.min(...terrainTileVariants.land.map(variant => parseInt(terrainVariantSurface(land, variant.id).top.slice(1), 16)));
    for (const top of forest) expect(parseInt(top.slice(1), 16)).toBeLessThan(darkestGrass);
    const water = hexTileGeometry({ x: 0, y: 0, terrain: 'water' });
    expect(terrainTileVariants.water.map(variant => terrainVariantSurface(water, variant.id).top))
      .toEqual([WATER_SURFACES.deep, WATER_SURFACES.shallow, WATER_SURFACES.shallow]);
  });

  it('paces trees to the shoreline loop and offsets trees within and across hexes', () => {
    const pine = { frames: [0, 1, 2, 3], durations: [100, 100, 100, 100] };
    const frame = (ms: number) => animationFrame(pine, environmentLoopTime(ms, pine.durations));
    expect([0, 299, 300, 1199, 1200].map(frame)).toEqual([0, 0, 1, 3, 0]);
    expect(new Set([0, 1, 2, 3, 4].map(index => frame(treeWindPhase(0, 0, index)))).size).toBe(4);
    expect(treeWindPhase(0, 0, 0)).not.toBe(treeWindPhase(2, 0, 0));
    expect(treeWindPhase(-2, 0, 0)).toBeGreaterThanOrEqual(0);
  });

  it('resolves named art independently of normal, eligible, and hovered target styling', () => {
    expect(terrainVariantIndex('land', 'tall-grass')).toBe(2);
    expect(terrainVariantIndex('water', 'rocky-shallows')).toBe(2);
    expect(() => terrainVariantIndex('beach', 'tall-grass')).toThrow(/Unknown beach tile variant/);
    expect(terrainTargetStyle('beach', 'normal')).toBeUndefined();
    expect(terrainTargetStyle('beach', 'eligible')).toEqual({ top: '#eee9dc', outline: '#ffffff' });
    expect(terrainTargetStyle('beach', 'hovered')).toEqual({ top: '#ffffff', outline: '#ffffff' });
    expect(terrainTargetStyle('water', 'eligible')).toEqual({ top: '#ffffff45', outline: '#ffffff' });
    expect(terrainTargetStyle('water', 'hovered')).toEqual({ top: '#ffffffa8', outline: '#ffffff' });
  });

  it('uses different mountain rock arrangements on adjacent hexes', () => {
    const directions = [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]];
    for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) {
      const variant = mountainRockVariant(q, r);
      expect([0, 1, 2]).toContain(variant);
      for (const [dq, dr] of directions) expect(mountainRockVariant(q + dq, r + dr)).not.toBe(variant);
    }
  });

  it('uses the default terrain presets for isolated tiles', () => {
    for (const [terrain, preset] of Object.entries(HEX_TILE_TYPES)) {
      const tile = hexTileGeometry({ x: 0, y: 0, terrain: terrain as keyof typeof HEX_TILE_TYPES });
      expect(tile.top).toEqual(hexTop({ x: 0, y: 0 }, preset.height));
      expect(tile.palette.top).toBe(preset.top);
      expect(tile.walls).toHaveLength(preset.height ? 6 : 0);
      expect(tile.shore).toHaveLength(0);
    }
  });

  it('composes a shared edge, clipping walls to neighbor heights and marking only water-facing shores', () => {
    const water = { x: 4, y: 3, terrain: 'water' as const, width: 4 };
    const dry = hexTileGeometry({
      x: 0, y: 3, terrain: 'mountain', width: 4, height: 2, colors: { top: '#c00' },
      neighbors: [{ terrain: 'mountain', height: 2 }, water, { terrain: 'land', height: 0.8 }],
    });
    const wet = hexTileGeometry(water);
    expect(dry.top.every(point => point.z === 2)).toBe(true);
    expect(dry.palette.top).toBe('#c00');
    expect(dry.walls).toHaveLength(5);
    expect(dry.walls[1].slice(2).map(p => p.z)).toEqual([0.8, 0.8]);
    expect(dry.shore).toEqual([[wet.top[5], wet.top[4]]]);
  });
});
