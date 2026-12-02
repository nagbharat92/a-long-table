import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WATER_TRANSITION_SETTINGS, WATER_TRANSITION_FIELDS, validateWaterTransitionSettings,
  waterTransitionParameters, waterTransitionSettingsFromParameters,
} from './render/island-water-transition-settings';
import { createIslandWaterTransition } from './render/island-water-transition';
import type { World } from './core/contracts';
import type { IslandShoreField } from './render/island-shore-field';

const world: World = {
  seed: 902486, generatorVersion: 'water-settings-fixture', provenance: 'test-fixture',
  width: 128, height: 16, tileSize: 8, seaLevel: 0,
  cells: new Uint8Array(2048), heights: new Float32Array(2048),
};
const shore: IslandShoreField = {
  distance: (x, y) => Math.hypot(x, y) - 100,
  sample: () => { throw new Error('Only shore distance should be needed.'); },
};

describe('shelf shape settings', () => {
  it('round-trips every control, preserves fractional URL values and leaves input untouched', () => {
    const settings = { ...DEFAULT_WATER_TRANSITION_SETTINGS, seed: 77, reach: 80.125, channelStretch: 1.15 };
    const params = waterTransitionParameters(settings);
    params.set('water', 'still');
    const before = params.toString();
    expect(waterTransitionSettingsFromParameters(params)).toEqual(settings);
    expect(params.toString()).toBe(before);
    expect(waterTransitionSettingsFromParameters(new URLSearchParams())).toEqual(DEFAULT_WATER_TRANSITION_SETTINGS);
    expect(Object.isFrozen(DEFAULT_WATER_TRANSITION_SETTINGS)).toBe(true);
  });

  it.each(WATER_TRANSITION_FIELDS)('validates %s limits and rejects malformed or duplicate parameters', (key, _label, min, max) => {
    for (const value of [min - 1, max + 1, NaN, Infinity, -Infinity]) {
      expect(() => validateWaterTransitionSettings({ ...DEFAULT_WATER_TRANSITION_SETTINGS, [key]: value })).toThrow();
    }
    const params = waterTransitionParameters(DEFAULT_WATER_TRANSITION_SETTINGS);
    const name = [...params.keys()].find(name => name.toLowerCase() === `shelf${key}`.toLowerCase())!;
    params.append(name, params.get(name)!);
    expect(() => waterTransitionSettingsFromParameters(params)).toThrow(`Duplicate ${name}`);
    for (const value of ['', ' ', 'NaN', 'Infinity', '0x10', '1x']) {
      expect(() => waterTransitionSettingsFromParameters(new URLSearchParams([[name, value]]))).toThrow();
    }
    expect(() => waterTransitionSettingsFromParameters(new URLSearchParams('shelfSeed=1.5'))).toThrow('integer');
  });

  it.each(WATER_TRANSITION_FIELDS)('%s changes the sampled shape without breaking near-shore or ocean bounds', (key, _label, min, max) => {
    const baseline = createIslandWaterTransition(world, shore);
    const value = DEFAULT_WATER_TRANSITION_SETTINGS[key] === min ? max : min;
    const changed = createIslandWaterTransition(world, shore, { ...DEFAULT_WATER_TRANSITION_SETTINGS, [key]: value });
    let difference = 0;
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 24) {
      for (let distance = 0; distance <= 128; distance += 4) {
        const x = Math.cos(angle) * (100 + distance), y = Math.sin(angle) * (100 + distance);
        const sample = changed.sample(x, y, distance);
        expect(sample).toBeGreaterThanOrEqual(0);
        expect(sample).toBeLessThanOrEqual(1);
        if (distance <= 16) expect(sample).toBe(0);
        if (distance >= 120) expect(sample).toBe(1);
        difference += Math.abs(sample - baseline.sample(x, y, distance));
      }
    }
    expect(difference).toBeGreaterThan(0.01);
  });

  it('keeps endpoint combinations finite and continuous, including no distortion or smoothing', () => {
    for (const end of [2, 3] as const) {
      const settings = { ...DEFAULT_WATER_TRANSITION_SETTINGS };
      for (const field of WATER_TRANSITION_FIELDS) settings[field[0]] = field[end];
      const mask = createIslandWaterTransition(world, shore, settings);
      for (let distance = 0; distance <= 128; distance += 0.5) {
        const value = mask.sample(100 + distance, 0);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
      for (const distance of [16, 28, 104, 120]) {
        expect(Math.abs(mask.sample(100 + distance + 0.001, 0) - mask.sample(100 + distance - 0.001, 0))).toBeLessThan(0.01);
      }
    }
  });
});
