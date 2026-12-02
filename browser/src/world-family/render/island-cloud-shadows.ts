type Point3 = { x: number; y: number; z: number };

// One unioned silhouette per cloud, drifting at (3, 1.5) world units/second.
// The 4096-second loop closes both winds over the 6144-world-unit spatial tile.
const CLOUD_HEIGHT = 120;
const FIELD_SCALE = 2;
const PERIOD = 4096;
const wrap = (value: number, period: number): number => ((value % period) + period) % period;

function hash(x: number, y: number, seed: number): number {
  const h = wrap(wrap(x, 16) * 37 + seed * 17, 251);
  const n = wrap(h * h * 13 + h * 19 + wrap(y, 16) * 61, 251);
  return wrap(n * n * 13 + n * 19, 251) / 250;
}

function ellipse(x: number, y: number, rx: number, ry: number): number {
  return (x / rx) ** 2 + (y / ry) ** 2;
}

function transmission(x: number, y: number, cellX: number, cellY: number, seed: number): number {
  const a = hash(cellX, cellY, seed), b = hash(cellX, cellY, wrap(seed + 71, 251));
  const size = 0.75 + hash(cellX, cellY, wrap(seed + 113, 251)) * 0.55;
  const aspect = 0.85 + hash(cellX, cellY, wrap(seed + 151, 251)) * 0.3;
  const fullness = 0.85 + hash(cellX, cellY, wrap(seed + 193, 251)) * 0.25;
  let px = x - cellX * 192 - (a - 0.5) * 88;
  let py = y - cellY * 192 - (b - 0.5) * 88;
  if (b < 0.5) [px, py] = [py, px];
  px /= size * aspect;
  py /= size / aspect;
  // Overlapping lobes form one flat mask, never stacked translucent circles.
  const distance = Math.min(
    ellipse(px, py, 40, 29),
    ellipse(px + 40 * fullness, py, 26, 25),
    ellipse(px - 40 * fullness, py, 26, 25),
    ellipse(px + 22 * fullness, py + 28 * fullness, 25, 26),
    ellipse(px - 15 * fullness, py + 33 * fullness, 30, 28),
    ellipse(px + 23 * fullness, py - 26 * fullness, 26, 26),
    ellipse(px - 20 * fullness, py - 29 * fullness, 28, 27),
  );
  return distance <= 1 ? 0.55 + hash(cellX, cellY, wrap(seed + 227, 251)) * 0.2 : 1;
}

/**
 * Sun direction points toward the sun and must have positive z; normalization
 * is unnecessary. Snap the cloud-plane intersection, not the moving field.
 * Finite seeds are floored modulo 251. Returns 1 or a stable per-cloud .55 to .75.
 * No geometry, textures, lighting colours, or mutable clock state are involved.
 */
export function cloudTransmission(point: Point3, sunDirection: Point3, seconds: number, seed: number): number {
  if (!point || !sunDirection
    || ![point.x, point.y, point.z, sunDirection.x, sunDirection.y, sunDirection.z, seconds, seed].every(Number.isFinite)) {
    throw new RangeError('Cloud shadows require finite point, sun direction, seconds, and seed.');
  }
  if (sunDirection.z <= 0) throw new RangeError('Cloud shadows require a sun direction with positive z.');
  const height = CLOUD_HEIGHT - point.z;
  const x = Math.floor(point.x + height * (sunDirection.x / sunDirection.z));
  const y = Math.floor(point.y + height * (sunDirection.y / sunDirection.z));
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new RangeError('Cloud shadow sun projection must remain finite.');
  }
  const t = wrap(seconds, PERIOD), s = Math.floor(wrap(seed, 251));
  const px = wrap((x - t * 3) / FIELD_SCALE, 3072), py = wrap((y - t * 1.5) / FIELD_SCALE, 3072);
  const cellX = Math.floor(px / 192), cellY = Math.floor(py / 192);
  let light = 1;
  // Cloud extents plus jitter are smaller than a cell; four centres suffice.
  for (let dy = 0; dy <= 1; dy++) for (let dx = 0; dx <= 1; dx++) {
    light = Math.min(light, transmission(px, py, cellX + dx, cellY + dy, s));
  }
  return light;
}

/** GLSL ES 1.00-compatible; use highp floats and supply the CPU contract above. */
export const CLOUD_SHADOW_GLSL = /* glsl */ `
float cloudShadowHash(vec2 cell, float seed) {
  vec2 p = mod(cell, 16.0);
  float h = mod(p.x * 37.0 + seed * 17.0, 251.0);
  float n = mod(h * h * 13.0 + h * 19.0 + p.y * 61.0, 251.0);
  return mod(n * n * 13.0 + n * 19.0, 251.0) / 250.0;
}

float cloudShadowEllipse(vec2 p, vec2 radius) {
  vec2 q = p / radius;
  return dot(q, q);
}

float cloudShadowTransmission(vec2 point, vec2 cell, float seed, float penumbra) {
  float a = cloudShadowHash(cell, seed);
  float b = cloudShadowHash(cell, mod(seed + 71.0, 251.0));
  float size = 0.75 + cloudShadowHash(cell, mod(seed + 113.0, 251.0)) * 0.55;
  float aspect = 0.85 + cloudShadowHash(cell, mod(seed + 151.0, 251.0)) * 0.3;
  float fullness = 0.85 + cloudShadowHash(cell, mod(seed + 193.0, 251.0)) * 0.25;
  vec2 p = point - cell * 192.0 - (vec2(a, b) - 0.5) * 88.0;
  if (b < 0.5) p = p.yx;
  p /= vec2(size * aspect, size / aspect);
  float d = cloudShadowEllipse(p, vec2(40.0, 29.0));
  d = min(d, cloudShadowEllipse(p + vec2(40.0, 0.0) * fullness, vec2(26.0, 25.0)));
  d = min(d, cloudShadowEllipse(p - vec2(40.0, 0.0) * fullness, vec2(26.0, 25.0)));
  d = min(d, cloudShadowEllipse(p + vec2(22.0, 28.0) * fullness, vec2(25.0, 26.0)));
  d = min(d, cloudShadowEllipse(p + vec2(-15.0, 33.0) * fullness, vec2(30.0, 28.0)));
  d = min(d, cloudShadowEllipse(p + vec2(23.0, -26.0) * fullness, vec2(26.0, 26.0)));
  d = min(d, cloudShadowEllipse(p - vec2(20.0, 29.0) * fullness, vec2(28.0, 27.0)));
  float radius = 1.0 + penumbra;
  if (d > radius * radius) return 1.0;
  float shadow = 0.55 + cloudShadowHash(cell, mod(seed + 227.0, 251.0)) * 0.2;
  return penumbra == 0.0 ? shadow : mix(shadow, 1.0, smoothstep(1.0 - penumbra, radius, sqrt(d)));
}

float cloudTransmission(vec3 point, vec3 sunDirection, float seconds, float seed, float penumbra) {
  vec2 projected = floor(point.xy + (120.0 - point.z) * (sunDirection.xy / sunDirection.z));
  float s = floor(mod(seed, 251.0));
  vec2 p = mod((projected - mod(seconds, 4096.0) * vec2(3.0, 1.5)) / 2.0, 3072.0);
  vec2 cell = floor(p / 192.0);
  float light = 1.0;
  for (int y=0;y<2;y++) for (int x=0;x<2;x++) {
    light = min(light,cloudShadowTransmission(p,cell+vec2(x,y),s,penumbra));
  }
  return light;
}

float cloudTransmission(vec3 point, vec3 sunDirection, float seconds, float seed) {
  return cloudTransmission(point, sunDirection, seconds, seed, 0.0);
}
`;
