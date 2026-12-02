import { MAX_RELIEF_HEIGHT } from './coast-settings';
import { reliefFacets } from '../../shape-study/relief-facets';

export const coastNoise = `
float hash(ivec2 p, uint key) {
  uint n = uint(p.x)*1597334677u ^ uint(p.y)*3812015801u ^ key*747796405u;
  n = (n^(n>>16u))*2246822519u;
  return float((n^(n>>13u)) & 65535u) / 32767.5 - 1.0;
}
float noise(vec2 p, uint salt) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i,salt),hash(i+ivec2(1,0),salt),f.x),
    mix(hash(i+ivec2(0,1),salt),hash(i+ivec2(1,1),salt),f.x),f.y);
}
vec2 warpCoast(vec2 p, float variation, float feature, uint seed) {
  if (variation == 0.0) return p;
  vec2 n = p/feature;
  return p+variation*vec2(noise(n,seed+17u),noise(n,seed+61u));
}`;

export const reliefField = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D shore;
uniform vec2 minPoint, lowShore, riseGradient;
uniform float tile, variation, feature, spread, pixelStyle, heightScale;
uniform uint shoreSeed, islandSeed;
out vec4 color;
${coastNoise}
${reliefFacets}
float hill(vec2 q) {
  float detail = 0.16*(1.0-pixelStyle);
  vec2 n = q/heightScale;
  float rolling = noise(n,islandSeed+319u)*(1.0-detail) + noise(n*2.0,islandSeed+677u)*detail;
  return smoothstep(mix(0.06,-0.52,spread),0.84,rolling);
}
float facetedHill(vec2 q) {
  float face = heightScale*14.0/58.0;
  vec2 position = q/face, f = fract(position);
  ivec2 origin = ivec2(floor(position));
  ivec2 neighbor = ivec2(f.x < 0.22 ? -1 : f.x > 0.78 ? 1 : 0,
                         f.y < 0.22 ? -1 : f.y > 0.78 ? 1 : 0);
  for (int y=0;y<2;y++) for (int x=0;x<2;x++) {
    if ((x != 0 && neighbor.x == 0) || (y != 0 && neighbor.y == 0)) continue;
    ivec2 cell = origin+ivec2(x,y)*neighbor;
    vec2 p = position-vec2(cell);
    vec2 a = facetOffset(cell,islandSeed);
    vec2 b = vec2(1,0)+facetOffset(cell+ivec2(1,0),islandSeed);
    vec2 c = vec2(0,1)+facetOffset(cell+ivec2(0,1),islandSeed);
    vec2 d = vec2(1)+facetOffset(cell+ivec2(1),islandSeed);
    if (facetCross(b-a,p-a)<0.0 || facetCross(d-b,p-b)<0.0 ||
        facetCross(c-d,p-d)<0.0 || facetCross(a-c,p-c)<0.0) continue;
    vec2 t = facetCrossing(a,b,c,d);
    vec2 offset = vec2(cell)*face;
    vec4 z = vec4(hill(offset+a*face),hill(offset+b*face),hill(offset+c*face),hill(offset+d*face));
    float target = hill(offset+mix(a,d,t.x)*face);
    if (facetUsesAD(t,z,target,(facetHash(cell,islandSeed)&1u)!=0u)) {
      return facetCross(d-a,p-a)<0.0 ? facetPlane(a,b,d,z.xyw,p) : facetPlane(a,d,c,z.xwz,p);
    }
    return facetCross(c-b,p-b)>0.0 ? facetPlane(a,b,c,z.xyz,p) : facetPlane(b,d,c,z.ywz,p);
  }
  return hill(q);
}
void main() {
  vec2 p = minPoint+gl_FragCoord.xy*2.0;
  vec2 q = vec2(p.x*0.8+p.y*0.6,p.y*0.8-p.x*0.6);
  float hills = hill(q);
  if (pixelStyle > 0.0) hills = mix(hills,facetedHill(q),pixelStyle);
  float rise = clamp((dot(p-lowShore,riseGradient)-0.02)/0.94,0.0,1.0);
  // Fade the undulations out at both anchors so noise cannot undo the full rise.
  float relief = rise + (hills-0.4)*1.44*rise*(1.0-rise);
  vec2 offset = vec2(3.0,0.0);
  // Filter the fine coastline warp before it can ripple the gentle beach-to-hill transition.
  vec2 warped = (warpCoast(p,variation,feature,shoreSeed)*2.0
    + warpCoast(p+offset,variation,feature,shoreSeed)+warpCoast(p-offset,variation,feature,shoreSeed)
    + warpCoast(p+offset.yx,variation,feature,shoreSeed)+warpCoast(p-offset.yx,variation,feature,shoreSeed))/6.0;
  vec2 shoreInfo = texture(shore,(warped/tile+1.0)/vec2(textureSize(shore,0))).rg;
  float shoreDistance = (shoreInfo.r-0.5)*64.0;
  float beachCeiling = smoothstep(4.0,24.0,shoreInfo.g*32.0);
  relief *= beachCeiling;
  relief *= mix(1.0,0.45,smoothstep(3.0,17.0,shoreDistance));
  // Two bytes keep sub-unit height steps out of the slope lighting.
  float encoded = floor(clamp(relief,0.0,1.0)*65535.0+0.5);
  float hi = floor(encoded/256.0);
  color = vec4(hi/255.0,(encoded-hi*256.0)/255.0,beachCeiling,1.0);
}`;

export const reliefSurface = `
float elevationAt(vec2 point) {
  vec2 size = vec2(textureSize(reliefMap,0));
  vec2 sampleBytes = texture(reliefMap, point * grid / (2.0*size)).rg;
  float ground = reliefHeight*dot(sampleBytes,vec2(65280.0,255.0))/65535.0;
  return beachElevation(point,ground);
}
float topElevation(vec2 start, vec2 ray) {
  float bottom = beachWidth > 0.0 ? beachWaterline : 0.0;
  float low = bottom, high = reliefHeight;
  // Taller terrain can cross a ray more than once. Bracket from the camera side.
  if (high > 3.5) {
    for (int i=0;i<${Math.ceil((MAX_RELIEF_HEIGHT + 2.5) * 4)};i++) {
      float z = max(bottom,high-0.25);
      if (z <= elevationAt(start-ray*z)) { low = z; break; }
      high = z;
    }
  }
  for (int i=0;i<8;i++) {
    float z = (low+high)*0.5;
    if (z < elevationAt(start-ray*z)) low = z;
    else high = z;
  }
  return low;
}
vec2 reliefGrade(vec2 point) {
  float span = mix(2.0,1.0,pixelStyle);
  vec2 x = vec2(span/grid,0.0), y = x.yx;
  return vec2(elevationAt(point+x)-elevationAt(point-x),
              elevationAt(point+y)-elevationAt(point-y))/(2.0*span);
}`;
