import type { LandCamera, LandProjection } from '../core/landform-study';
import type { IslandSun } from './island-sun';
import type { SurfaceColor } from './island-surface';
import { BEACH_WAVE_OFFSHORE, DEFAULT_BEACH_WAVE_END_SOFTNESS, shoreWaveWeight } from './island-beach-wash';
import { ISLAND_WATER_HEIGHT } from '../core/island-water-level';
import { reflectClouds, type CloudReflectionField } from './island-cloud-reflections';
import { DEFAULT_WATER_SETTINGS, type WaterSettings } from './island-water-settings';

const TAU = Math.PI * 2;
const WAVES = [
  { x: 0.92, y: 0.38, length: 32, slope: 0.16, period: 16, phase: 0.4 },
  { x: 0.78, y: 0.63, length: 21, slope: 0.075, period: 10, phase: 1.7 },
  { x: 0.98, y: -0.2, length: 49, slope: 0.055, period: 32, phase: 3.1 },
] as const;
const OPTICAL_WAVES = [
  { x: 0.86, y: -0.51, length: 15, slope: 0.045, period: 8, phase: 0.8 },
  { x: 0.34, y: 0.94, length: 22, slope: 0.035, period: 10, phase: 2.1 },
] as const;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (a: number, b: number, value: number) => {
  const t = clamp((value - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const normalize = (x: number, y: number, z: number) => {
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
};

/** Analytic slopes only: neither the waterline nor the submerged geometry moves. */
export function waterSurfaceNormal(x: number, y: number, seconds: number, settings: Readonly<WaterSettings> = DEFAULT_WATER_SETTINGS) {
  if (![x, y, seconds].every(Number.isFinite)) throw new RangeError('Water surface coordinates and time must be finite.');
  const time = (((seconds * settings.waveSpeed) % 2560) + 2560) % 2560;
  let dx = 0, dy = 0;
  for (const wave of WAVES) {
    const slope = wave.slope * settings.waveStrength * Math.cos((x * wave.x + y * wave.y) * TAU / (wave.length * settings.waveScale)
      - time * TAU / wave.period + wave.phase);
    dx += wave.x * slope;
    dy += wave.y * slope;
  }
  return normalize(-dx, -dy, 1);
}

export function coastalWaterNormal(
  x: number, y: number, seconds: number, distance: number, beach: number, wash: boolean,
  slope = 0, gradient: { x: number; y: number } = { x: 0, y: 0 },
  endSoftness = DEFAULT_BEACH_WAVE_END_SOFTNESS,
) {
  if (Number.isNaN(distance) || ![beach, slope, gradient.x, gradient.y].every(Number.isFinite))
    throw new RangeError('Coastal normals need a valid distance and finite beach weight, slope and gradient.');
  return coastalWaterNormalFromGradient(x, y, seconds, distance, beach, wash,
    { x: gradient.x * slope, y: gradient.y * slope }, endSoftness);
}

export function coastalWaterNormalFromGradient(
  x: number, y: number, seconds: number, distance: number, beach: number, wash: boolean,
  heightGradient: { x: number; y: number } = { x: 0, y: 0 }, endSoftness = DEFAULT_BEACH_WAVE_END_SOFTNESS,
  settings: Readonly<WaterSettings> = DEFAULT_WATER_SETTINGS,
) {
  if (Number.isNaN(distance) || ![beach, heightGradient.x, heightGradient.y].every(Number.isFinite)) {
    throw new RangeError('Coastal normals need a valid distance and finite beach weight and height gradient.');
  }
  const support = shoreWaveWeight(distance, beach, endSoftness);
  const strength = wash ? 1 - support : 1;
  const wave = waterSurfaceNormal(x, y, seconds, settings);
  const z = 1 + (wave.z - 1) * strength;
  return normalize(wave.x * strength / z - heightGradient.x, wave.y * strength / z - heightGradient.y, 1);
}

export function waterRefractionNormal(
  normal: { x: number; y: number; z: number }, x: number, y: number, seconds: number,
  distance: number, beach: number, wash: boolean, endSoftness = DEFAULT_BEACH_WAVE_END_SOFTNESS,
  settings: Readonly<WaterSettings> = DEFAULT_WATER_SETTINGS,
) {
  if (![normal.x, normal.y, normal.z].every(Number.isFinite) || normal.z <= 0)
    throw new RangeError('Refraction normals must be finite and upward.');
  const support = shoreWaveWeight(distance, beach, endSoftness);
  const retained = wash ? support * 0.75 : 0;
  const wave = waterSurfaceNormal(x, y, seconds, settings);
  const time = (((seconds * settings.waveSpeed) % 2560) + 2560) % 2560;
  let opticalX = 0, opticalY = 0;
  for (const ripple of OPTICAL_WAVES) {
    const slope = ripple.slope * settings.rippleStrength * Math.cos((x * ripple.x + y * ripple.y) * TAU / (ripple.length * settings.waveScale)
      - time * TAU / ripple.period + ripple.phase);
    opticalX -= ripple.x * slope;
    opticalY -= ripple.y * slope;
  }
  return normalize(normal.x / normal.z + wave.x / wave.z * retained + opticalX,
    normal.y / normal.z + wave.y / wave.z * retained + opticalY, 1);
}

export function waterCausticLight(x: number, y: number, seconds: number, depth: number, sunVisibility = 1): number {
  if (![x, y, seconds, depth, sunVisibility].every(Number.isFinite) || depth < 0) {
    throw new RangeError('Water caustics require finite coordinates, time, visibility and nonnegative depth.');
  }
  const time = ((seconds % 2560) + 2560) % 2560;
  const warp = 0.65 * Math.sin(x * 0.19 - y * 0.23 + time * TAU / 16);
  const a = 1 - Math.abs(Math.sin(x * 0.42 + y * 0.21 + warp - time * TAU / 10));
  const b = 1 - Math.abs(Math.sin(x * -0.24 + y * 0.45 - warp * 0.8 - time * TAU / 16 + 1.1));
  const web = Math.max(a * 0.82, (a + b) * 0.56);
  const band = smooth(0.54, 0.7, web) * 0.55 + smooth(0.8, 0.92, web) * 0.45;
  const fade = (1 - smooth(1.4, 4.8, depth)) * clamp(sunVisibility);
  return 1 + (band * 0.16 - 0.03) * fade;
}

export function waterViewDirection(projection: LandProjection, yaw = 0) {
  if (!Number.isFinite(yaw)) throw new RangeError('Water view yaw must be finite.');
  const view = projection === 'current' ? normalize(0, 1, 1)
    : projection === 'oblique' ? normalize(1, 1, 0.85) : { x: 0, y: 0, z: 1 };
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: view.x * c + view.y * s, y: -view.x * s + view.y * c, z: view.z };
}

export function createWaterSurfaceResponse(sun: IslandSun, projection: LandProjection, camera?: LandCamera, clouds?: CloudReflectionField,
  waterSettings: () => Readonly<WaterSettings> = () => DEFAULT_WATER_SETTINGS) {
  const view = waterViewDirection(projection, camera?.yaw);
  const light = sun.direction, settings = sun.settings;
  const half = normalize(light.x + view.x, light.y + view.y, light.z + view.z);
  return (color: SurfaceColor, x: number, y: number, seconds: number, transmission: number, visibility: number,
    strength = 1, localNormal?: { x: number; y: number; z: number }, cloudTransmission = 1,
    surfaceHeight = ISLAND_WATER_HEIGHT): SurfaceColor => {
    const water = waterSettings();
    const wave = localNormal ?? waterSurfaceNormal(x, y, seconds, water);
    const normal = normalize(wave.x * strength, wave.y * strength, 1 + (wave.z - 1) * strength);
    const nv = clamp(normal.x * view.x + normal.y * view.y + normal.z * view.z);
    const nl = Math.max(0, normal.x * light.x + normal.y * light.y + normal.z * light.z);
    const nh = Math.max(0, normal.x * half.x + normal.y * half.y + normal.z * half.z);
    const direct = settings.intensity * (1 - settings.shadowStrength * (1 - clamp(visibility))) * cloudTransmission;
    const time = (((seconds * water.waveSpeed) % 2560) + 2560) % 2560;
    const group = smooth(0.1, 0.8, Math.sin(x * 0.023 + y * 0.031 - time * TAU / 160)
      * Math.sin(x * 0.037 - y * 0.019 - time * TAU / 256));
    const diffuse = (nl - light.z) * direct * 12 * (1 - transmission);
    const specular = smooth(0.38, 0.92, nh ** 24) * direct * 11 * group * water.reflectionStrength;
    const reflection = (0.035 + 0.16 * (1 - nv) ** 4) * Math.min(1, settings.skyFill / 0.3)
      * (1 - clamp(transmission) * 0.75) * water.reflectionStrength;
    const sky = smooth(-0.2, 0.9, 2 * nv * normal.z - view.z);
    const skyColor = [97 + sky * 61, 139 + sky * 45, 145 + sky * 34];
    const warmth = [1 + settings.warmth * 0.12, 1, 1 - settings.warmth * 0.22];
    const component = (channel: number) => Math.round(Math.max(0, Math.min(255,
      (color[channel] + diffuse) * (1 - reflection) + skyColor[channel] * reflection + specular * warmth[channel])));
    const result: SurfaceColor = [component(0), component(1), component(2)];
    return clouds?.enabled() ? reflectClouds(result, { x, y, z: surfaceHeight }, normal, view,
      clouds.seconds(), clouds.seed, settings.skyFill, water.reflectionStrength) : result;
  };
}

const glsl = (value: number) => value.toFixed(12);
export const WATER_SURFACE_GLSL = `
uniform vec4 u_waterEffects;
uniform vec4 u_waterOptics;
vec3 waterSurfaceNormal(vec2 p, float seconds) {
  p/=u_waveMotion.y;
  seconds*=u_waveMotion.x;
  vec2 slope=vec2(0.0);
  ${WAVES.map(wave => `slope+=vec2(${glsl(wave.x)},${glsl(wave.y)})*${glsl(wave.slope)}
    *cos(dot(p,vec2(${glsl(wave.x)},${glsl(wave.y)}))*${glsl(TAU / wave.length)}
      -seconds*${glsl(TAU / wave.period)}+${glsl(wave.phase)});`).join('\n  ')}
  return normalize(vec3(-slope*u_waveMotion.z,1.0));
}
vec3 coastalWaterNormalFromGradient(vec2 p, float seconds, float distance, float beach, float wash,
  vec2 heightGradient, float endSoftness) {
  float strength=1.0-wash*beach*smoothstep(0.6,0.6+endSoftness,beach)
    *(1.0-smoothstep(4.0,${BEACH_WAVE_OFFSHORE.toFixed(1)},distance));
  vec3 wave=waterSurfaceNormal(p,seconds);
  float z=1.0+(wave.z-1.0)*strength;
  return normalize(vec3(wave.xy*strength/z-heightGradient,1.0));
}
vec3 coastalWaterNormal(vec2 p, float seconds, float distance, float beach, float wash, float slope, vec2 gradient) {
  return coastalWaterNormalFromGradient(p,seconds,distance,beach,wash,gradient*slope,
    ${DEFAULT_BEACH_WAVE_END_SOFTNESS.toFixed(2)});
}
vec3 waterRefractionNormal(vec3 normal, vec2 p, float seconds, float distance, float beach, float wash,
  float endSoftness) {
  float retained=wash*0.75*beach*smoothstep(0.6,0.6+endSoftness,beach)
    *(1.0-smoothstep(4.0,${BEACH_WAVE_OFFSHORE.toFixed(1)},distance));
  vec3 wave=waterSurfaceNormal(p,seconds);
  p/=u_waveMotion.y;
  seconds*=u_waveMotion.x;
  vec2 optical=vec2(0.0);
  ${OPTICAL_WAVES.map(ripple => `optical-=vec2(${glsl(ripple.x)},${glsl(ripple.y)})*${glsl(ripple.slope)}
    *cos(dot(p,vec2(${glsl(ripple.x)},${glsl(ripple.y)}))*${glsl(TAU / ripple.length)}
      -seconds*${glsl(TAU / ripple.period)}+${glsl(ripple.phase)});`).join('\n  ')}
  return normalize(vec3(normal.xy/normal.z+wave.xy/wave.z*retained+optical*u_waterEffects.y,1.0));
}
float waterCausticLight(vec2 p, float seconds, float depth, float sunVisibility) {
  float warp=0.65*sin(dot(p,vec2(0.19,-0.23))+seconds*${glsl(TAU / 16)});
  float a=1.0-abs(sin(dot(p,vec2(0.42,0.21))+warp-seconds*${glsl(TAU / 10)}));
  float b=1.0-abs(sin(dot(p,vec2(-0.24,0.45))-warp*0.8-seconds*${glsl(TAU / 16)}+1.1));
  float web=max(a*0.82,(a+b)*0.56);
  float band=smoothstep(0.54,0.7,web)*0.55+smoothstep(0.8,0.92,web)*0.45;
  float fade=(1.0-smoothstep(1.4,4.8,depth))*clamp(sunVisibility,0.0,1.0);
  return 1.0+(band*0.16-0.03)*fade;
}
vec3 waterSurfaceResponseNormal(vec3 color, vec2 p, float seconds, vec3 view, vec3 light,
  vec4 settings, float transmission, float visibility, vec3 normal) {
  float nv=clamp(dot(normal,view),0.0,1.0);
  float nl=max(0.0,dot(normal,light));
  float nh=max(0.0,dot(normal,normalize(light+view)));
  float direct=settings.x*(1.0-settings.w*(1.0-clamp(visibility,0.0,1.0)));
  float group=smoothstep(0.1,0.8,sin(dot(p,vec2(0.023,0.031))-seconds*u_waveMotion.x*${glsl(TAU / 160)})
    *sin(dot(p,vec2(0.037,-0.019))-seconds*u_waveMotion.x*${glsl(TAU / 256)}));
  float diffuse=(nl-light.z)*direct*12.0*(1.0-transmission);
  float specular=smoothstep(0.38,0.92,pow(nh,24.0))*direct*11.0*group*u_waterEffects.z;
  float reflection=(0.035+0.16*pow(1.0-nv,4.0))*min(1.0,settings.y/0.3)
    *(1.0-clamp(transmission,0.0,1.0)*0.75)*u_waterEffects.z;
  float sky=smoothstep(-0.2,0.9,2.0*nv*normal.z-view.z);
  vec3 skyColor=mix(vec3(97.0,139.0,145.0),vec3(158.0,184.0,179.0),sky);
  vec3 warmth=vec3(1.0+settings.z*0.12,1.0,1.0-settings.z*0.22);
  return floor(clamp((color+diffuse)*(1.0-reflection)+skyColor*reflection+specular*warmth,0.0,255.0)+0.5);
}
`;
