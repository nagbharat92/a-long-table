import { DEFAULT_SUN, sunParameters, sunSettingsFromParameters, type SunSettings } from '../world-family/render/island-sun';

export interface LightingV2Settings {
  readonly sun: Readonly<SunSettings>;
  readonly sunEnabled: boolean;
  readonly castShadows: boolean;
  readonly skyCoolness: number;
  readonly aoStrength: number;
  readonly aoMultiplier: number;
  readonly bounceStrength: number;
}

export const APPROVED_LIGHTING_V2: LightingV2Settings = Object.freeze({
  sun: Object.freeze({
    ...DEFAULT_SUN,
    azimuth: 50, elevation: 70, intensity: 1.25, warmth: 0.5, skyFill: 0.5,
    shadowMode: 'contact', shadowStrength: 1, softness: 2,
  }),
  sunEnabled: true,
  castShadows: true,
  skyCoolness: 0,
  aoStrength: 100,
  aoMultiplier: 1,
  bounceStrength: 0,
});

export const DEFAULT_SKY_COOLNESS = 0.25;
export const LIGHT_COLORS = [
  { id: 'daylight', label: 'Neutral daylight', warmth: 0, skyCoolness: 0 },
  { id: 'afternoon', label: 'Late afternoon', warmth: 1, skyCoolness: 0.75 },
] as const;

export function readSkyCoolness(params: URLSearchParams, fallback = DEFAULT_SKY_COOLNESS): number {
  const raw = params.get('skyCoolness');
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error('Sky coolness must be between 0 and 1.');
  }
  return value;
}

export function skyTint(coolness: number): readonly [number, number, number] {
  if (coolness <= DEFAULT_SKY_COOLNESS) {
    const t = coolness / DEFAULT_SKY_COOLNESS;
    return [1 - 0.08*t, 1 - 0.02*t, 1 + 0.08*t];
  }
  const t = (coolness - DEFAULT_SKY_COOLNESS) / (1 - DEFAULT_SKY_COOLNESS);
  return [0.92 - 0.22*t, 0.98 + 0.02*t, 1.08 + 0.35*t];
}

const sunKeys = [...sunParameters(APPROVED_LIGHTING_V2.sun).keys()].filter(key => key !== 'shadowQuality');
export const lightingV2ParameterKeys = [
  ...sunKeys, 'coastSun', 'terrainShadows', 'skyCoolness', 'aoStrength', 'aoMultiplier', 'bounceStrength',
] as const;

export function readLightingV2(params: URLSearchParams, defaults = APPROVED_LIGHTING_V2): LightingV2Settings {
  const sunParams = sunParameters(defaults.sun);
  for (const key of sunKeys) {
    const values = params.getAll(key);
    if (values.length > 1) throw new Error(`Duplicate ${key}.`);
    if (values.length) sunParams.set(key, values[0]);
  }
  const sun = sunSettingsFromParameters(sunParams);
  if (sun.shadowMode !== 'hard' && sun.shadowMode !== 'contact') {
    throw new Error('Terrain shadow mode must be hard or contact.');
  }
  const [shadows = defaults.castShadows ? '1' : '0', ...duplicates] = params.getAll('terrainShadows');
  if (duplicates.length || (shadows !== '0' && shadows !== '1')) throw new Error('Terrain shadows must be 0 or 1.');
  const readPercent = (key: 'aoStrength' | 'bounceStrength', label: string) => {
    const raw = params.get(key) ?? String(defaults[key]);
    const value = Number(raw);
    if (!/^\d{1,3}$/.test(raw) || value > 100) throw new Error(`${label} must be a whole percentage from 0 to 100.`);
    return value;
  };
  const rawMultiplier = params.get('aoMultiplier') ?? String(defaults.aoMultiplier);
  const aoMultiplier = Number(rawMultiplier);
  if (!/^[1-5](?:\.\d)?$/.test(rawMultiplier) || aoMultiplier > 5) throw new Error('AO multiplier must be from 1 to 5 in steps of 0.1.');
  return {
    sun,
    sunEnabled: (params.get('coastSun') ?? (defaults.sunEnabled ? '1' : '0')) === '1',
    castShadows: shadows === '1',
    skyCoolness: readSkyCoolness(params, defaults.skyCoolness),
    aoStrength: readPercent('aoStrength', 'AO strength'),
    aoMultiplier,
    bounceStrength: readPercent('bounceStrength', 'Bounce strength'),
  };
}

export function writeLightingV2(params: URLSearchParams, settings: LightingV2Settings, defaults = APPROVED_LIGHTING_V2) {
  for (const [key, value] of sunParameters(settings.sun)) if (key !== 'shadowQuality') params.set(key, value);
  params.set('coastSun', settings.sunEnabled ? '1' : '0');
  params.set('terrainShadows', settings.castShadows ? '1' : '0');
  params.set('skyCoolness', String(settings.skyCoolness));
  for (const key of ['aoStrength', 'aoMultiplier', 'bounceStrength'] as const) {
    if (settings[key] === defaults[key]) params.delete(key);
    else params.set(key, String(settings[key]));
  }
}

export function lightingV2RenderInputs(settings: LightingV2Settings) {
  return {
    sun: settings.sunEnabled ? settings.sun : undefined,
    castShadows: settings.castShadows,
    skyColor: skyTint(settings.skyCoolness),
    ambientOcclusion: settings.aoStrength * settings.aoMultiplier / 100,
    beachBounce: settings.bounceStrength / 100,
  };
}
