import { describe, expect, it } from 'vitest';
import {
  APPROVED_LIGHTING_V2, lightingV2RenderInputs, readLightingV2, writeLightingV2,
} from '../src/lighting-v2/settings';

describe('shared Lighting V2', () => {
  it('uses the approved lighting independently of the scene and camera', () => {
    const settings = readLightingV2(new URLSearchParams('seed=42&view=1'));
    expect(settings).toEqual(APPROVED_LIGHTING_V2);
    expect(lightingV2RenderInputs(settings)).toEqual({
      sun: settings.sun, castShadows: true, skyColor: [1, 1, 1], ambientOcclusion: 1, beachBounce: 0,
    });
  });

  it('round-trips explicit off and zero values without touching scene parameters', () => {
    const params = new URLSearchParams('seed=42&view=1&coastSun=0&terrainShadows=0&sunAzimuth=0&aoStrength=0');
    const settings = readLightingV2(params);
    writeLightingV2(params, settings);
    expect(readLightingV2(params)).toEqual(settings);
    expect(settings).toMatchObject({ sun: { azimuth: 0 }, sunEnabled: false, castShadows: false, aoStrength: 0 });
    expect(lightingV2RenderInputs(settings).sun).toBeUndefined();
    expect(params.get('seed')).toBe('42');
    expect(params.get('view')).toBe('1');
  });

  it('supports independent defaults and validates overrides', () => {
    const defaults = { ...APPROVED_LIGHTING_V2, aoStrength: 0, skyCoolness: 0.25,
      sun: { ...APPROVED_LIGHTING_V2.sun, shadowMode: 'hard' as const } };
    const params = new URLSearchParams('aoStrength=60&aoMultiplier=2.5&bounceStrength=40');
    expect(lightingV2RenderInputs(readLightingV2(params, defaults))).toMatchObject({
      sun: { shadowMode: 'hard' }, skyColor: [0.92, 0.98, 1.08], ambientOcclusion: 1.5, beachBounce: 0.4,
    });
    expect(() => readLightingV2(new URLSearchParams('shadowMode=filtered'))).toThrow('Terrain shadow mode');
    expect(() => readLightingV2(new URLSearchParams('aoStrength=200'))).toThrow('AO strength');
  });
});
