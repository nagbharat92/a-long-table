import { ISLAND_WATER_HEIGHT } from '../../world-family/core/island-water-level';
import { pixelMaskDistances } from '../../world-family/render/pixel-mask';

/** Bake each shore-connected beach's terrain depth once per outline. */
export function createBeachFrontage(outline: Uint8Array, width: number, height: number, grid: number) {
  const land = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && outline[4 * (y * width + x)] >= 128;
  const sand = (x: number, y: number) => land(x, y) && outline[4 * (y * width + x) + 1] >= 105;
  const shoreSand: number[] = [];
  const stride = width + 2;
  const water = new Uint8Array(stride * (height + 2)).fill(1);
  const dry = new Uint8Array(width * height);
  const connected = new Uint8Array(width * height);
  const reachLimit = Math.hypot(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!land(x, y)) continue;
    water[(y + 1) * stride + x + 1] = 0;
    if (!sand(x, y)) dry[y * width + x] = 1;
    else if (!land(x, y - 1) || !land(x + 1, y) || !land(x, y + 1) || !land(x - 1, y)) {
      shoreSand.push(y * width + x);
    }
  }
  const clearance = pixelMaskDistances(stride, height + 2, water, reachLimit);
  const inland = pixelMaskDistances(width, height, dry, reachLimit);
  const depth = new Float32Array(width * height);
  let maxDepth = grid;
  for (const cell of shoreSand) {
    if (connected[cell]) continue;
    const patch = [cell];
    connected[cell] = 1;
    let patchDepth = 1, hasDryEdge = false;
    for (let i = 0; i < patch.length; i++) {
      const index = patch[i], x = index % width, y = Math.floor(index / width);
      const coast = clearance[(y + 1) * stride + x + 1];
      depth[index] = coast;
      patchDepth = Math.max(patchDepth, coast);
      hasDryEdge ||= inland[index] === 1;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const next = ny * width + nx;
        if (sand(nx, ny) && !connected[next]) {
          connected[next] = 1;
          patch.push(next);
        }
      }
    }
    for (const index of patch) {
      // A fully sandy island has no inland grass edge. Use its deepest point instead.
      if (!hasDryEdge) inland[index] = patchDepth - depth[index] + 1;
      maxDepth = Math.max(maxDepth, (depth[index] + inland[index] - 1) * grid);
    }
  }
  const range = maxDepth + grid;
  const encode = (value: number) => Math.round(255 * Math.max(0, Math.min(1, value / range)));
  const result = new Uint8Array(width * height * 4);
  for (let i = 0; i < connected.length; i++) {
    const offset = i * 4;
    if (outline[offset] < 128) continue;
    // Keep land coverage separate so filtered sand does not blend into grass at the coast.
    result[offset + 2] = 255;
    if (connected[i]) {
      result[offset] = encode(depth[i] * grid);
      result[offset + 1] = encode((inland[i] - 0.5) * grid);
      result[offset + 3] = 255;
    } else {
      result[offset] = encode(clearance[(Math.floor(i / width) + 1) * stride + i % width + 1] * grid);
    }
  }
  return { pixels: result, range };
}

export const beachBoundary = `
uniform sampler2D beachFrontage;
uniform float sandReach;
uniform float beachRange;
// x: coverage; y: wet-to-dry position within the painted width.
vec2 beachSample(vec2 point) {
  if (sandReach <= 0.0) return vec2(0.0);
  vec4 shore = texture(beachFrontage,point/vec2(textureSize(beachFrontage,0)));
  float footprint = smoothstep(0.5,0.8,shore.a/max(shore.b,0.001));
  if (footprint <= 0.0) return vec2(0.0);
  float fromWater = max(0.0,shore.r*beachRange-grid*0.5);
  float toGrass = shore.g*beachRange;
  float paintedDepth = sandReach*(fromWater+toGrass);
  float fade = max(0.001,min(0.8,toGrass));
  float reachMask = sandReach >= 1.0 ? 1.0 : smoothstep(0.0,fade,paintedDepth-fromWater);
  return vec2(footprint*reachMask,clamp(fromWater/max(0.001,paintedDepth),0.0,1.0));
}`;

export const beachSurface = `
const float beachWaterline = ${ISLAND_WATER_HEIGHT.toFixed(2)};

float beachElevation(vec2 point, float ground) {
  if (beachWidth == 0.0) return ground;
  vec2 uv = point/vec2(textureSize(land,0));
  float sand = smoothstep(0.12,0.70,texture(land,uv).g);
  if (sand == 0.0) return ground;
  vec2 distanceUv = point*grid/vec2(textureSize(cliffField,0));
  float inland = texture(cliffField,distanceUv).g*18.0;
  // The half-cell shelf holds the sandy rim at the waterline despite distance sampling.
  float weight = sand*(1.0-smoothstep(0.65,0.65+beachWidth,inland));
  return mix(ground,beachWaterline,weight);
}`;
