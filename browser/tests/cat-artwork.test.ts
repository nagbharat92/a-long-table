import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bounds, color, composite, mix, part, SIZE, stamp } from '../src/core/authored-artwork';
import { buildCatArtwork } from '../src/core/cat-artwork';
import { CHARACTER_ACCESSORIES } from '../src/core/character-accessory';
import { CHARACTER_EAR_MARKINGS } from '../src/core/character-appearance';
import { buildCharacterArtwork, originalCharacterAppearance, type CharacterArtwork } from '../src/core/character-definition';
import { CHARACTER_EXPRESSIONS } from '../src/core/character-expression';
import { RIG_HEIGHT, RIG_WIDTH } from '../src/core/character-rig';
import { approvedRabbitSource } from './helpers/rabbit-source';

function appearance() {
  const result = originalCharacterAppearance();
  result.parameters.color = { coat: '#9aa9bd', shade: '#74839b' };
  result.parameters.ears = { type: 'inner', shape: 'upright', color: '#c89b9f', colorMode: 'custom' };
  return result;
}

function pixel(pixels: Uint8ClampedArray, x: number, y: number) {
  return pixels.slice((y * RIG_WIDTH + x) * 4, (y * RIG_WIDTH + x) * 4 + 4);
}

function alpha(pixels: Uint8ClampedArray, x: number, y: number) {
  return pixel(pixels, x, y)[3];
}

function motionComposite(art: CharacterArtwork, blink = false) {
  return composite([
    ...art.motion.layers.map(layer => layer.pixels),
    ...art.motion.face.map(layer => blink ? layer.blink : layer.pixels),
  ]);
}

describe('authored cat artwork', () => {
  it('exactly reconstructs all expressions, accessories and ear markings without mutating recipes', () => {
    const recipe = appearance();
    for (const expression of CHARACTER_EXPRESSIONS) {
      recipe.parameters.expression = { type: expression.type };
      for (const accessory of CHARACTER_ACCESSORIES) {
        recipe.parameters.accessory = { type: accessory.type, color: '#268f87', colorMode: 'custom' };
        for (const ears of CHARACTER_EAR_MARKINGS) {
          recipe.parameters.ears!.type = ears.type;
          const before = structuredClone(recipe), art = buildCatArtwork(recipe);
          expect(art.source).toHaveLength(18 * 29 * 4);
          expect(composite(art.layers.map(layer => layer.pixels))).toEqual(art.source);
          expect(motionComposite(art)).toEqual(art.source);
          expect(recipe).toEqual(before);
          expect(art.layers.filter(layer => !layer.attachment).map(layer => layer.id)).toEqual([
            'tail', 'left-foot', 'right-foot', 'body', 'left-arm', 'right-arm', 'left-ear', 'right-ear', 'head',
          ]);
          expect(art.layers.filter(layer => layer.attachment)).toHaveLength(accessory.type === 'none' ? 0 : 1);
          for (const buffer of [
            art.source, ...art.layers.flatMap(layer => [layer.pixels, layer.padding]),
            ...art.motion.layers.flatMap(layer => [layer.pixels, layer.padding]),
            ...art.motion.face.flatMap(face => [face.pixels, face.blink]),
          ]) {
            expect(buffer).toHaveLength(SIZE);
            for (let i = 3; i < buffer.length; i += 4) {
              if (buffer[i] !== 0 && buffer[i] !== 255) throw new Error('Authored cat pixels must be binary alpha.');
            }
          }
        }
      }
    }
  });

  it('registers complete overlapping silhouettes, pointed ears, a wide face and a pear-shaped belly', () => {
    const art = buildCatArtwork(appearance());
    const expected = {
      tail: { x: 12, y: 20, width: 6, height: 7 },
      'left-foot': { x: 4, y: 24, width: 3, height: 5 },
      'right-foot': { x: 10, y: 24, width: 4, height: 5 },
      body: { x: 4, y: 18, width: 10, height: 9 },
      'left-arm': { x: 2, y: 20, width: 3, height: 6 },
      'right-arm': { x: 11, y: 20, width: 4, height: 6 },
      'left-ear': { x: 3, y: 3, width: 4, height: 5 },
      'right-ear': { x: 10, y: 2, width: 5, height: 6 },
      head: { x: 0, y: 6, width: 18, height: 13 },
    };
    for (const layer of art.layers) {
      expect(layer.bounds).toEqual(expected[layer.id as keyof typeof expected]);
      const points: { x: number; y: number }[] = [];
      for (let y = 0; y < RIG_HEIGHT; y++) {
        for (let x = 0; x < RIG_WIDTH; x++) {
          if (alpha(layer.pixels, x, y)) points.push({ x, y });
        }
      }
      expect(layer.bounds).toEqual({
        x: Math.min(...points.map(p => p.x)), y: Math.min(...points.map(p => p.y)),
        width: Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x)) + 1,
        height: Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y)) + 1,
      });
      expect(layer.padding.some(value => value !== 0)).toBe(true);
      if (layer.id === 'body') continue;
      const parent = art.layers.find(candidate => candidate.id === (layer.id.endsWith('ear') ? 'head' : 'body'))!;
      let overlap = 0;
      for (let i = 3; i < SIZE; i += 4) {
        if (layer.pixels[i] && parent.pixels[i]) overlap++;
      }
      expect(overlap).toBeGreaterThan(3);
    }
    for (const [id, contact] of [['left-foot', 5], ['right-foot', 13]] as const) {
      const foot = art.layers.find(layer => layer.id === id)!;
      expect(foot.bounds.y + foot.bounds.height).toBe(29);
      expect(alpha(foot.pixels, contact, 28)).toBe(255);
      expect(alpha(art.source, contact, 28)).toBe(255);
    }
    for (const ear of art.layers.filter(layer => layer.id.endsWith('ear'))) {
      const widths = Array.from({ length: 5 }, (_, dy) =>
        Array.from({ length: RIG_WIDTH }, (_, x) => alpha(ear.pixels, x, ear.bounds.y + dy) ? 1 : 0)
          .reduce<number>((sum, value) => sum + value, 0));
      expect(widths).toEqual(ear.id === 'left-ear' ? [1, 3, 4, 3, 1] : [1, 3, 4, 5, 3]);
    }
    const body = art.layers.find(layer => layer.id === 'body')!;
    expect(Array.from({ length: RIG_WIDTH }, (_, x) => alpha(body.pixels, x, 18)).filter(Boolean)).toHaveLength(6);
    expect(Array.from({ length: RIG_WIDTH }, (_, x) => alpha(body.pixels, x, 23)).filter(Boolean)).toHaveLength(10);
    const head = art.layers.find(layer => layer.id === 'head')!;
    const jawWidths = Array.from({ length: 5 }, (_, dy) =>
      Array.from({ length: RIG_WIDTH }, (_, x) => alpha(head.pixels, x, 14 + dy)).filter(Boolean).length);
    expect(jawWidths).toEqual([18, 18, 16, 14, 12]);
    expect(art.source.slice(0, 2 * RIG_WIDTH * 4).every(value => value === 0)).toBe(true);
  });

  it('leaves a visible open tail curl and air beside the flank, never a third foot or a closed handle', () => {
    const art = buildCatArtwork(appearance()), tail = art.layers[0];
    expect(tail.id).toBe('tail');
    for (const [x, y] of [[14, 19], [14, 20], [15, 21]]) {
      expect(alpha(art.source, x, y)).toBe(0);
    }
    for (const [x, y] of [[15, 20], [16, 20], [16, 21], [17, 21], [16, 22]]) {
      expect(alpha(art.source, x, y)).toBe(255);
    }
    const pending = [[15, 21]], visited = new Set<string>();
    let openToOutside = false;
    while (pending.length) {
      const [x, y] = pending.pop()!, key = `${x},${y}`;
      if (visited.has(key) || x < 0 || x >= RIG_WIDTH || y < 0 || y >= RIG_HEIGHT || alpha(art.source, x, y)) continue;
      visited.add(key);
      if (x === 0 || x === RIG_WIDTH - 1 || y === 0 || y === RIG_HEIGHT - 1) openToOutside = true;
      pending.push([x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]);
    }
    expect(openToOutside).toBe(true);
    for (let y = 27; y < RIG_HEIGHT; y++) {
      for (let x = 0; x < RIG_WIDTH; x++) expect(alpha(tail.pixels, x, y)).toBe(0);
    }
    const body = art.layers.find(layer => layer.id === 'body')!;
    expect(alpha(tail.pixels, 13, 24)).toBe(255);
    expect(pixel(art.source, 13, 24)).toEqual(pixel(art.layers.find(layer => layer.id === 'right-arm')!.pixels, 13, 24));
    for (let y = 24; y <= 26; y++) {
      for (let x = 5; x <= 10; x++) {
        if (alpha(body.pixels, x, y)) expect(pixel(art.source, x, y)).toEqual(pixel(body.pixels, x, y));
      }
    }
  });

  it('keeps low-set eye/nose layers independent, removes every open eye pixel on blink and retains the mouth', () => {
    const recipe = appearance(), drawings = new Set<string>(), closedDrawings = new Set<string>();
    for (const { type } of CHARACTER_EXPRESSIONS) {
      recipe.parameters.expression = { type };
      const art = buildCatArtwork(recipe), closed = motionComposite(art, true);
      drawings.add(createHash('sha256').update(art.source).digest('hex'));
      closedDrawings.add(createHash('sha256').update(closed).digest('hex'));
      expect(closed).not.toEqual(art.source);
      expect(art.motion.face.map(face => face.feature.id)).toEqual(['left-eye', 'right-eye', 'nose']);
      const head = art.motion.layers.find(layer => layer.id === 'head')!;
      for (const face of art.motion.face) {
        for (const buffer of [face.pixels, face.blink]) {
          for (let y = 0; y < RIG_HEIGHT; y++) {
            for (let x = 0; x < RIG_WIDTH; x++) {
              if (!alpha(buffer, x, y)) continue;
              expect(face.feature.regions.some(r => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height)).toBe(true);
              expect(alpha(head.pixels, x, y)).toBe(255);
              expect(pixel(head.pixels, x, y)).not.toEqual(pixel(buffer, x, y));
            }
          }
        }
      }
      expect(art.motion.face[2].blink).toEqual(art.motion.face[2].pixels);
      expect(pixel(art.source, 6, 15)).toEqual(new Uint8ClampedArray([216, 139, 143, 255]));
      expect(pixel(head.pixels, 6, 16)).toEqual(new Uint8ClampedArray([39, 43, 53, 255]));
      for (let x = 5; x <= 9; x++) expect(pixel(head.pixels, x, 17)).toEqual(new Uint8ClampedArray(color(recipe.parameters.color.coat)));
      for (let y = 0; y < RIG_HEIGHT; y++) {
        for (let x = 0; x < RIG_WIDTH; x++) {
          const inEye = art.motion.face.slice(0, 2).some(face => face.feature.regions.some(
            r => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height,
          ));
          if (!inEye) expect(pixel(closed, x, y)).toEqual(pixel(art.source, x, y));
        }
      }
    }
    expect(drawings.size).toBe(4);
    expect(closedDrawings.size).toBe(1);
  });

  it('uses arbitrary coat/shade and ear colors without cheek patches, body markings or ear reshaping', () => {
    const recipe = appearance(), original = buildCatArtwork(recipe);
    recipe.parameters.color = { coat: '#123456', shade: '#654321' };
    recipe.parameters.ears!.color = '#19d3a7';
    const art = buildCatArtwork(recipe);
    expect(pixel(art.source, 8, 10)).toEqual(new Uint8ClampedArray([18, 52, 86, 255]));
    expect(pixel(art.source, 16, 12)).toEqual(new Uint8ClampedArray([101, 67, 33, 255]));
    for (const [x, y] of [[4, 4], [13, 3], [5, 5], [12, 4]]) {
      const ear = art.layers.find(layer => layer.id === (x < 9 ? 'left-ear' : 'right-ear'))!;
      expect(pixel(ear.pixels, x, y)).toEqual(new Uint8ClampedArray([25, 211, 167, 255]));
    }
    for (let i = 3; i < SIZE; i += 4) expect(art.source[i]).toBe(original.source[i]);
    const unmarked = structuredClone(recipe);
    unmarked.parameters.ears!.type = 'plain';
    const plain = buildCatArtwork(unmarked);
    expect(art.layers.filter(layer => layer.id.endsWith('ear')).map(layer => layer.bounds))
      .toEqual(plain.layers.filter(layer => layer.id.endsWith('ear')).map(layer => layer.bounds));
    recipe.parameters.ears!.shape = 'both-floppy';
    recipe.parameters.pattern = { type: 'cheeks', color: '#ff00ff', seed: 42 };
    expect(buildCatArtwork(recipe).source).toEqual(art.source);
    const allowed = new Set([
      '39,43,53,255', '216,139,143,255', '18,52,86,255', '101,67,33,255', '25,211,167,255',
      mix(color('#123456'), [255, 249, 235, 255], 0.16).join(','),
    ]);
    for (let i = 0; i < SIZE; i += 4) {
      if (art.source[i + 3]) expect(allowed.has(art.source.slice(i, i + 4).join(','))).toBe(true);
    }
  });

  it('fits collar and bandana below the feline chin, behind the head and away from the muzzle', () => {
    const recipe = appearance(), bare = buildCatArtwork(recipe);
    for (const type of ['collar', 'bandana'] as const) {
      recipe.parameters.accessory = { type, color: '#123456', colorMode: 'custom' };
      const art = buildCatArtwork(recipe), index = art.layers.findIndex(layer => layer.attachment);
      const accessory = art.layers[index];
      expect(index).toBeLessThan(art.layers.findIndex(layer => layer.id === 'head'));
      expect(accessory.id).toBe('body');
      expect(accessory.bounds.y).toBe(19);
      expect(pixel(art.source, 6, 20)).toEqual(new Uint8ClampedArray([18, 52, 86, 255]));
      expect(art.source.slice(0, 19 * RIG_WIDTH * 4)).toEqual(bare.source.slice(0, 19 * RIG_WIDTH * 4));
      expect(art.layers.find(layer => layer.id === 'head')!.pixels).toEqual(bare.layers.find(layer => layer.id === 'head')!.pixels);
      expect(accessory.padding.every(value => value === 0)).toBe(true);
    }
  });

  it('owns its buffers independently from subsequent builds, creation layers and the approved rabbit', () => {
    const rabbit = approvedRabbitSource(), savedRabbit = rabbit.slice();
    const rabbitRecipe = originalCharacterAppearance();
    const rabbitArtwork = buildCharacterArtwork(rabbit, rabbitRecipe).source.slice();
    const art = buildCatArtwork(appearance()), source = art.source.slice();
    const layers = art.layers.map(layer => layer.pixels.slice());
    for (const layer of art.motion.layers) { layer.pixels.fill(0); layer.padding.fill(0); }
    for (const face of art.motion.face) { face.pixels.fill(0); face.blink.fill(0); }
    expect(art.source).toEqual(source);
    expect(art.layers.map(layer => layer.pixels)).toEqual(layers);
    expect(buildCatArtwork(appearance()).source).toEqual(source);
    expect(rabbit).toEqual(savedRabbit);
    expect(approvedRabbitSource()).toEqual(savedRabbit);
    expect(buildCharacterArtwork(rabbit, rabbitRecipe).source).toEqual(rabbitArtwork);
  });

  it('reports invalid colors, expressions and accessories explicitly', () => {
    const recipe = appearance();
    recipe.parameters.color.coat = '#abc';
    expect(() => buildCatArtwork(recipe)).toThrow('six-digit hex');
    recipe.parameters.color.coat = '#123456';
    recipe.parameters.expression = { type: 'invalid' as never };
    expect(() => buildCatArtwork(recipe)).toThrow('Unknown cat expression');
    recipe.parameters.expression = { type: 'neutral' };
    recipe.parameters.accessory = { type: 'invalid' as never, color: '#123456', colorMode: 'custom' };
    expect(() => buildCatArtwork(recipe)).toThrow('Unknown cat accessory');
  });
});

describe('shared authored pixel mechanics', () => {
  it('rejects unknown symbols and out-of-canvas ink and handles empty bounds explicitly', () => {
    const pixels = new Uint8ClampedArray(SIZE), palette = { c: color('#abcdef') };
    expect(() => stamp(pixels, 0, 0, ['?'], palette)).toThrow('Unknown authored artwork pixel symbol');
    expect(() => stamp(pixels, 0, 0, ['toString'], palette)).toThrow('Unknown authored artwork pixel symbol');
    expect(() => stamp(pixels, 18, 0, ['c'], palette)).toThrow('18 by 29 canvas');
    expect(() => stamp(pixels, 0, 29, ['c'], palette)).toThrow('18 by 29 canvas');
    expect(() => stamp(pixels, -1, 0, ['c'], palette)).toThrow('18 by 29 canvas');
    expect(bounds(pixels)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    stamp(pixels, 8, 22, ['cc', ' c'], palette);
    expect(part('body', pixels, { x: 9, y: 23 }).bounds).toEqual({ x: 8, y: 22, width: 2, height: 2 });
  });

});
