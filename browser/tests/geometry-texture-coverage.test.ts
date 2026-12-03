import { describe, expect, it } from 'vitest';
import { addressId, arrangementWater, buildElevatedArrangement } from '../src/geometry-lab/geometry';
import { createArtworkProjection, defaultRegistration, isolatedProjectionReference } from '../src/geometry-lab/projection';
import { CLIP_ALLOWED, rasterize, referenceFrame } from '../src/geometry-lab/reference';
import { DEFAULT_TEXTURE_COVERAGE, createEdgePadding, paddingMaterialGuard } from '../src/geometry-lab/texture-coverage';

describe('reference-space texture coverage', () => {
  it('backs a partial sample without replacing it and preserves the 128 threshold', () => {
    const scene = isolatedProjectionReference('square', .5).scene;
    const frame = referenceFrame([scene], 'oblique', 16);
    const front = [50, 180, 90], back = [110, 150, 45], clay = [197, 174, 151];
    for (const alpha of [0, 1, 64, 127, 128, 255]) {
      const rgba = new Uint8ClampedArray([...front, alpha, ...back, 250]);
      const paint = (enabled: boolean, opacity: number) => rasterize(scene, frame, 'oblique', undefined, {
        cellId: '0,0', rgba, sample: () => 0, showPadding: enabled,
        samplePadding: enabled ? (face, _x, _y, _z, foreground) => {
          expect(foreground).toBe(alpha ? 0 : undefined);
          return face.kind === 'top' ? 4 : -1;
        } : undefined,
      }, { opacity, artwork: true });
      for (const opacity of [0, .4, 1]) {
        const result = paint(true, opacity), baseline = paint(false, opacity);
        const i = result.owner.findIndex(owner => scene.faces[owner]?.kind === 'top');
        const weight = alpha < 128 ? (1 - alpha / 255) * 250 / 255 * opacity : 0;
        expect([...result.rgba.subarray(i * 4, i * 4 + 3)]).toEqual([...new Uint8ClampedArray(
          clay.map((c, channel) => c + (front[channel] - c) * alpha / 255 * opacity + (back[channel] - c) * weight),
        )]);
        expect(result.filled?.[i]).toBe(alpha === 0 ? 1 : alpha < 128 ? 2 : 0);
        expect(result.sourceAlpha?.[i]).toBe(alpha);
        if (alpha >= 128 || opacity === 0) expect(result.rgba).toEqual(baseline.rgba);
        expect(result.owner).toEqual(baseline.owner);
      }
    }
  });

  it('rejects donors across the source trace or with clearly conflicting terrain colors', () => {
    const rgba = new Uint8ClampedArray([60, 110, 25, 64, 65, 120, 35, 255, 170, 104, 60, 255]);
    const colorGuard = paddingMaterialGuard(rgba, 3, []);
    expect(colorGuard(0, 4)).toBe(true);
    expect(colorGuard(0, 8)).toBe(false);
    const traceGuard = paddingMaterialGuard(rgba, 3, [{ x: 1, y: 0 }, { x: 1, y: 1 }]);
    expect(traceGuard(0, 4)).toBe(false);
  });

  it('keeps nearest donors on their surface and within the continuous distance bound', () => {
    const calls: number[] = [];
    const nearest = createEdgePadding(4, 20, 20, (face, x, y) => {
      calls.push(face);
      return face === -1 && x === 9.5 && y === 8.5 ? 40 : -1;
    });
    expect(nearest(-1, 5.5, 8.5)).toBe(40);
    const count = calls.length;
    expect(nearest(-1, 5.25, 8.5)).toBe(-1);
    expect(calls).toHaveLength(count);
    expect(nearest(0, 5.5, 8.5)).toBe(-1);
    expect(nearest(-1, 3.5, 8.5)).toBe(-1);
  });

  it.each([249, 250, 254, 255])('tests donor alpha %i without filling from a different face', donorAlpha => {
    const reference = isolatedProjectionReference('square', .5);
    const { frame, scene } = reference;
    const { width, height, owner } = rasterize(scene, frame);
    const rgba = new Uint8ClampedArray(width * height * 4);
    const holes: number[] = [], halfAlpha: number[] = [], blank: number[] = [];
    for (let i = 0; i < owner.length; i++) {
      if (owner[i] < 0) continue;
      const isTop = scene.faces[owner[i]].kind === 'top';
      rgba.set(isTop ? [12, 180, 39, donorAlpha] : [190, 53, 17, 255], i * 4);
      if (!isTop) continue;
      const x = i % width, y = Math.floor(i / width);
      if (Math.abs(x - width / 2) < 20 && Math.abs(y - height * .38) < 20) {
        rgba[i * 4 + 3] = 0;
        blank.push(i);
      } else if (owner[i - width] < 0 && x > 300 && x < 700) {
        (x < width / 2 ? holes : halfAlpha).push(i);
        rgba[i * 4 + 3] = x < width / 2 ? 0 : 128;
      }
    }
    const source = { width, height, rgba };
    const original = rgba.slice();
    const make = (distance: number) => rasterize(scene, frame, 'oblique', undefined,
      createArtworkProjection(reference, source, defaultRegistration, scene, '0,0', undefined,
        { ...DEFAULT_TEXTURE_COVERAGE, distance, showFilled: true }), { artwork: true, clipping: true });
    const filled = make(4), unfilled = make(0);
    expect(holes.length).toBeGreaterThan(50);
    const paddedHoles = holes.filter(i => filled.filled?.[i]);
    if (donorAlpha < 250) expect(paddedHoles).toHaveLength(0);
    else {
      expect(paddedHoles.length).toBeGreaterThan(holes.length * .9);
      expect(paddedHoles.every(i => filled.rgba[i * 4] === Math.round(197 + (12 - 197) * donorAlpha / 255))).toBe(true);
      expect(paddedHoles.every(i => filled.rgba[i * 4 + 1] === 180)).toBe(true);
    }
    expect(halfAlpha.length).toBeGreaterThan(50);
    expect(halfAlpha.every(i => !filled.filled?.[i] && filled.sourceAlpha?.[i] === 128)).toBe(true);
    expect(blank.length).toBeGreaterThan(100);
    expect(blank.every(i => !filled.filled?.[i])).toBe(true);
    expect(filled.owner.every((value, i) => value === unfilled.owner[i])).toBe(true);
    expect(filled.filled?.every((value, i) => !value || (owner[i] >= 0 && filled.clip?.[i] === CLIP_ALLOWED &&
      filled.sourceAlpha?.[i] === 0))).toBe(true);
    expect(filled.rgba.every((value, i) => filled.filled?.[Math.floor(i / 4)] || value === unfilled.rgba[i])).toBe(true);
    expect(rgba.every((value, i) => value === original[i])).toBe(true);
  });

  it('uses the same fill on submerged pixels without replacing terrain ownership or water tint', () => {
    const reference = isolatedProjectionReference('square', .5);
    const { width, height, rgba } = rasterize(reference.scene, reference.frame);
    const original = rgba.slice();
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (original[i + 3] && y >= 3 && !original[i - 12 * width + 3]) rgba[i + 3] = 0;
    }
    const terrain = buildElevatedArrangement('square', 'single', .5, new Map([['0,0', -1]]));
    const scene = { ...terrain, water: true, faces: [...terrain.faces, ...arrangementWater(terrain)] };
    const art = createArtworkProjection(reference, { width, height, rgba }, defaultRegistration, terrain,
      addressId(terrain.cells[0].address), undefined, { ...DEFAULT_TEXTURE_COVERAGE, showFilled: true });
    const frame = referenceFrame([scene], 'oblique', 144);
    const dry = rasterize(terrain, frame, 'oblique', undefined, art);
    const wet = rasterize(scene, frame, 'oblique', undefined, art);
    const underWater = wet.filled?.findIndex((value, i) => Boolean(value && wet.submerged?.[i])) ?? -1;
    expect(underWater).toBeGreaterThanOrEqual(0);
    expect(wet.owner[underWater]).toBe(dry.owner[underWater]);
    expect(scene.faces[wet.owner[underWater]].kind).toBe('top');
    expect(wet.rgba[underWater * 4 + 2]).toBeGreaterThan(dry.rgba[underWater * 4 + 2]);
  });
});
