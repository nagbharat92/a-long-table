import { describe, expect, it } from 'vitest';
import { groundArtPixels } from '../src/foliage-family/core/ground-pixel-art';
import { generateTree, TREE_ASSET, treeLayerPixels, treeOutlinePixels, treeTones } from '../src/foliage-family/core/tree-assets';
import { DEFAULT_TREE_WIND, prepareTreeMotion } from '../src/foliage-family/core/tree-motion';
import { prepareTreeShadowStudy } from '../src/foliage-family/core/tree-shadow-study';
import { DEFAULT_SUN } from '../src/world-family/render/island-sun';

describe('optional tree outline', () => {
  it('keeps the existing pixels unchanged when disabled and rejects invalid settings', () => {
    const appearance = generateTree(9);
    const pixels = groundArtPixels(TREE_ASSET, appearance);
    expect(treeOutlinePixels(pixels, appearance)).toBe(pixels);
    expect(treeOutlinePixels(pixels, { ...appearance, outline: false })).toBe(pixels);
    expect(() => treeOutlinePixels(pixels, { ...appearance, outlineColor: 2 })).toThrow('outline color');
  });

  it('adds only a one-pixel silhouette contour without outlining internal color seams', () => {
    const appearance = { ...generateTree(9), outline: true };
    const original = [[0, 0, 0, 0], [0, 3, 4, 0], [0, 0, 0, 0]];
    expect(treeOutlinePixels(original, appearance)).toEqual([
      [0, 7, 8, 0], [7, 3, 4, 8], [0, 7, 8, 0],
    ]);
    expect(original).toEqual([[0, 0, 0, 0], [0, 3, 4, 0], [0, 0, 0, 0]]);
  });

  it('uses darker matching bark and foliage tones or pure black in every palette', () => {
    for (let palette = 0; palette < TREE_ASSET.palettes.length; palette++) {
      const appearance = { ...generateTree(9), palette, outline: true };
      const tones = treeTones(appearance);
      for (let tone = 1; tone <= 4; tone++) {
        for (const index of [1, 3, 5]) {
          expect(parseInt(tones[tone + 4].slice(index, index + 2), 16))
            .toBe(Math.round(parseInt(tones[tone].slice(index, index + 2), 16) * 0.55));
        }
      }
      expect(treeTones({ ...appearance, outlineColor: 1 }).slice(5))
        .toEqual(['#000000', '#000000', '#000000', '#000000']);
    }
  });

  it('follows all shapes, sizes, growth and facing choices at rest and in motion', () => {
    for (let shape = 0; shape < 3; shape++) for (let size = 0; size < 3; size++) {
      for (let growth = 0; growth < 3; growth++) for (let facing = 0; facing < 2; facing++) {
        const appearance = { ...generateTree(9), shape, size, growth, facing, outline: true };
        const motion = prepareTreeMotion(appearance);
        for (const seconds of [0, 4]) {
          const pixels = motion(seconds, DEFAULT_TREE_WIND);
          const outlined = treeOutlinePixels(pixels, appearance);
          let contour = 0;
          for (let y = 0; y < pixels.length; y++) for (let x = 0; x < pixels[y].length; x++) {
            if (pixels[y][x]) expect(outlined[y][x]).toBe(pixels[y][x]);
            else {
              const neighbors = [pixels[y - 1]?.[x], pixels[y + 1]?.[x], pixels[y][x - 1], pixels[y][x + 1]];
              expect(Boolean(outlined[y][x])).toBe(neighbors.some(Boolean));
              if (outlined[y][x]) contour++;
            }
          }
          expect(contour).toBeGreaterThan(0);
        }
      }
    }
  });

  it('outlines layered trees and retains the original cast-shadow masks', () => {
    const appearance = generateTree(9);
    const outlined = { ...appearance, outline: true, outlineColor: 1 };
    expect(treeLayerPixels(outlined).flat()).toContain('#000000');
    expect(treeLayerPixels(appearance).flat()).not.toContain('#000000');
    const ground = [184, 207, 206] as const;
    for (const layered of [false, true]) {
      const original = prepareTreeShadowStudy(appearance, layered, ground)(0, DEFAULT_TREE_WIND, DEFAULT_SUN);
      const next = prepareTreeShadowStudy(outlined, layered, ground)(0, DEFAULT_TREE_WIND, DEFAULT_SUN);
      expect(next.groundShadowPixels).toBe(original.groundShadowPixels);
      expect(next.pixels).not.toEqual(original.pixels);
      let black = 0;
      for (let index = 0; index < next.pixels.length; index += 4) {
        if (next.pixels[index] === 0 && next.pixels[index + 1] === 0 && next.pixels[index + 2] === 0) black++;
      }
      expect(black).toBeGreaterThan(0);
    }
  });
});
