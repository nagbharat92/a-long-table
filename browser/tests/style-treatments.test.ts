import { describe, expect, it } from 'vitest';
import { orderedThreshold, rampColor, STYLE_CHOICES, styleFromParameters, treatmentFor } from '../src/style-study/treatments';
import { MATERIAL_COLORS, type IslandMaterial, type TextureColor } from '../src/world-family/render/island-textures';

describe('route-private island color treatments', () => {
  it('keeps the original renderer as an explicit no-op, with strict URL validation', () => {
    expect(treatmentFor('baseline')).toBeUndefined();
    expect(styleFromParameters(new URLSearchParams())).toBe('baseline');
    for (const { id } of STYLE_CHOICES) {
      expect(styleFromParameters(new URLSearchParams({ style: id }))).toBe(id);
    }
    expect(() => styleFromParameters(new URLSearchParams('style=diorama&style=coastal'))).toThrow('Duplicate style');
    expect(() => styleFromParameters(new URLSearchParams('style=unknown'))).toThrow('Unknown island style');
    expect(() => styleFromParameters(new URLSearchParams('style='))).toThrow('Unknown island style');
  });

  it('has a deterministic, periodic ordered grid, including negative world coordinates', () => {
    const thresholds = Array.from({ length: 16 }, (_, i) => orderedThreshold(i % 4, Math.floor(i / 4)));
    expect(new Set(thresholds).size).toBe(16);
    expect(Math.min(...thresholds)).toBeGreaterThan(0);
    expect(Math.max(...thresholds)).toBeLessThan(1);
    expect(orderedThreshold(-1, -3)).toBe(orderedThreshold(3, 1));
    const ramp = [[0,0,0], [255,255,255]] as const;
    expect(new Set(thresholds.map((_, i) => rampColor(ramp, 0.1, i % 4, i >> 2, 0.85)[0])).size).toBe(1);
    expect(new Set(thresholds.map((_, i) => rampColor(ramp, 0.5, i % 4, i >> 2, 0.85)[0])).size).toBe(2);
    expect(rampColor(ramp, -10, 0, 0, 1)).toEqual(ramp[0]);
    expect(rampColor(ramp, 10, 0, 0, 1)).toEqual(ramp[1]);
  });

  for (const style of ['diorama', 'storybook', 'coastal'] as const) {
    it(`${style} coordinates materials, foliage and water without mutating inputs`, () => {
      const treatment = treatmentFor(style)!;
      expect(treatmentFor(style)).toBe(treatment);
      const point = Object.freeze({ x: 17, y: -11, z: 12 });
      const normal = Object.freeze({ x: 0, y: -1, z: 0 });
      const colors: TextureColor[] = [];
      for (const material of [...Object.keys(MATERIAL_COLORS), 'road'] as (IslandMaterial | 'road')[]) {
        const base = material === 'road' ? [218, 198, 147] as const : MATERIAL_COLORS[material];
        for (const intensity of [0.2, 0.5, 0.8, 1, 1.4]) {
          const color = Object.freeze(base.map(v => Math.min(255, v * intensity))) as unknown as TextureColor;
          const result = treatment.terrain(color, material, point, normal);
          expect(result).toEqual(treatment.terrain(color, material, point, normal));
          colors.push(result, treatment.water(color, point.x, point.y), treatment.foliage(color, 7, 9));
        }
      }
      for (const color of colors) for (const channel of color) {
        expect(Number.isInteger(channel)).toBe(true);
        expect(channel).toBeGreaterThanOrEqual(0);
        expect(channel).toBeLessThanOrEqual(255);
      }
      const neutral: TextureColor = [120,140,110];
      expect(treatment.terrain(neutral, 'rock', point, normal)).not.toEqual(treatment.terrain(neutral, 'turf', point, normal));
      expect(treatment.terrain(neutral, 'turf', point, normal)).not.toEqual(treatment.terrain(neutral, 'dry-sand', point, normal));
      expect(treatment.terrain([30,40,30], 'turf', point, normal)).not.toEqual(treatment.terrain([170,200,120], 'turf', point, normal));
    });
  }

  it('is three distinct coordinated palettes, not a screen tint or dither-strength slider', () => {
    const signatures = (['diorama', 'storybook', 'coastal'] as const).map(style => {
      const t = treatmentFor(style)!;
      return JSON.stringify([
        t.terrain([100,130,80], 'turf', { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }),
        t.terrain([100,100,90], 'rock', { x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }),
        t.foliage([60,100,45], 0, 0), t.water([45,115,140], 0, 0),
      ]);
    });
    expect(new Set(signatures).size).toBe(3);
  });
});
