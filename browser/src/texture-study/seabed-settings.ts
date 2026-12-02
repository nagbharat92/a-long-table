import { SEABED_PALETTE } from './palettes';

export const SEABED_COLORS = [
  ['seaDeep', 'Deep floor'],
  ['seaReef', 'Offshore reefs'],
  ['seaOuter', 'Outer shelf'],
  ['seaMiddle', 'Middle shelf'],
  ['seaShallow', 'Shallowest shelf'],
] as const;

export const SEABED_FIELDS = [
  ['riserShade', 'Step shading', 'seaStepShade', 200],
  ['dither', 'Seabed dither', 'seaDither', 100],
] as const;

export type SeabedSettings = {
  colors: readonly string[];
  riserShade: number;
  dither: number;
};

export const DEFAULT_SEABED_SETTINGS: Readonly<SeabedSettings> = Object.freeze({
  colors: SEABED_PALETTE, riserShade: 100, dither: 100,
});

function readParameter(params: URLSearchParams, key: string): string | undefined {
  const [value, ...duplicates] = params.getAll(key);
  if (duplicates.length) throw new Error(`Duplicate ${key}.`);
  return value;
}

export function seabedSettingsFromParameters(params: URLSearchParams): SeabedSettings {
  const settings: SeabedSettings = {
    ...DEFAULT_SEABED_SETTINGS,
    colors: SEABED_COLORS.map(([key], index) => {
      const value = readParameter(params, key) ?? SEABED_PALETTE[index];
      if (!/^#[a-f\d]{6}$/i.test(value)) throw new Error(`Invalid ${key}.`);
      return value.toUpperCase();
    }),
  };
  for (const [field, , key, max] of SEABED_FIELDS) {
    const value = readParameter(params, key);
    if (value === undefined) continue;
    if (!/^\d+$/.test(value) || Number(value) > max) throw new Error(`Invalid ${key}.`);
    settings[field] = Number(value);
  }
  return settings;
}

export function persistSeabedSettings(params: URLSearchParams, settings: Readonly<SeabedSettings>): void {
  SEABED_COLORS.forEach(([key], index) => {
    const color = settings.colors[index];
    if (color !== SEABED_PALETTE[index]) params.set(key, color);
    else params.delete(key);
  });
  for (const [field, , key] of SEABED_FIELDS) {
    if (settings[field] !== DEFAULT_SEABED_SETTINGS[field]) params.set(key, String(settings[field]));
    else params.delete(key);
  }
}
