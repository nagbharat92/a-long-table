import { describe, expect, it } from 'vitest';
import { buildBearArtwork } from '../src/core/bear-artwork';
import { originalCharacterAppearance } from '../src/core/character-definition';
import { CHARACTER_EXPRESSIONS } from '../src/core/character-expression';
import { CHARACTER_ACCESSORIES } from '../src/core/character-accessory';
import { CHARACTER_EAR_MARKINGS } from '../src/core/character-appearance';
import { RIG_HEIGHT, RIG_WIDTH } from '../src/core/character-rig';
import type { CharacterArtwork } from '../src/core/character-definition';

function appearance() {
  const result = originalCharacterAppearance();
  result.parameters.color = { coat: '#c88c48', shade: '#9c6438' };
  result.parameters.ears = { type: 'inner', shape: 'upright', color: '#e8b779', colorMode: 'custom' };
  return result;
}

function composite(buffers: Uint8ClampedArray[]): Uint8ClampedArray {
  const result = new Uint8ClampedArray(RIG_WIDTH * RIG_HEIGHT * 4);
  for (const pixels of buffers) {
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3]) result.set(pixels.subarray(i, i + 4), i);
    }
  }
  return result;
}

function motionComposite(art: CharacterArtwork, blink = false) {
  return composite([
    ...art.motion.layers.map(layer => layer.pixels),
    ...art.motion.face.map(layer => blink ? layer.blink : layer.pixels),
  ]);
}

describe('authored bear artwork', () => {
  it('reconstructs every expression, accessory and ear marking in both renderers without mutating appearance', () => {
    const recipe = appearance();
    for (const expression of CHARACTER_EXPRESSIONS) {
      recipe.parameters.expression = { type: expression.type };
      for (const accessory of CHARACTER_ACCESSORIES) {
        recipe.parameters.accessory = { type: accessory.type, color: '#248f88', colorMode: 'custom' };
        for (const ears of CHARACTER_EAR_MARKINGS) {
          recipe.parameters.ears!.type = ears.type;
          const before = structuredClone(recipe), artwork = buildBearArtwork(recipe);
          expect(artwork.source).toHaveLength(18 * 29 * 4);
          expect(composite(artwork.layers.map(layer => layer.pixels))).toEqual(artwork.source);
          expect(motionComposite(artwork)).toEqual(artwork.source);
          expect(recipe).toEqual(before);
          expect(artwork.layers.filter(layer => !layer.attachment).map(layer => layer.id)).toEqual([
            'left-foot', 'right-foot', 'body', 'left-arm', 'right-arm', 'left-ear', 'right-ear', 'head',
          ]);
          expect(artwork.layers.filter(layer => layer.attachment)).toHaveLength(accessory.type === 'none' ? 0 : 1);
        }
      }
    }
  });

  it('authors complete nonempty overlapping parts with exact bounds and squat proportions', () => {
    const art = buildBearArtwork(appearance());
    for (const layer of art.layers) {
      const points: { x: number; y: number }[] = [];
      for (let y = 0; y < RIG_HEIGHT; y++) {
        for (let x = 0; x < RIG_WIDTH; x++) {
          if (layer.pixels[(y * RIG_WIDTH + x) * 4 + 3]) points.push({ x, y });
        }
      }
      expect(points.length).toBeGreaterThan(0);
      expect(layer.bounds).toEqual({
        x: Math.min(...points.map(point => point.x)),
        y: Math.min(...points.map(point => point.y)),
        width: Math.max(...points.map(point => point.x)) - Math.min(...points.map(point => point.x)) + 1,
        height: Math.max(...points.map(point => point.y)) - Math.min(...points.map(point => point.y)) + 1,
      });
      expect(layer.padding.some(value => value !== 0)).toBe(true);
      if (layer.id === 'body') continue;
      const parent = art.layers.find(candidate => candidate.id === (layer.id.includes('ear') ? 'head' : 'body'))!;
      let overlap = 0;
      for (let i = 3; i < layer.pixels.length; i += 4) {
        if (layer.pixels[i] && parent.pixels[i]) overlap++;
      }
      expect(overlap).toBeGreaterThan(3);
    }
    expect(art.layers.find(layer => layer.id === 'body')!.bounds.width).toBe(10);
    expect(art.layers.find(layer => layer.id === 'head')!.bounds.width).toBe(18);
    for (const id of ['left-foot', 'right-foot']) {
      const b = art.layers.find(layer => layer.id === id)!.bounds;
      expect(b.y + b.height).toBe(29);
    }
    expect(art.source.slice(0, 3 * RIG_WIDTH * 4).every(value => value === 0)).toBe(true);
  });

  it('keeps the lower belly unobstructed and exposes only short rounded ears and tiny toes', () => {
    const art = buildBearArtwork(appearance());
    const body = art.layers.find(layer => layer.id === 'body')!;
    const head = art.layers.find(layer => layer.id === 'head')!;
    for (let y = 20; y <= 25; y++) {
      for (let x = 5; x <= 10; x++) {
        const i = (y * RIG_WIDTH + x) * 4;
        if (!body.pixels[i + 3]) continue;
        expect(art.source.slice(i, i + 4)).toEqual(body.pixels.slice(i, i + 4));
      }
    }
    const outline = body.pixels.slice((20 * RIG_WIDTH + 4) * 4, (20 * RIG_WIDTH + 4) * 4 + 4);
    for (const y of [24, 25]) {
      for (let x = 5; x <= 10; x++) {
        const i = (y * RIG_WIDTH + x) * 4;
        expect(art.source.slice(i, i + 4)).not.toEqual(outline);
      }
    }
    for (const foot of art.layers.filter(layer => layer.id.endsWith('foot'))) {
      let exposed = 0;
      for (let i = 3; i < foot.pixels.length; i += 4) {
        if (foot.pixels[i] && !body.pixels[i]) exposed++;
      }
      expect(exposed).toBeGreaterThan(0);
      expect(exposed).toBeLessThanOrEqual(7);
    }
    for (const ear of art.layers.filter(layer => layer.id.endsWith('ear'))) {
      const visibleRows = new Set<number>();
      for (let y = 0; y < RIG_HEIGHT; y++) {
        for (let x = 0; x < RIG_WIDTH; x++) {
          const i = (y * RIG_WIDTH + x) * 4;
          if (ear.pixels[i + 3] && !head.pixels[i + 3]) visibleRows.add(y);
        }
      }
      expect([...visibleRows]).toEqual([3, 4, 5]);
    }
    const widths = Array.from({ length: 13 }, (_, dy) => {
      let width = 0;
      for (let x = 0; x < RIG_WIDTH; x++) {
        if (head.pixels[((6 + dy) * RIG_WIDTH + x) * 4 + 3]) width++;
      }
      return width;
    });
    expect(widths).toEqual([12, 14, 16, 16, 18, 18, 18, 18, 18, 18, 16, 14, 12]);
  });

  it('provides distinct expressions and replaces all eye ink, including curious brows, on blinking', () => {
    const recipe = appearance(), drawings = new Set<string>();
    for (const { type } of CHARACTER_EXPRESSIONS) {
      recipe.parameters.expression = { type };
      const art = buildBearArtwork(recipe), closed = motionComposite(art, true);
      drawings.add(Array.from(art.source).join(','));
      expect(closed).not.toEqual(art.source);
      expect(art.motion.face.map(layer => layer.feature.id)).toEqual(['left-eye', 'right-eye', 'nose']);
      const head = art.motion.layers.find(layer => layer.id === 'head')!;
      for (const face of art.motion.face) {
        for (let i = 0; i < face.pixels.length; i += 4) {
          if (!face.pixels[i + 3]) continue;
          const x = i / 4 % RIG_WIDTH, y = Math.floor(i / 4 / RIG_WIDTH);
          expect(face.feature.regions.some(r => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height)).toBe(true);
          expect(head.pixels.slice(i, i + 4)).not.toEqual(face.pixels.slice(i, i + 4));
        }
      }
      expect(art.motion.face[2].blink).toEqual(art.motion.face[2].pixels);
      for (let i = 0; i < closed.length; i += 4) {
        const x = i / 4 % RIG_WIDTH, y = Math.floor(i / 4 / RIG_WIDTH);
        if (art.motion.face.slice(0, 2).some(layer => layer.feature.regions.some(
          r => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height,
        ))) continue;
        expect(closed.slice(i, i + 4)).toEqual(art.source.slice(i, i + 4));
      }
      if (type === 'curious') {
        for (const x of [3, 4]) {
          const i = (11 * RIG_WIDTH + x) * 4;
          expect(closed.slice(i, i + 4)).toEqual(head.pixels.slice(i, i + 4));
        }
      }
    }
    expect(drawings.size).toBe(4);
  });

  it('keeps source and creation artwork independent from mutable motion buffers', () => {
    const art = buildBearArtwork(appearance()), source = art.source.slice();
    const layers = art.layers.map(layer => layer.pixels.slice());
    for (const layer of art.motion.layers) { layer.pixels.fill(0); layer.padding.fill(0); }
    for (const face of art.motion.face) { face.pixels.fill(0); face.blink.fill(0); }
    expect(art.source).toEqual(source);
    expect(art.layers.map(layer => layer.pixels)).toEqual(layers);
    expect(buildBearArtwork(appearance()).source).toEqual(source);
  });

  it('honors custom accessory and ear colors without changing the round ear silhouette', () => {
    const recipe = appearance();
    recipe.parameters.accessory = { type: 'bandana', color: '#123456', colorMode: 'custom' };
    const art = buildBearArtwork(recipe);
    const accessory = art.layers.find(layer => layer.attachment)!;
    expect(accessory.pixels.slice((20 * RIG_WIDTH + 6) * 4, (20 * RIG_WIDTH + 6) * 4 + 4))
      .toEqual(new Uint8ClampedArray([18, 52, 86, 255]));
    const ears = art.layers.filter(layer => layer.id.endsWith('ear'));
    recipe.parameters.ears!.shape = 'both-floppy';
    const floppy = buildBearArtwork(recipe).layers.filter(layer => layer.id.endsWith('ear'));
    expect(floppy.map(layer => layer.pixels)).toEqual(ears.map(layer => layer.pixels));
    for (const ear of ears) {
      expect(ear.bounds.width).toBe(ear.id === 'left-ear' ? 4 : 5);
      expect(ear.bounds.y).toBe(3);
      expect(ear.bounds.height).toBe(5);
    }
  });
});
