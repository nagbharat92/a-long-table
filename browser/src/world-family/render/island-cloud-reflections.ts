import { cloudTransmission } from './island-cloud-shadows';
import type { SurfaceColor } from './island-surface';

type Direction = { x: number; y: number; z: number };
export interface CloudReflectionField {
  seed: number;
  seconds(): number;
  enabled(): boolean;
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const linear = (value: number) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const encode = (value: number) => Math.round(255 * (value <= 0.0031308
  ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055));

export function cloudReflectionRay(normal: Direction, view: Direction): Direction {
  if (![normal.x, normal.y, normal.z, view.x, view.y, view.z].every(Number.isFinite)
    || normal.z <= 0 || view.z <= 0) throw new RangeError('Cloud reflections require finite upward normal and view directions.');
  // Filter short-wave slopes so a high cloud does not break into tiny mirror shards.
  const x = normal.x / normal.z * 0.04, y = normal.y / normal.z * 0.04;
  const length = Math.hypot(x, y, 1);
  const nx = x / length, ny = y / length, nz = 1 / length;
  const dot = nx * view.x + ny * view.y + nz * view.z;
  return { x: 2 * dot * nx - view.x, y: 2 * dot * ny - view.y, z: 2 * dot * nz - view.z };
}

export function cloudReflectionCoverage(point: Direction, normal: Direction, view: Direction, seconds: number, seed: number): number {
  const ray = cloudReflectionRay(normal, view);
  if (ray.z <= 0) return 0;
  const sample = (offset: number) => (1 - cloudTransmission(
    { x: point.x + offset, y: point.y, z: point.z }, ray, seconds, seed)) / 0.45;
  return clamp(sample(0) * 0.5 + sample(-2) * 0.25 + sample(2) * 0.25);
}

export function reflectClouds(
  color: SurfaceColor, point: Direction, normal: Direction, view: Direction,
  seconds: number, seed: number, skyFill: number,
  strength = 1,
): SurfaceColor {
  if (!Number.isFinite(skyFill) || skyFill < 0) throw new RangeError('Cloud reflection sky fill must be finite and nonnegative.');
  if (skyFill === 0) return color;
  const coverage = cloudReflectionCoverage(point, normal, view, seconds, seed);
  if (coverage === 0) return color;
  const nv = clamp(normal.x * view.x + normal.y * view.y + normal.z * view.z);
  const skyT = clamp((2 * nv * normal.z - view.z + 0.2) / 1.1);
  const sky = skyT * skyT * (3 - 2 * skyT);
  const weight = coverage * (0.035 + 0.16 * (1 - nv) ** 4) * Math.min(1, skyFill / 0.3) * strength;
  const skyColor = [97 + sky * 61, 139 + sky * 45, 145 + sky * 34];
  const cloudColor = [222, 231, 220];
  // Replace the clear-sky radiance, not the water body or the sun shadow.
  const component = (channel: number) => encode(clamp(linear(color[channel])
    + weight * (linear(cloudColor[channel]) - linear(skyColor[channel]))));
  return [component(0), component(1), component(2)];
}

export const CLOUD_REFLECTION_GLSL = /* glsl */ `
vec3 cloudReflectionRay(vec3 normal, vec3 view) {
  vec3 filtered=normalize(vec3(normal.xy/normal.z*0.04,1.0));
  return reflect(-view,filtered);
}
float cloudReflectionCoverage(vec3 point, vec3 normal, vec3 view, float seconds, float seed) {
  vec3 ray=cloudReflectionRay(normal,view);
  if (ray.z <= 0.0) return 0.0;
  float center=1.0-cloudTransmission(point,ray,seconds,seed);
  float left=1.0-cloudTransmission(point-vec3(2.0,0.0,0.0),ray,seconds,seed);
  float right=1.0-cloudTransmission(point+vec3(2.0,0.0,0.0),ray,seconds,seed);
  return clamp((center*0.5+left*0.25+right*0.25)/0.45,0.0,1.0);
}
vec3 reflectCloudsStrength(vec3 color, vec3 point, vec3 normal, vec3 view, float seconds, float seed, float skyFill, float strength) {
  if (skyFill <= 0.0) return color;
  float coverage=cloudReflectionCoverage(point,normal,view,seconds,seed);
  float nv=clamp(dot(normal,view),0.0,1.0);
  float sky=smoothstep(-0.2,0.9,2.0*nv*normal.z-view.z);
  float weight=coverage*(0.035+0.16*pow(1.0-nv,4.0))*min(1.0,skyFill/0.3)*strength;
  vec3 skyColor=mix(vec3(97.0,139.0,145.0),vec3(158.0,184.0,179.0),sky)/255.0;
  vec3 cloudColor=vec3(222.0,231.0,220.0)/255.0;
  vec3 radiance=cloudDecode(color)+weight*(cloudDecode(cloudColor)-cloudDecode(skyColor));
  return floor(cloudEncode(clamp(radiance,0.0,1.0))*255.0+0.5)/255.0;
}
vec3 reflectClouds(vec3 color, vec3 point, vec3 normal, vec3 view, float seconds, float seed, float skyFill) {
  return reflectCloudsStrength(color,point,normal,view,seconds,seed,skyFill,1.0);
}
`;
