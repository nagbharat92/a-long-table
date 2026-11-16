import { describe, expect, it } from 'vitest';
import { cloudReflectionCoverage, cloudReflectionRay, reflectClouds } from './render/island-cloud-reflections';
import { cloudTransmission } from './render/island-cloud-shadows';
import { createIslandSun, DEFAULT_SUN } from './render/island-sun';
import { createWaterSurfaceResponse, waterSurfaceNormal, waterViewDirection } from './render/island-water-surface';
import type { SurfaceColor } from './render/island-surface';

const up = { x: 0, y: 0, z: 1 };
const base: SurfaceColor = [45, 100, 113];

describe('restrained cloud reflections', () => {
  it('reflects the eye direction, not the sunlight direction, and rotates with the camera', () => {
    for (const projection of ['current', 'oblique', 'plan'] as const) {
      for (const yaw of [0, 0.7, Math.PI]) {
        const view = waterViewDirection(projection, yaw);
        const ray = cloudReflectionRay(up, view);
        expect(ray.x).toBeCloseTo(-view.x, 12);
        expect(ray.y).toBeCloseTo(-view.y, 12);
        expect(ray.z).toBeCloseTo(view.z, 12);
        const point = { x: 15, y: 68, z: 0 };
        const samples = [-2, 0, 2].map(offset => (1 - cloudTransmission(
          { ...point, x: point.x + offset }, ray, 30, 77)) / 0.45);
        expect(cloudReflectionCoverage(point, up, view, 30, 77))
          .toBeCloseTo(samples[0] * 0.25 + samples[1] * 0.5 + samples[2] * 0.25, 12);
      }
    }
  });

  it('preserves empty sky, follows the same cloud clock, and closes the cloud loop', () => {
    const view = waterViewDirection('oblique');
    let covered = 0, clear = 0, moving = 0;
    for (let y = -100; y < 500; y += 12) for (let x = -100; x < 500; x += 12) {
      const point = { x, y, z: 0 };
      const coverage = cloudReflectionCoverage(point, up, view, 0, 77);
      const color = reflectClouds(base, point, up, view, 0, 77, 0.3);
      expect(reflectClouds(base, point, up, view, 4096, 77, 0.3)).toEqual(color);
      expect(color.every((v, i) => v >= base[i] && v - base[i] <= 22)).toBe(true);
      if (coverage === 0) { clear++; expect(color).toBe(base); }
      if (coverage > 0) covered++;
      if (coverage !== cloudReflectionCoverage(point, up, view, 30, 77)) moving++;
      const translated = cloudReflectionCoverage({ x: x + 90, y: y + 45, z: 0 }, up, view, 30, 77);
      expect(translated).toBeCloseTo(coverage, 12);
    }
    expect(covered).toBeGreaterThan(100);
    expect(clear).toBeGreaterThan(100);
    expect(moving).toBeGreaterThan(100);
  });

  it('uses filtered existing wave normals without destroying the cloud silhouette', () => {
    const view = waterViewDirection('oblique');
    const flat = cloudReflectionRay(up, view);
    let moving = 0;
    for (let y = 0; y < 128; y += 4) for (let x = 0; x < 128; x += 4) {
      const normal = waterSurfaceNormal(x, y, 0);
      const ray = cloudReflectionRay(normal, view);
      expect(Math.hypot(ray.x, ray.y, ray.z)).toBeCloseTo(1, 12);
      const displacement = Math.hypot(
        120 * (ray.x / ray.z - flat.x / flat.z),
        120 * (ray.y / ray.z - flat.y / flat.z));
      expect(displacement).toBeLessThan(12);
      if (displacement > 0.5) moving++;
    }
    expect(moving).toBeGreaterThan(200);
  });

  it('is opt-in and follows sky fill rather than direct sun or terrain shadow visibility', () => {
    const sun = createIslandSun([], { ...DEFAULT_SUN, mapSize: 512 });
    let enabled = false, seconds = 0;
    const field = { seed: 77, seconds: () => seconds, enabled: () => enabled };
    const baseline = createWaterSurfaceResponse(sun, 'oblique');
    const variant = createWaterSurfaceResponse(sun, 'oblique', undefined, field);
    expect(variant(base, 0, 0, 0, 0, 1)).toEqual(baseline(base, 0, 0, 0, 0, 1));
    enabled = true;
    let changed = 0;
    for (let y = 0; y < 500; y += 20) for (let x = 0; x < 500; x += 20) {
      const a = variant(base, x, y, 0, 0, 1);
      changed += Number(a.some((v, i) => v !== baseline(base, x, y, 0, 0, 1)[i]));
      seconds = 30;
      variant(base, x, y, 0, 0, 1);
      seconds = 0;
      expect(variant(base, x, y, 0, 0, 1)).toEqual(a);
    }
    expect(changed).toBeGreaterThan(3);
    const dark = createWaterSurfaceResponse(createIslandSun([], { ...DEFAULT_SUN, skyFill: 0, intensity: 0 }), 'oblique', undefined, field);
    expect(dark([0, 0, 0], 24, 50, 0, 0, 1)).toEqual([0, 0, 0]);
    expect(reflectClouds(base, up, up, up, 0, 77, 0)).toBe(base);
  });

  it('rejects invalid normals, view directions, coordinates, clocks, seeds and lighting', () => {
    for (const value of [NaN, Infinity, -Infinity]) {
      expect(() => cloudReflectionRay({ ...up, x: value }, up)).toThrow('finite');
      expect(() => cloudReflectionRay(up, { ...up, y: value })).toThrow('finite');
      expect(() => cloudReflectionCoverage({ ...up, x: value }, up, up, 0, 77)).toThrow('finite');
      expect(() => cloudReflectionCoverage(up, up, up, value, 77)).toThrow('finite');
      expect(() => cloudReflectionCoverage(up, up, up, 0, value)).toThrow('finite');
      expect(() => reflectClouds(base, up, up, up, 0, 77, value)).toThrow('finite');
    }
    expect(() => cloudReflectionRay({ ...up, z: 0 }, up)).toThrow('upward');
    expect(() => cloudReflectionRay(up, { ...up, z: -1 })).toThrow('upward');
  });
});
