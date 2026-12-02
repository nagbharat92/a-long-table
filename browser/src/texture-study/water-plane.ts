import { CLOUD_LIGHTING_GLSL } from '../world-family/render/island-cloud-lighting';
import { CLOUD_REFLECTION_GLSL } from '../world-family/render/island-cloud-reflections';
import { CLOUD_SHADOW_GLSL } from '../world-family/render/island-cloud-shadows';

export const TEXTURE_WATER_HEIGHT = 0;

const defaults = { plane: true, color: '#478DA4', opacity: 36, shadows: true, reflections: true, animate: true };
export type WaterPlaneSettings = typeof defaults;
export type WaterPlaneFrame = Readonly<WaterPlaneSettings> & { seconds: number };
const parameters = [
  ['plane', 'waterPlane'], ['color', 'waterPlaneColor'], ['opacity', 'waterPlaneOpacity'],
  ['shadows', 'clouds'], ['reflections', 'cloudReflections'], ['animate', 'cloudMotion'],
] as const;

export function waterPlaneFromParameters(params: URLSearchParams): WaterPlaneSettings {
  const settings = { ...defaults };
  for (const [field, key] of parameters) {
    const [value, ...rest] = params.getAll(key);
    if (rest.length) throw new Error(`Duplicate ${key}.`);
    if (value === undefined) continue;
    if (field === 'color' && /^#[\da-f]{6}$/i.test(value)) settings.color = value.toUpperCase();
    else if (field === 'opacity' && /^\d+$/.test(value) && Number(value) <= 100) settings.opacity = Number(value);
    else if (field === 'animate' && (value === 'animated' || value === 'still')) settings.animate = value === 'animated';
    else if (field !== 'color' && field !== 'opacity' && field !== 'animate' && (value === '0' || value === '1')) settings[field] = value === '1';
    else throw new Error(`Invalid ${key}.`);
  }
  return settings;
}

export function persistWaterPlane(params: URLSearchParams, settings: Readonly<WaterPlaneSettings>): void {
  for (const [field, key] of parameters) {
    if (settings[field] === defaults[field]) params.delete(key);
    else if (field === 'animate') params.set(key, settings.animate ? 'animated' : 'still');
    else params.set(key, String(typeof settings[field] === 'boolean' ? Number(settings[field]) : settings[field]));
  }
}

export const WATER_PLANE_GLSL = `
uniform bool waterPlane, cloudShadows, cloudReflections;
uniform vec3 waterTint;
uniform float waterOpacity, cloudSeconds, cloudSeed, cloudSkyFill;

${CLOUD_SHADOW_GLSL}
${CLOUD_LIGHTING_GLSL}
${CLOUD_REFLECTION_GLSL}

vec3 cloudShade(vec3 tone, vec3 point, float weight) {
  float light = cloudTransmission(point,sunDirection,cloudSeconds,cloudSeed);
  if (light >= 1.0) return tone;
  vec3 srgb = clamp(tone/255.0,0.0,1.0);
  return 255.0*cloudLighting(srgb,srgb*0.60,mix(1.0,light,weight));
}
`;
