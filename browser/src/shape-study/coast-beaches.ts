import { ISLAND_WATER_HEIGHT } from '../world-family/core/island-water-level';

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
