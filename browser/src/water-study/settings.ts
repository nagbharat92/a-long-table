import { createDefaultLayersInspection, layersFromParameters, serializeLayersParameter } from '../world-family/render/landform-diagnostics';
import { waterParameters, waterSettingsFromParameters } from '../world-family/render/island-water-settings';
import { waterTransitionParameters, waterTransitionSettingsFromParameters } from '../world-family/render/island-water-transition-settings';

export const WATER_STUDY_SEED = 902486;

export function waterStudyParameters(parameters: URLSearchParams): URLSearchParams {
  const next = waterParameters(waterSettingsFromParameters(parameters));
  waterTransitionParameters(waterTransitionSettingsFromParameters(parameters)).forEach((value, key) => next.set(key, value));
  next.set('seed', String(WATER_STUDY_SEED));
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
