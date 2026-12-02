import { CLOUD_LIGHTING_GLSL } from '../world-family/render/island-cloud-lighting';
import { CLOUD_REFLECTION_GLSL } from '../world-family/render/island-cloud-reflections';
import { CLOUD_SHADOW_GLSL } from '../world-family/render/island-cloud-shadows';

export const WATER_HEIGHT_RANGE = { min: -3, max: 6, step: 0.25 } as const;
const defaults = {
  plane: true, height: 2.5, color: '#478DA4', opacity: 36, islandReflection: 85, refraction: 70,
  shadows: true, reflections: true, animate: true,
};
export type WaterPlaneSettings = typeof defaults;
export type WaterPlaneFrame = Readonly<WaterPlaneSettings> & { seconds: number };
type RGB = readonly [number, number, number];
const parameters = [
  ['plane', 'waterPlane'], ['height', 'waterPlaneHeight'], ['color', 'waterPlaneColor'], ['opacity', 'waterPlaneOpacity'],
  ['islandReflection', 'islandReflection'], ['refraction', 'waterRefraction'],
  ['shadows', 'clouds'], ['reflections', 'cloudReflections'], ['animate', 'cloudMotion'],
] as const;

export function waterPlaneFromParameters(params: URLSearchParams): WaterPlaneSettings {
  const settings = { ...defaults };
  for (const [field, key] of parameters) {
    const [value, ...rest] = params.getAll(key);
    if (rest.length) throw new Error(`Duplicate ${key}.`);
    if (value === undefined) continue;
    if (field === 'color' && /^#[\da-f]{6}$/i.test(value)) settings.color = value.toUpperCase();
    else if ((field === 'opacity' || field === 'islandReflection' || field === 'refraction')
      && /^\d+$/.test(value) && Number(value) <= 100) settings[field] = Number(value);
    else if (field === 'height' && /^-?\d+(?:\.\d+)?$/.test(value)
      && Number(value) >= WATER_HEIGHT_RANGE.min && Number(value) <= WATER_HEIGHT_RANGE.max
      && Number.isInteger(Number(value) / WATER_HEIGHT_RANGE.step)) settings.height = Number(value);
    else if (field === 'animate' && (value === 'animated' || value === 'still')) settings.animate = value === 'animated';
    else if ((field === 'plane' || field === 'shadows' || field === 'reflections') && (value === '0' || value === '1')) settings[field] = value === '1';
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

function rgb(hex: string): RGB {
  const value = Number.parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

export function waterBackdrop(water: Readonly<WaterPlaneSettings>, floor: RGB): string {
  if (!water.plane || !water.opacity) return '';
  const tint = rgb(water.color);
  return `rgb(${floor.map((value, i) => Math.round(value + (tint[i] - value) * water.opacity / 100)).join(' ')})`;
}

export function bindWaterPlane(gl: WebGL2RenderingContext, program: WebGLProgram | null,
  water: WaterPlaneFrame, floor: RGB, seed: number, skyFill: number): void {
  function uniform(name: string) { return gl.getUniformLocation(program!, name); }
  gl.uniform1i(uniform('waterPlane'), Number(water.plane));
  gl.uniform1f(uniform('waterHeightOffset'), water.height);
  gl.uniform1i(uniform('cloudShadows'), Number(water.shadows));
  gl.uniform1i(uniform('cloudReflections'), Number(water.reflections));
  gl.uniform3f(uniform('waterTint'), ...rgb(water.color));
  gl.uniform3f(uniform('waterFloor'), ...floor);
  gl.uniform1f(uniform('waterOpacity'), water.opacity / 100);
  gl.uniform1f(uniform('cloudSeconds'), water.seconds);
  gl.uniform1f(uniform('cloudSeed'), seed % 251);
  gl.uniform1f(uniform('cloudSkyFill'), skyFill);
}

export const WATER_PLANE_GLSL = `
uniform bool waterPlane, cloudShadows, cloudReflections;
uniform vec3 waterTint, waterFloor;
uniform float waterOpacity, waterHeightOffset, cloudSeconds, cloudSeed, cloudSkyFill;

${CLOUD_SHADOW_GLSL}
${CLOUD_LIGHTING_GLSL}
${CLOUD_REFLECTION_GLSL}

vec3 waterCloudShade(vec3 tone, vec3 point, vec3 sun, float weight) {
  float light = cloudTransmission(point,sun,cloudSeconds,cloudSeed);
  if (light >= 1.0) return tone;
  vec3 srgb = clamp(tone/255.0,0.0,1.0);
  return 255.0*cloudLighting(srgb,srgb*0.60,mix(1.0,light,weight));
}

vec3 waterSurfaceTone(vec3 bottom, vec3 softBottom, vec3 point, vec3 normal, vec3 sun, vec3 view,
    float edge, float lift, float direct) {
  float softened = 1.0-exp(-1.45*waterOpacity*lift/view.z);
  vec3 tone = mix(mix(bottom,softBottom,softened),waterTint,waterOpacity);
  tone += 26.0*dot(normal-vec3(0.0,0.0,1.0),sun)*direct*waterOpacity;
  if (cloudShadows) tone = waterCloudShade(tone,point,sun,edge*waterOpacity);
  if (cloudReflections) {
    tone = mix(tone,255.0*reflectClouds(tone/255.0,point,normal,view,cloudSeconds,cloudSeed,cloudSkyFill),
      edge*waterOpacity);
  }
  return tone;
}
`;
