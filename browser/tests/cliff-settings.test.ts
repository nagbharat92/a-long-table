import { describe, expect, it } from 'vitest';
import {
  CLIFF_FIELDS, DEFAULT_CLIFF_SETTINGS, cliffParameters,
  cliffSettingsFromParameters, validateCliffSettings,
} from '../src/uplands-study/cliff-settings';

describe('GPU cliff settings contract', () => {
  it('round-trips both modes and every parameter without mutating callers', () => {
    expect(CLIFF_FIELDS).toHaveLength(20);
    expect(new Set(CLIFF_FIELDS.map(([key]) => key)).size).toBe(20);
    for (const mode of ['volume', 'tile'] as const) {
      const settings = { ...DEFAULT_CLIFF_SETTINGS, mode, patternSeed: 9024, rotation: -37, offsetY: 28.5 };
      const params = cliffParameters(settings);
      expect(params.get('rockMode')).toBe(mode);
      expect(params.get('rockPatternSeed')).toBe('9024');
      expect(params.get('rockOffsetY')).toBe('28.5');
      expect(cliffSettingsFromParameters(params)).toEqual(settings);
      expect(validateCliffSettings(settings)).not.toBe(settings);
    }
    const empty = new URLSearchParams('seed=1');
    expect(cliffSettingsFromParameters(empty)).toEqual(DEFAULT_CLIFF_SETTINGS);
    expect(empty.toString()).toBe('seed=1');
    expect(Object.isFrozen(DEFAULT_CLIFF_SETTINGS)).toBe(true);
  });

  it.each(CLIFF_FIELDS)('validates %s bounds and finite numeric types', (key, _label, min, max, step, group) => {
    expect(step).toBeGreaterThan(0);
    expect(['Structure', 'Weathering', 'Surface', 'Wrapping']).toContain(group);
    for (const value of [min, max]) expect(validateCliffSettings({ ...DEFAULT_CLIFF_SETTINGS, [key]: value })[key]).toBe(value);
    for (const value of [min-1, max+1, NaN, Infinity, -Infinity, '1', null, undefined]) {
      expect(() => validateCliffSettings({ ...DEFAULT_CLIFF_SETTINGS, [key]: value })).toThrow();
    }
    const name = `rock${key[0].toUpperCase()}${key.slice(1)}`;
    expect(() => cliffSettingsFromParameters(new URLSearchParams(`${name}=1&${name}=1`))).toThrow(`Duplicate ${name}.`);
  });

  it.each(['', ' ', 'NaN', 'Infinity', '0x10', '1px', '1_000', '++1'])('rejects invalid URL number %j', value => {
    expect(() => cliffSettingsFromParameters(new URLSearchParams({ rockScale: value }))).toThrow();
  });

  it('rejects invalid modes, duplicates and fractional seeds', () => {
    expect(() => cliffSettingsFromParameters(new URLSearchParams('rockMode=tile&rockMode=volume'))).toThrow('Duplicate rockMode.');
    expect(() => cliffSettingsFromParameters(new URLSearchParams('rockMode=other'))).toThrow('Invalid rockMode.');
    expect(() => validateCliffSettings({ ...DEFAULT_CLIFF_SETTINGS, patternSeed: 1.5 })).toThrow('integer');
    expect(cliffSettingsFromParameters(new URLSearchParams('rockScale=1e1')).scale).toBe(10);
  });
});
