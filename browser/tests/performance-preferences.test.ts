import { describe, expect, it } from 'vitest';
import { defaultPerformancePreferences, restorePerformancePreferences } from '../src/character-registration/performance-inspector';
import type { DisplacementPreset } from '../src/components/performance-displacement';
import { hopProportions, relaxedHopProportions, travelProportions, type PerformanceProportions } from '../src/components/performance-proportions';

function legacy<T extends DisplacementPreset & { proportions: PerformanceProportions }>(preset: T) {
  const { pullbackDistance: _pullback, slideDistance: _slide, proportions: _proportions, ...saved } = preset;
  return saved;
}

describe('saved performance displacement', () => {
  it('keeps V0.8.2 hop presets on Legacy and Constant without resetting their tuning', () => {
    const baseline = defaultPerformancePreferences;
    const { verticalMotion: _motion, airborneDeformation: _deformation, ...oldCross } = baseline.hop.presets.cross;
    const cross = { ...oldCross, height: 1.35, airborneMs: 312,
      proportions: { ...oldCross.proportions, movement: { horizontal: 0.9, vertical: 1.09, preserveArea: false } } };
    const saved = { ...baseline, hop: { ...baseline.hop, presets: { cross } } };
    const restored = restorePerformancePreferences(saved);
    expect(restored.hop.presets.cross).toEqual({ ...cross, verticalMotion: 'legacy', airborneDeformation: 'constant' });
    expect(restored.hop.presets.ascend).toMatchObject({ verticalMotion: 'ballistic', airborneDeformation: 'velocity' });
    expect(restorePerformancePreferences(restored)).toEqual(restored);
  });

  it('adds independent defaults to older presets without changing existing calibration', () => {
    const baseline = defaultPerformancePreferences;
    const { ascend, descend, cross } = baseline.hop.presets;
    const saved = {
      ...baseline,
      speed: 0.5 as const,
      path: 'single' as const,
      timing: { ...baseline.timing, compression: 0.75 },
      preset: { ...legacy(baseline.preset), travelMs: 300, anticipationTilt: 11 },
      hop: { ...baseline.hop, scenario: 'cross' as const, presets: {
        ascend: { ...legacy(ascend), anticipationMs: 170 },
        descend: { ...legacy(descend), height: 0.7 },
        cross: { ...legacy(cross), airborneMs: 360, height: 1.5 },
      } },
    };
    const restored = restorePerformancePreferences(saved);
    expect(restored).toEqual({ ...saved,
      preset: { ...saved.preset, pullbackDistance: 0.05, slideDistance: 0, proportions: travelProportions },
      hop: { ...saved.hop, presets: {
        ascend: { ...saved.hop.presets.ascend, pullbackDistance: 0.10, slideDistance: 0, proportions: hopProportions },
        descend: { ...saved.hop.presets.descend, pullbackDistance: 0.05, slideDistance: 0, proportions: relaxedHopProportions },
        cross: { ...saved.hop.presets.cross, pullbackDistance: 0.10, slideDistance: 0, proportions: relaxedHopProportions },
      } },
    });
    restored.preset.pullbackDistance = 0;
    restored.hop.presets.descend.slideDistance = 0.15;
    restored.hop.presets.cross.proportions = { ...hopProportions,
      settle: { horizontal: 0.83, vertical: 1 / 0.83, preserveArea: true } };
    expect(restorePerformancePreferences(restored)).toEqual(restored);
  });
});
