import { describe, expect, it } from 'vitest';
import { controlPosition, controlValue, SHELF_SIZE_CONTROLS, WATER_SIZE_CONTROLS } from '../src/water-study/controls';
import { DEFAULT_WATER_TRANSITION_SETTINGS, WATER_TRANSITION_FIELDS } from '../src/world-family/render/island-water-transition-settings';
import { DEFAULT_WATER_SETTINGS, WATER_NUMERIC_FIELDS } from '../src/world-family/render/island-water-settings';

describe('full travel water controls', () => {
  it.each(WATER_TRANSITION_FIELDS)('%s maps both ends and preserves saved defaults', (key, _label, min, max) => {
    const log = SHELF_SIZE_CONTROLS.has(key);
    expect(controlValue(0, min, max, log)).toBe(min);
    expect(controlValue(100, min, max, log)).toBe(max);
    const value = DEFAULT_WATER_TRANSITION_SETTINGS[key];
    expect(controlValue(controlPosition(value, min, max, log), min, max, log)).toBeCloseTo(value, 6);
    let previous = -Infinity;
    for (let position = 0; position <= 100; position++) {
      const next = controlValue(position, min, max, log);
      expect(next).toBeGreaterThan(previous);
      previous = next;
    }
  });

  it.each(WATER_NUMERIC_FIELDS)('%s art travel preserves water defaults and endpoints', (key, _parameter, min, maximum) => {
    const max = key === 'transitionDepth' ? maximum - 0.1 : maximum;
    const log = WATER_SIZE_CONTROLS.has(key);
    expect(controlValue(0, min, max, log)).toBe(min);
    expect(controlValue(100, min, max, log)).toBe(max);
    const value = DEFAULT_WATER_SETTINGS[key];
    expect(controlValue(controlPosition(value, min, max, log), min, max, log)).toBeCloseTo(value, 6);
  });
});
