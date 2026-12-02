import { describe, expect, it } from 'vitest';
import { CLOUD_SHADOW_GLSL, cloudTransmission } from './render/island-cloud-shadows';

const sun = { x: 0, y: 0, z: 1 };
const sample = (x: number, y: number, time = 0, seed = 91, z = 0) =>
  cloudTransmission({ x, y, z }, sun, time, seed);
const window = (time = 0, seed = 91, step = 4) => {
  const values: number[] = [];
  for (let y = -512; y < 512; y += step) for (let x = -512; x < 512; x += step) {
    values.push(sample(x, y, time, seed));
  }
  return values;
};
const difference = (a: number[], b: number[]) =>
  a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;

describe('tileable cloud shadow transmission', () => {
  it('exports a resource-free GLSL field with the CPU signature', () => {
    expect(CLOUD_SHADOW_GLSL).toContain('float cloudTransmission(vec3 point, vec3 sunDirection, float seconds, float seed)');
    expect(CLOUD_SHADOW_GLSL).not.toMatch(/\b(sin|cos|texture2D|sampler2D|uniform)\b/);
  });

  it('varies cloud darkness within range and is exactly rewindable', () => {
    const before = window(-31.25);
    window(82000);
    expect(window(-31.25)).toEqual(before);
    const shadows = [...new Set(window())].filter(value => value < 1);
    expect(shadows.length).toBeGreaterThan(5);
    expect(Math.min(...shadows)).toBeLessThan(0.6);
    expect(Math.max(...shadows)).toBeGreaterThan(0.7);
    for (const time of [-Number.MAX_VALUE, -1048576, -100, 0, 100, 1048576, Number.MAX_VALUE]) {
      expect(window(time, -117, 16).every(value => value === 1 || value >= 0.55 && value <= 0.75)).toBe(true);
    }
    expect(window(0, 1)).not.toEqual(window(0, 2));
  });

  it('has differently sized, proportioned, rounded single-tone clouds and unequal clear gaps', () => {
    const side = 192, step = 8;
    const field = Array.from({ length: side * side }, (_, i) =>
      sample((i % side - side / 2) * step, (Math.floor(i / side) - side / 2) * step));
    const seen = new Set<number>();
    const clouds: { width: number; height: number; area: number }[] = [];
    for (let start = 0; start < field.length; start++) {
      if (seen.has(start) || field[start] === 1) continue;
      const queue = [start], tones = new Set<number>();
      let minX = side, minY = side, maxX = 0, maxY = 0, clipped = false;
      seen.add(start);
      for (let cursor = 0; cursor < queue.length; cursor++) {
        const index = queue[cursor], x = index % side, y = Math.floor(index / side);
        tones.add(field[index]);
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        if (x === 0 || y === 0 || x === side - 1 || y === side - 1) clipped = true;
        const neighbors = [
          ...(x > 0 ? [index - 1] : []), ...(x < side - 1 ? [index + 1] : []),
          ...(y > 0 ? [index - side] : []), ...(y < side - 1 ? [index + side] : []),
        ];
        for (const next of neighbors) if (!seen.has(next) && field[next] < 1) {
          seen.add(next);
          queue.push(next);
        }
      }
      if (!clipped && tones.size === 1) {
        clouds.push({ width: maxX - minX + 1, height: maxY - minY + 1, area: queue.length });
      }
    }
    expect(clouds.length).toBeGreaterThanOrEqual(4);
    const areas = clouds.map(cloud => cloud.area);
    const aspects = clouds.map(cloud => cloud.width / cloud.height);
    const fullness = clouds.map(cloud => cloud.area / (cloud.width * cloud.height));
    expect(Math.max(...areas) / Math.min(...areas)).toBeGreaterThan(1.5);
    expect(Math.max(...aspects) / Math.min(...aspects)).toBeGreaterThan(1.3);
    expect(Math.max(...fullness) - Math.min(...fullness)).toBeGreaterThan(0.02);
    expect(fullness.every(value => value > 0.55 && value < 0.95)).toBe(true);
    const gaps: number[] = [];
    for (let y = 0; y < side; y += 8) {
      let gap = 0, enteredCloud = false;
      for (let x = 0; x < side; x++) {
        if (field[y * side + x] === 1) gap++;
        else {
          if (enteredCloud && gap > 0) gaps.push(gap * step);
          gap = 0;
          enteredCloud = true;
        }
      }
    }
    expect(gaps.length).toBeGreaterThan(10);
    expect(Math.max(...gaps) / Math.min(...gaps)).toBeGreaterThan(1.5);
  });

  it.each([0, 1, 12, 91, 153028, 153058, -71])('keeps restrained shadow coverage for seed %i', seed => {
    for (const time of [-500, 0, 500]) {
      const values = window(time, seed, 4);
      const coverage = values.filter(value => value < 1).length / values.length;
      expect(coverage, `seed ${seed}, time ${time}: ${coverage}`).toBeGreaterThanOrEqual(0.18);
      expect(coverage, `seed ${seed}, time ${time}: ${coverage}`).toBeLessThanOrEqual(0.5);
    }
  });

  it('moves visibly within seconds while changing only a small fraction of pixels per frame', () => {
    const before = window();
    const frame = window(1 / 60);
    const ten = window(10), thirty = window(30);
    const changed = frame.filter((value, i) => value !== before[i]).length / frame.length;
    expect(changed).toBeLessThan(0.005);
    expect(difference(before, ten)).toBeGreaterThan(0.015);
    expect(difference(before, thirty)).toBeGreaterThan(difference(before, ten));
    expect(difference(before, thirty)).toBeLessThan(0.25);
  });

  it('advects the whole silhouette at (3, 1.5) units per second without a second moving layer', () => {
    for (const time of [-20, 2, 10, 100]) for (let y = -256; y < 256; y += 16) {
      for (let x = -256; x < 256; x += 16) {
        expect(sample(x + time * 3, y + time * 1.5, time)).toBe(sample(x, y));
      }
    }
  });

  it('has broad coherent masses rather than spatial sparkle', () => {
    let transitions = 0, comparisons = 0;
    const runs: number[] = [];
    for (let y = -512; y < 512; y += 8) {
      let previous = sample(-512, y) < 1, run = 1;
      for (let x = -511; x < 512; x++) {
        const current = sample(x, y) < 1;
        if (previous !== current) { transitions++; runs.push(run); run = 0; }
        run++;
        previous = current;
        comparisons++;
      }
    }
    expect(transitions / comparisons).toBeLessThan(0.025);
    const interiorRuns = runs.filter(length => length >= 4).sort((a, b) => a - b);
    expect(interiorRuns[Math.floor(interiorRuns.length / 2)]).toBeGreaterThan(80);
    expect(interiorRuns[Math.floor(interiorRuns.length / 2)]).toBeLessThan(400);
  });

  it('quantizes projected positions to a one-unit grid before adding continuous wind', () => {
    for (const time of [-22.5, 0, 22.5]) for (let x = -120; x < 120; x += 3) {
      expect(sample(x + 0.01, 31.01, time)).toBe(sample(x + 0.99, 31.99, time));
      expect(sample(x - 0.99, -31.99, time)).toBe(sample(x - 0.01, -31.01, time));
    }
    expect(window(0.5)).not.toEqual(window(0));
  });

  it('projects in x/y onto z=120, preserves sun scaling and handles terrain height', () => {
    const tilted = { x: 0.5, y: -0.25, z: 1 };
    let heightChanges = 0;
    for (let x = -256; x < 256; x += 4) for (let y = -256; y < 256; y += 8) {
      const point = { x: x + 0.125, y: y + 0.125, z: 32 };
      const value = cloudTransmission(point, tilted, 17, 12);
      expect(value).toBe(sample(point.x + 44, point.y - 22, 17, 12));
      expect(value).toBe(cloudTransmission(point, { x: 2, y: -1, z: 4 }, 17, 12));
      expect(sample(x, y, 17, 12, 32)).toBe(sample(x, y, 17, 12, 0));
      expect(cloudTransmission({ ...point, z: 120 }, tilted, 17, 12)).toBe(sample(point.x, point.y, 17, 12));
      heightChanges += Number(value !== cloudTransmission({ ...point, z: 0 }, tilted, 17, 12));
    }
    expect(heightChanges).toBeGreaterThan(100);
  });

  it('closes the long time loop seamlessly and supports negative time', () => {
    for (const time of [-1048586, -32.5, 0, 32.5, 1048586]) {
      expect(window(time, 12, 16)).toEqual(window(time + 4096, 12, 16));
      expect(window(time, 12, 16)).toEqual(window(time + 1048576, 12, 16));
    }
    expect(difference(window(-0.125), window(0.125))).toBeLessThan(0.005);
    expect(window(-0.125, 91, 16)).toEqual(window(4095.875, 91, 16));
    expect(window(0, 91, 16)).toEqual(window(1048576, 91, 16));
  });

  it('tiles the spatial field without a wrapping seam and defines fractional/negative seed phases', () => {
    for (const time of [-123.5, 0, 123.5]) for (let x = -256; x < 256; x += 4) {
      expect(sample(x, 81, time)).toBe(sample(x + 24576, 81, time));
      expect(sample(81, x, time)).toBe(sample(81, x - 24576, time));
      expect(sample(x, 81, time)).toBe(sample(x + 6144, 81, time));
      expect(sample(81, x, time)).toBe(sample(81, x - 6144, time));
      expect(sample(x, 81, time, -0.5)).toBe(sample(x, 81, time, 250));
      expect(sample(x, 81, time, 91.75)).toBe(sample(x, 81, time, 91));
      expect(sample(x, 81, time, 91 + 251)).toBe(sample(x, 81, time, 91));
    }
  });

  it('rejects invalid numbers and sun directions explicitly rather than silently falling back', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(() => cloudTransmission({ x: 0, y: 0, z: 0, [axis]: bad }, sun, 0, 0)).toThrow(/finite/);
        expect(() => cloudTransmission({ x: 0, y: 0, z: 0 }, { ...sun, [axis]: bad }, 0, 0)).toThrow(/finite/);
      }
      expect(() => sample(0, 0, bad)).toThrow(/finite/);
      expect(() => sample(0, 0, 0, bad)).toThrow(/finite/);
    }
    for (const z of [0, -1]) {
      expect(() => cloudTransmission({ x: 0, y: 0, z: 0 }, { ...sun, z }, 0, 0)).toThrow(/positive z/);
    }
    expect(() => cloudTransmission({ x: 0, y: 0, z: 0 },
      { x: Number.MAX_VALUE, y: 0, z: Number.MIN_VALUE }, 0, 0)).toThrow(/projection must remain finite/);
  });
});
