import { BEACH_WASH_REACH, BEACH_WAVE_OFFSHORE } from '../world-family/render/island-beach-wash';

export const waveFields = [
  ['speed', 'Speed', 'waveSpeed', 50, 150, 5],
  ['reach', 'Run-up reach', 'waveReach', 0, BEACH_WASH_REACH, 0.5],
  ['foam', 'Foam strength', 'waveFoam', 0, 100, 1],
  ['wet', 'Wet sand strength', 'waveWet', 0, 100, 1],
  ['spacing', 'Arc spacing', 'arcSpacing', 2, 32, 0.5],
] as const;
export const defaultWaves = { show: true, motion: 'auto' as 'auto' | 'still' | 'animated', speed: 100,
  reach: BEACH_WASH_REACH, foam: 100, wet: 100, guides: false, spacing: BEACH_WAVE_OFFSHORE };
export type WaveSettings = typeof defaultWaves;
export type WaveFrame = Readonly<WaveSettings> & { seconds: number };
export const wavesAnimating = (settings: Readonly<WaveSettings>, reduce: boolean) =>
  settings.motion === 'auto' ? !reduce : settings.motion === 'animated';

export function readWaves(params: URLSearchParams): WaveSettings {
  const settings = { ...defaultWaves };
  function read(key: string) {
    const [value, ...rest] = params.getAll(key);
    if (rest.length) throw new Error(`Duplicate ${key}.`);
    return value;
  }
  const show = read('waves'), motion = read('waveMotion'), guides = read('waveArcs');
  if (show !== undefined && show !== '0' && show !== '1') throw new Error('Invalid waves.');
  if (motion !== undefined && motion !== 'still' && motion !== 'animated') throw new Error('Invalid waveMotion.');
  if (guides !== undefined && guides !== '0' && guides !== '1') throw new Error('Invalid waveArcs.');
  settings.show = show !== '0';
  settings.motion = motion ?? 'auto';
  settings.guides = guides === '1';
  for (const [field, , key, min, max, step] of waveFields) {
    const value = read(key);
    if (value === undefined) continue;
    const n = Number(value);
    if (!/^\d+(?:\.\d+)?$/.test(value) || n < min || n > max || !Number.isInteger((n - min) / step)) {
      throw new Error(`Invalid ${key}.`);
    }
    settings[field] = n;
  }
  return settings;
}

export function persistWaves(params: URLSearchParams, settings: Readonly<WaveSettings>): void {
  if (settings.show) params.delete('waves'); else params.set('waves', '0');
  if (settings.motion === 'auto') params.delete('waveMotion'); else params.set('waveMotion', settings.motion);
  if (settings.guides) params.set('waveArcs', '1'); else params.delete('waveArcs');
  for (const [field, , key] of waveFields) {
    if (settings[field] === defaultWaves[field]) params.delete(key);
    else params.set(key, String(settings[field]));
  }
}
