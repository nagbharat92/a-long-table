import { describe, expect, it } from 'vitest';
import type { LandTriangle } from './core/landform-study';
import { createDefaultLayersInspection, type LandDiagnostics } from './render/landform-diagnostics';
import { settlementOverlayColor } from './render/island-settlement-overlay';
import { settlementParameters, settlementSettingsFromParameters } from './render/island-settlement-settings';
import { DEFAULT_SETTLEMENT_SETTINGS, type IslandSettlements } from './render/island-settlements';

const triangle: LandTriangle = {
  plane: 'top', level: 0,
  vertices: [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }, { x: 0, y: 100, z: 0 }],
};
const study: IslandSettlements = {
  status: 'ready', message: 'Placement fixture.', settings: DEFAULT_SETTLEMENT_SETTINGS, rejected: [],
  opportunities: [{ id: 'opportunity-1', center: { x: 50, y: 70 }, radius: 12, roadside: false, status: 'land budget' }],
  circles: [{ id: 'M1', kind: 'main', center: { x: 24, y: 24 }, radius: 20, farmlandArea: 0 },
    { id: 'H1', kind: 'hamlet', center: { x: 76, y: 24 }, radius: 16, farmlandArea: 1609 }],
};
const base = [100, 140, 70] as const;

describe('settlement placement presentation', () => {
  it('distinguishes main and smaller circles with restrained interiors and stronger outlines', () => {
    const main = settlementOverlayColor(study, triangle, { x: 43.5, y: 24, z: 0 }, base);
    const hamlet = settlementOverlayColor(study, triangle, { x: 91.5, y: 24, z: 0 }, base);
    expect(main[0]).toBeGreaterThan(hamlet[0]);
    expect(hamlet[2]).toBeGreaterThan(main[2]);
    const interior = settlementOverlayColor(study, triangle, { x: 30, y: 24, z: 0 }, base);
    expect(Math.abs(interior[0] - base[0])).toBeLessThan(Math.abs(main[0] - base[0]));
    expect(settlementOverlayColor(study, triangle, { x: 52, y: 24, z: 0 }, base)).toBe(base);
    expect(settlementOverlayColor(undefined, triangle, { x: 24, y: 24, z: 0 }, base)).toBe(base);
    expect(base).toEqual([100, 140, 70]);
  });

  it('never draws the overlay on walls, uplands, submerged ground or gully surfaces', () => {
    for (const patch of [
      { plane: 'light' as const }, { level: 1 }, { submerged: true }, { ascentId: 0 },
    ]) {
      expect(settlementOverlayColor(study, { ...triangle, ...patch }, { x: 24, y: 24, z: 0 }, base)).toBe(base);
    }
    expect(settlementOverlayColor(study, triangle, { x: 24, y: 24, z: 8 }, base)).toBe(base);
  });

  it('preserves all material and geometry diagnostic meanings', () => {
    const layers = createDefaultLayersInspection();
    layers.base.normals = true;
    for (const diagnostics of [
      { checker: true }, { wireframe: true }, { regions: true }, { groundMask: true }, { layers },
    ] satisfies LandDiagnostics[]) {
      expect(settlementOverlayColor(study, triangle, { x: 24, y: 24, z: 0 }, base, diagnostics)).toBe(base);
    }
  });

  it('only shows alternative opportunity outlines when explicitly enabled', () => {
    const point = { x: 50, y: 58.5, z: 0 };
    expect(settlementOverlayColor(study, triangle, point, base)).toBe(base);
    expect(settlementOverlayColor(study, triangle, point, base, {}, true)).not.toBe(base);
    expect(settlementOverlayColor(study, triangle, point, base, { regions: true }, true)).toBe(base);
  });
});

describe('settlement placement URL settings', () => {
  it('defaults off and round-trips independently of the main-road toggle', () => {
    const initial = settlementSettingsFromParameters(new URLSearchParams());
    expect(initial.enabled).toBe(false);
    expect(settlementParameters(initial.settings, false).toString()).toBe('');
    const parsed = settlementSettingsFromParameters(new URLSearchParams(
      'settlements=1&settlementMain=28&settlementHamlet=18&settlementGap=24&settlementCountryside=65&mainRoad=0',
    ));
    expect(parsed.enabled).toBe(true);
    expect(parsed.settings.mainRadius).toBe(28);
    expect(parsed.settings.hamletRadius).toBe(18);
    expect(parsed.settings.gap).toBe(24);
    expect(parsed.settings.countrysidePercent).toBe(65);
    expect(parsed.settings.minFarmlandArea).toBe(Math.ceil(Math.PI * 18 ** 2 * 2));
    expect(settlementSettingsFromParameters(settlementParameters(parsed.settings, true))).toEqual(parsed);
    const disabled = settlementSettingsFromParameters(settlementParameters(parsed.settings, false));
    expect(disabled.enabled).toBe(false);
    expect(disabled.settings).toEqual(parsed.settings);
  });

  it('persists opportunity visibility without changing placement settings', () => {
    const parsed = settlementSettingsFromParameters(new URLSearchParams('settlements=1&settlementCandidates=1'));
    expect(parsed.showOpportunities).toBe(true);
    const roundtrip = settlementSettingsFromParameters(settlementParameters(parsed.settings, true, true));
    expect(roundtrip).toEqual(parsed);
  });

  it.each([
    'settlements=yes', 'settlements=1&settlements=0', 'settlementMain=17', 'settlementMain=65',
    'settlementHamlet=11', 'settlementHamlet=49', 'settlementGap=7', 'settlementGap=65',
    'settlementMain=24.5', 'settlementGap=NaN', 'settlementHamlet=16&settlementHamlet=18',
    'settlementCountryside=-1', 'settlementCountryside=91', 'settlementCountryside=50.5',
    'settlementCandidates=yes', 'settlementCandidates=1&settlementCandidates=0',
  ])('rejects invalid study settings: %s', query => {
    expect(() => settlementSettingsFromParameters(new URLSearchParams(query))).toThrow();
  });
});
