import { createDefaultLayersInspection, layersFromParameters, serializeLayersParameter } from '../world-family/render/landform-diagnostics';
import { waterParameters, waterSettingsFromParameters } from '../world-family/render/island-water-settings';
import { waterTransitionParameters, waterTransitionSettingsFromParameters } from '../world-family/render/island-water-transition-settings';

export const WATER_STUDY_SEED = 902486;
export const WATER_STUDY_SEEDS = [WATER_STUDY_SEED, 902479, 902484, 902487] as const;

export function waterStudySeeds(parameters: URLSearchParams): number[] {
  const value = parameters.get('waterSeeds');
  if (parameters.getAll('waterSeeds').length > 1 || (value !== null && !/^\d{1,6}(,\d{1,6}){3}$/.test(value))) {
    throw new Error('Water seeds must contain four whole numbers from 0 to 999999.');
  }
  return value === null ? [...WATER_STUDY_SEEDS] : value.split(',').map(Number);
}

export function randomWaterStudySeeds(previous: readonly number[], count: number): number[] {
  const seeds = [...previous];
  const used = new Set(previous);
  for (let index = 0; index < count; index++) {
    let seed: number;
    do { seed = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000; } while (used.has(seed));
    seeds[index] = seed;
    used.add(seed);
  }
  return seeds;
}

export function waterStudyParameters(parameters: URLSearchParams): URLSearchParams {
  const next = waterParameters(waterSettingsFromParameters(parameters));
  const seeds = waterStudySeeds(parameters);
  if (parameters.has('waterSeeds')) next.set('waterSeeds', seeds.join(','));
  const tab = parameters.get('waterTab');
  if (parameters.getAll('waterTab').length > 1 || (tab !== null && !['shelf', 'colors', 'deep', 'waves', 'surface'].includes(tab))) {
    throw new Error('Unknown water controls tab.');
  }
  if (tab !== null) next.set('waterTab', tab);
  const view = parameters.get('waterView');
  if (parameters.getAll('waterView').length > 1 || (view !== null && view !== 'single' && view !== 'grid')) {
    throw new Error('Water view must be single or grid.');
  }
  if (view === 'grid') next.set('waterView', view);
  waterTransitionParameters(waterTransitionSettingsFromParameters(parameters)).forEach((value, key) => next.set(key, value));
  next.set('seed', String(seeds[0]));
  next.set('clouds', '1');
  next.set('cloudReflections', parameters.get('cloudReflections') ?? '1');
  for (const key of ['view', 'water', 'cloudMotion']) {
    const value = parameters.get(key);
    if (parameters.getAll(key).length > 1) throw new Error(`Duplicate ${key}.`);
    if (value !== null) next.set(key, value);
  }
  if (parameters.getAll('cloudReflections').length > 1) throw new Error('Duplicate cloudReflections.');
  const layers = createDefaultLayersInspection();
  layers.water = layersFromParameters(parameters).water;
  const serialized = serializeLayersParameter(layers);
  if (serialized) next.set('layers', serialized);
  return next;
}
