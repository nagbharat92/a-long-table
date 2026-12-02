import { describe, expect, it } from 'vitest';
import type { World } from './core/contracts';
import type { IslandShoreField } from './render/island-shore-field';
import { createIslandWaterTransition } from './render/island-water-transition';

const world: World = {
  seed: 902486, generatorVersion: 'water-mask-fixture', provenance: 'test-fixture',
  width: 128, height: 16, tileSize: 8, seaLevel: 0,
  cells: new Uint8Array(2048), heights: new Float32Array(2048),
};
const shore: IslandShoreField = {
  distance: (_x, y) => y,
  sample: () => { throw new Error('Transition construction only needs the geometric coast distance.'); },
};

describe('coherent shallow-to-deep shelf field', () => {
  it.each([902486, 77, 153028])('keeps a dominant connected ocean with varied nearby fragments for seed %i', seed => {
    const mask = createIslandWaterTransition({ ...world, seed }, shore);
    const width = 513, height = 65;
    const wet = new Uint8Array(width * height), reached = new Uint8Array(wet.length);
    const queue: number[] = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const value = mask.sample(x * 2, y * 2);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
      if (y * 2 <= 16) expect(value).toBe(0);
      if (y * 2 >= 120) expect(value).toBe(1);
      const i = y * width + x;
      wet[i] = value >= 0.5 ? 1 : 0;
      if (y === height - 1) { reached[i] = 1; queue.push(i); }
    }
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const i = queue[cursor], x = i % width, y = Math.floor(i / width);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nx = x + dx, ny = y + dy, next = ny * width + nx;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height || !wet[next] || reached[next]) continue;
        reached[next] = 1; queue.push(next);
      }
    }
    const offshore = queue.slice();
    const fragments: { pixels: number; width: number; height: number; gap: number }[] = [];
    for (let start = 0; start < wet.length; start++) {
      if (!wet[start] || reached[start]) continue;
      const component = [start];
      reached[start] = 1;
      let left = width, right = 0, top = height, bottom = 0, gap = Infinity;
      for (let cursor = 0; cursor < component.length; cursor++) {
        const i = component[cursor], x = i % width, y = Math.floor(i / width);
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const nx = x + dx, ny = y + dy, next = ny * width + nx;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height || !wet[next] || reached[next]) continue;
          reached[next] = 1; component.push(next);
        }
      }
      for (const i of offshore) {
        const x = i % width, y = Math.floor(i / width);
        gap = Math.min(gap, Math.hypot(Math.max(left - x, 0, x - right),
          Math.max(top - y, 0, y - bottom)) * 2);
      }
      fragments.push({ pixels: component.length, width: (right - left + 1) * 2,
        height: (bottom - top + 1) * 2, gap });
    }
    // Field topology varies by seed; pieces are no longer stamped into equal-sized, separated slots.
    expect(fragments.length).toBeGreaterThanOrEqual(3);
    expect(fragments.every(fragment => fragment.width <= 48 && fragment.height <= 48)).toBe(true);
    const sizes = fragments.map(fragment => fragment.pixels);
    expect(Math.max(...sizes)).toBeGreaterThan(Math.min(...sizes) * 4);
    expect(fragments.every(fragment => fragment.gap > 0 && fragment.gap < 40)).toBe(true);
    const fragmentPixels = fragments.reduce((sum, fragment) => sum + fragment.pixels, 0);
    expect(fragmentPixels / (offshore.length + fragmentPixels)).toBeLessThan(0.06);
  });

  it('varies shelf width and intrusion density while retaining quiet stretches', () => {
    const mask = createIslandWaterTransition(world, shore);
    const depths: number[] = [];
    const sectors = new Array<number>(8).fill(0);
    for (let x = 0; x < 1024; x += 2) {
      let firstBlue = 128;
      for (let y = 18; y <= 120; y += 2) {
        const value = mask.sample(x, y);
        if (value >= 0.5) { firstBlue = y; break; }
      }
      depths.push(firstBlue);
      if (firstBlue < 55) sectors[Math.floor(x / 128)]++;
    }
    expect(Math.max(...depths) - Math.min(...depths)).toBeGreaterThan(30);
    expect(Math.max(...sectors) - Math.min(...sectors)).toBeGreaterThan(20);
    expect(depths.filter(depth => depth >= 70).length / depths.length).toBeGreaterThan(0.15);
    expect(depths.filter(depth => depth < 55).length / depths.length).toBeGreaterThan(0.1);
  });

  it('uses finer contour changes instead of broad circular bites', () => {
    const mask = createIslandWaterTransition(world, shore);
    const spans: number[] = [];
    let span = 0;
    for (let x = 0; x <= 1024; x += 2) {
      if (x < 1024 && mask.sample(x, 54) >= 0.5) span += 2;
      else if (span) { spans.push(span); span = 0; }
    }
    expect(spans.length).toBeGreaterThanOrEqual(6);
    expect(Math.max(...spans)).toBeLessThanOrEqual(64);
  });

  it('breaks a circular coast into unequal shelves without a seam at either distance bound', () => {
    const circularShore = { ...shore, distance: (x: number, y: number) => Math.hypot(x, y) - 100 };
    const mask = createIslandWaterTransition(world, circularShore);
    const widths: number[] = [];
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 64) {
      const sample = (distance: number) =>
        mask.sample(Math.cos(angle) * (100 + distance), Math.sin(angle) * (100 + distance));
      let width = 120;
      for (let distance = 18; distance <= 120; distance += 2) {
        if (sample(distance) >= 0.5) { width = distance; break; }
      }
      widths.push(width);
      for (const distance of [16, 28, 104, 120]) {
        expect(Math.abs(sample(distance + 0.01) - sample(distance - 0.01))).toBeLessThan(0.01);
      }
    }
    expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(40);
    expect(new Set(widths).size).toBeGreaterThan(15);
  });

  it('is deterministic, seed-dependent, continuous and rejects invalid coordinates', () => {
    const mask = createIslandWaterTransition(world, shore);
    const repeated = createIslandWaterTransition(world, shore);
    const changed = createIslandWaterTransition({ ...world, seed: world.seed + 1 }, shore);
    let differences = 0;
    for (let x = 0; x < 1024; x += 4) for (let y = 24; y < 112; y += 4) {
      const value = mask.sample(x, y);
      expect(repeated.sample(x, y)).toBe(value);
      expect(Math.abs(mask.sample(x + 0.1, y + 0.1) - value)).toBeLessThan(0.04);
      if (changed.sample(x, y) !== value) differences++;
    }
    expect(differences).toBeGreaterThan(500);
    for (const value of [NaN, Infinity, -Infinity]) {
      expect(() => mask.sample(value, 0)).toThrow('finite');
      expect(() => mask.sample(0, value)).toThrow('finite');
    }
    expect(mask.sample(0, 0, Infinity)).toBe(1);
    expect(() => mask.sample(0, 0, NaN)).toThrow('shore distance');
  });
});
