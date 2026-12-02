type Size = { width: number; height: number };
type Point = { x: number; y: number };

/** A window on the original projected pixel grid, with an integer stride for very large viewports. */
export type SeaFogView = Size & { x: number; y: number; stride: number };
export type SeaFogPass = 1 | 2;
const fogDefaults = { haze: 40, reach: 88, mist: 22 };
export type SeaFogSettings = typeof fogDefaults & { mode: 'off' | 'reference' | 'custom' };
export type SeaFogFrame = { pass: SeaFogPass; view: SeaFogView; tuning: typeof fogDefaults };

export const seaFogFields = [
  ['haze', 'Haze strength', 'seaFogHaze'],
  ['reach', 'Clear-water reach', 'seaFogReach'],
  ['mist', 'Low mist strength', 'seaFogMist'],
] as const;

export function readSeaFog(params: URLSearchParams): SeaFogSettings {
  const flag = params.get('seaFog');
  if (flag !== null && !['0', '1', '2', 'off', 'reference', 'custom'].includes(flag)) {
    throw new Error('Invalid seaFog mode.');
  }
  const mode = flag === '1' || flag === 'reference' ? 'reference'
    : flag === '0' || flag === 'off' ? 'off' : 'custom';
  const settings: SeaFogSettings = { mode, ...fogDefaults };
  // Old Pass 2 links retain the stronger original preset.
  if (flag === '2') {
    settings.haze = settings.mist = 100;
    settings.reach = 50;
  }
  for (const [key, , name] of seaFogFields) {
    const raw = params.get(name);
    if (raw === null) continue;
    const value = Number(raw);
    if (!/^\d{1,3}$/.test(raw) || value > 100) throw new Error(`Invalid ${name}.`);
    settings[key] = value;
  }
  return settings;
}

export function persistSeaFog(params: URLSearchParams, settings: SeaFogSettings) {
  if (settings.mode === 'custom') params.delete('seaFog');
  else params.set('seaFog', settings.mode);
  for (const [key, , name] of seaFogFields) {
    if (settings[key] === fogDefaults[key]) params.delete(name);
    else params.set(name, String(settings[key]));
  }
}

export function fitSeaFogView(scene: Size, frame: Size, pan: Point, scale: number, bleed: Point) {
  const left = scene.width / 2 - (frame.width / 2 + pan.x) / scale;
  const top = scene.height / 2 - (frame.height / 2 + pan.y) / scale;
  const x = Math.floor(left), y = Math.floor(top);
  const width = Math.ceil(left + (frame.width + bleed.x) / scale) - x;
  const height = Math.ceil(top + (frame.height + bleed.y) / scale) - y;
  const stride = Math.ceil(Math.max(1, width / 2048, height / 2048, Math.sqrt(width * height / 2_000_000)));
  const view: SeaFogView = { x, y, width: Math.ceil(width / stride), height: Math.ceil(height / stride), stride };
  return { view, left: (x - left) * scale, top: (y - top) * scale, scale: scale * stride };
}

/** Fit a clear aperture around the whole baked land group, including detached islets. */
export function seaFogGroup(samples: Uint8Array, width: number, height: number, grid: number, min: number) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (samples[4 * (y * width + x)] < 128) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (x1 < 0) return [min + width * grid / 2, min + height * grid / 2, 32, 32] as const;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const halfX = Math.max(1, (x1 - x0 + 1) / 2), halfY = Math.max(1, (y1 - y0 + 1) / 2);
  let squared = 1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (samples[4 * (y * width + x)] < 128) continue;
    squared = Math.max(squared, ((x - cx) / halfX) ** 2 + ((y - cy) / halfY) ** 2);
  }
  const radius = Math.sqrt(squared);
  const margin = 24;
  return [min + (cx + 0.5) * grid, min + (cy + 0.5) * grid,
    radius * halfX * grid + margin, radius * halfY * grid + margin] as const;
}

export const SEA_FOG_GLSL = `
uniform vec4 fogGroup;
uniform vec4 fogView;
uniform uint fogSeed;

float seaFogEnvelope(vec2 p, float reach) {
  float outside = length((p-fogGroup.xy)/fogGroup.zw)-1.0-reach;
  if (outside <= 0.05) return 0.0;
  vec2 wind = mat2(0.95,-0.31,0.31,0.95)*(p-fogGroup.xy);
  float banks = 0.19*noise(wind/vec2(110.0,48.0),fogSeed+731u)
              +0.045*noise(wind/vec2(52.0,23.0),fogSeed+953u);
  return smoothstep(0.05,0.96,outside+banks*smoothstep(0.05,0.34,outside));
}

float seaFogPixelOpacity(float coverage, vec2 pixel) {
  // One world-unit cell, like the clouds. Dither only one adjacent opacity step.
  float level = coverage*48.0;
  return (floor(level)+step(pixelThreshold(pixel),fract(level)))/48.0;
}

vec3 seaFogTone(vec3 scene, vec2 world) {
  vec2 pixel = floor(world);
  float coverage = seaFogEnvelope(pixel+0.5,0.0);
  float amount = 0.90*seaFogPixelOpacity(coverage,pixel);
  if (amount == 0.0) return scene;
  vec3 haze = cloudDecode(vec3(191.0,200.0,199.0)/255.0);
  return cloudEncode(mix(cloudDecode(clamp(scene/255.0,0.0,1.0)),haze,amount))*255.0;
}`;

export const SEA_FOG_LAYERS_GLSL = `
uniform vec3 fogTuning;
const vec2 mistBand = vec2(0.25,6.75), veilBand = vec2(16.0,44.0);

float fogExtinction(vec2 world, bool upper) {
  vec2 point = floor(world)+0.5;
  if (upper) {
    float veil = seaFogEnvelope(point,fogTuning.z);
    return 0.043*veil*sqrt(veil);
  }
  float outside = length((point-fogGroup.xy)/fogGroup.zw)-1.0-fogTuning.z;
  float room = smoothstep(-0.24,0.27,outside)*(1.0-smoothstep(0.55,1.19,outside));
  if (room <= 0.0) return 0.0;
  vec2 wind = mat2(0.96,-0.28,0.28,0.96)*(point-fogGroup.xy);
  wind.y += 17.0*noise(wind/vec2(106.0,72.0),fogSeed+1543u);
  float bank = 0.72*noise(wind/vec2(89.0,52.0),fogSeed+1531u)
             +0.28*noise(wind/vec2(38.0,28.0),fogSeed+1597u);
  return 0.064*room*smoothstep(-0.19,0.48,bank);
}

float fogMass(float t) {
  return t*t*(3.0-2.0*t);
}

float fogBandDepth(vec2 atSea, vec2 up, float hit, vec2 band, bool upper) {
  if (hit >= band.y) return 0.0;
  float depth = band.y-band.x;
  float start = max(0.0,(hit-band.x)/depth);
  // Clip the mass, not the sample positions, so a higher surface cannot gather more fog.
  vec2 heights = band.x+depth*vec2(0.25,0.75);
  float lower = 0.0;
  if (start < 0.5) lower = (0.5-fogMass(start))*fogExtinction(atSea+up*heights.x,upper);
  float higher = (1.0-fogMass(max(start,0.5)))*fogExtinction(atSea+up*heights.y,upper);
  return depth*(lower+higher);
}

float fogSunTransmission(vec3 atSea, vec2 up, float hit, float veilShare) {
  vec2 top = vec2(mistBand.y,veilBand.y);
  vec2 span = max(vec2(0.0),top-max(vec2(mistBand.x,veilBand.x),hit));
  vec2 center = top-0.5*span;
  float h = mix(center.x,center.y,veilShare);
  // Fit one soft shadow to the visible fog depth.
  float gap = center.y-center.x;
  float spread = sqrt(0.05*mix(span.x*span.x,span.y*span.y,veilShare)
    +veilShare*(1.0-veilShare)*gap*gap);
  float shear = length(up-sunDirection.xy/sunDirection.z);
  float penumbra = min(0.5,0.14+shear*spread/60.0);
  return cloudTransmission(atSea+vec3(up*h,h),sunDirection,cloudSeconds,cloudSeed,penumbra);
}

vec3 layeredSeaFogTone(vec3 scene, vec3 atSea, vec2 up, float hit) {
  float distancePerHeight = length(vec3(up,1.0));
  float low = 1.0-exp(-distancePerHeight*fogBandDepth(atSea.xy,up,hit,mistBand,false)*fogTuning.y);
  float high = 1.0-exp(-distancePerHeight*fogBandDepth(atSea.xy,up,hit,veilBand,true)*fogTuning.x);
  float coverage = high+(1.0-high)*low;
  if (coverage <= 0.00001) return scene;
  float amount = seaFogPixelOpacity(coverage,floor(atSea.xy));
  if (amount == 0.0) return scene;
  float veilShare = high/coverage;
  vec3 color = mix(cloudDecode(vec3(166.0,190.0,185.0)/255.0),
    cloudDecode(vec3(191.0,200.0,199.0)/255.0),veilShare);
  if (cloudShadows) {
    const vec3 luma = vec3(0.2126,0.7152,0.0722);
    float sunShare = 0.30*dot(sunDirect,luma)/max(0.01,dot(sunDirect+sunSky,luma));
    if (sunShare > 0.0) color *= mix(1.0,fogSunTransmission(atSea,up,hit,veilShare),sunShare);
  }
  return cloudEncode(mix(cloudDecode(clamp(scene/255.0,0.0,1.0)),color,amount))*255.0;
}`;
