import { coastNoise } from '../shape-study/coast-relief';
import { MAX_RELIEF_HEIGHT } from '../shape-study/coast-settings';
import { reefLevel } from '../shape-study/seabed-cleanup';
import { MAX_BENCH_RISE } from './terrain';

export const benchOutlineField = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D draft, coast, sourceShore, lowerBench;
uniform vec2 minPoint, edgeWarp, cutWarp;
uniform float tile, coastGrid, channel;
uniform uint shoreSeed;
uniform int tier;
out vec4 color;
${coastNoise}
void main() {
  vec2 p = minPoint+gl_FragCoord.xy;
  vec2 source = warpCoast(p,edgeWarp.x,edgeWarp.y,shoreSeed);
  vec2 cut = warpCoast(p,cutWarp.x,cutWarp.y,shoreSeed+947u);
  vec2 draftSize = vec2(textureSize(draft,0));
  float side = texture(draft,(cut-minPoint)/draftSize)[tier];
  vec2 ground = texture(coast,gl_FragCoord.xy/(coastGrid*vec2(textureSize(coast,0)))).rg;
  vec2 shore = texture(sourceShore,(source/tile+1.0)/vec2(textureSize(sourceShore,0))).rg;
  bool dryMainland = ground.r > 0.5 && ground.g < 0.15 && shore.g*32.0 > 7.0
    && (channel == 0.0 || (shore.r-0.5)*64.0 < max(0.9,channel-1.0))
    && texture(draft,(source-minPoint)/draftSize).b > 0.5;
  if (tier > 0) dryMainland = dryMainland && texelFetch(lowerBench,ivec2(gl_FragCoord.xy),0).r > 0.5;
  color = vec4(float(dryMainland && side > 0.5),float(dryMainland),0.0,1.0);
}`;

export const benchInsetField = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D mask, distances;
uniform float inset;
uniform uint insetSeed;
out vec4 color;
${coastNoise}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec2 cell = texelFetch(mask,at,0).rg;
  // Keep the parent-land eligibility for optional rock shaping; erode only the cap.
  float inside = texelFetch(distances,at,0).g*18.0;
  float drift = noise(gl_FragCoord.xy/48.0,insetSeed);
  float localInset = min(16.0,inset*(1.0+0.8*drift));
  color = vec4(cell.r*step(localInset,inside),cell.g,0.0,1.0);
}`;

export const benchSurface = `
bool variesBenchHeight() {
  return benchHeightVariation > 0.0 && reliefHeight > 0.0;
}
float benchLift(float ground, float offset) {
  if (!variesBenchHeight() || offset == 0.0) return offset;
  float dip = 1.0-clamp(ground/reliefHeight,0.0,1.0);
  // Both tiers share the same lift factor so the upper tier follows its foundation.
  return offset*(1.0-min(benchHeightVariation/benchRise.x,0.5)*dip);
}
float benchElevation(vec2 point, float offset) {
  float ground = elevationAt(point);
  return ground+benchLift(ground,offset);
}
float benchTopBelow(vec2 start, vec2 ray, float offset, float high) {
  float floorZ = (beachWidth > 0.0 ? beachWaterline : 0.0)+offset*0.5;
  float low = high;
  while (low > floorZ) {
    low = max(floorZ,high-0.5);
    if (low <= benchElevation(start-ray*low,offset)) break;
    high = low;
  }
  for (int i=0; i<8; i++) {
    float z = (low+high)*0.5;
    if (z <= benchElevation(start-ray*z,offset)) low = z;
    else high = z;
  }
  return low;
}
vec3 benchTopNormal(vec2 point, float offset) {
  vec2 grade = reliefGrade(point);
  if (variesBenchHeight() && offset > 0.0) {
    float span = mix(2.0,1.0,pixelStyle);
    vec2 dx = vec2(span/grid,0.0);
    grade = vec2(benchElevation(point+dx,offset)-benchElevation(point-dx,offset),
                 benchElevation(point+dx.yx,offset)-benchElevation(point-dx.yx,offset))/(2.0*span);
  }
  return normalize(vec3(-grade,1.0));
}

// Each raised piece has its own cap and a wall extruded down to the shared foundation.
float benchHit(sampler2D outline, vec2 start, vec2 ray, float offset, float floorZ, out vec3 normal) {
  float cap = topElevation(start-ray*offset,ray)+offset;
  vec2 run = ray*grid;
  for (int i=0; i<${Math.ceil((MAX_BENCH_RISE + MAX_RELIEF_HEIGHT + 4)*4)+2}; i++) {
    if (cap <= floorZ) break;
    vec2 edge = (start-ray*cap)*grid-0.5;
    float depth = cap-floorZ;
    int steps = int(ceil(depth*(abs(run.x)+abs(run.y))))+2;
    float hit = traceContour(outline,edge,run,depth,0,steps);
    if (hit < 0.0) break;
    float z = cap-hit;
    vec2 point = start-ray*z;
    // If the ray entered above a dip, continue from the actual cap instead.
    if (variesBenchHeight() && z > benchElevation(point,offset)+0.002) {
      float top = benchTopBelow(start,ray,offset,z);
      cap = top < z ? top : z-0.25;
      continue;
    }
    normal = hit == 0.0 ? benchTopNormal(point,offset)
                        : vec3(contourNormal(outline,edge+run*hit),0.0);
    return z;
  }
  return floorZ;
}

float benchCliffHit(sampler2D outline, sampler2D distanceField, vec2 start, vec2 ray, float base, float rise,
                    float floorZ, out vec3 face) {
  float reach = benchCliff.x+benchCliff.y;
  float limit = max(floorZ,base*(variesBenchHeight() ? 0.5 : 1.0)
    +(beachWidth > 0.0 ? beachWaterline : 0.0));
  float previous = reliefHeight+base+rise;
  float z = previous;
  for (int i=0; i<${Math.ceil((MAX_BENCH_RISE + MAX_RELIEF_HEIGHT + 4)*4)+2}; i++) {
    if (z <= limit) break;
    vec2 p = (start-ray*z)*grid;
    float dist = distanceToCliff(distanceField,p);
    vec2 eligibility = texture(outline,p/vec2(textureSize(outline,0))).rg;
    if (dist < reach && eligibility.g > 0.5 && eligibility.r <= 0.5) {
      vec2 dx = vec2(1.0,0.0);
      vec2 grad = vec2(distanceToCliff(distanceField,p+dx)-distanceToCliff(distanceField,p-dx),
                      distanceToCliff(distanceField,p+dx.yx)-distanceToCliff(distanceField,p-dx.yx));
      vec2 normal = grad/max(0.05,length(grad));
      vec2 rim = p-normal*dist;
      float ground = elevationAt(rim/grid);
      float rimHeight = ground+benchLift(ground,base);
      float rimRise = benchLift(ground,rise);
      float fraction = (rimHeight+rimRise-z)/rimRise;
      if (fraction > 0.0 && fraction <= 1.0) {
        vec2 profile = cliffProfileShape(distanceField,p,rim+minPoint,dist,normal,length(grad),benchCliff.x,benchCliff.y,shoreSeed);
        float offset = profileOffset(profile,fraction);
        if (offset > 0.02 && dist < offset) {
          float low = z, high = previous;
          for (int j=0; j<5; j++) {
            float t = (low+high)*0.5;
            float f = max(0.0,(rimHeight+rimRise-t)/rimRise);
            if (distanceToCliff(distanceField,(start-ray*t)*grid) < profileOffset(profile,f)) low = t; else high = t;
          }
          float slope = profileOffset(profile,fraction+0.01)-profileOffset(profile,fraction-0.01);
          face = normalize(vec3(normal,slope/(0.02*rimRise)));
          return low;
        }
      }
    }
    previous = z;
    z -= max(0.25,(dist-reach)*0.38);
  }
  return floorZ;
}

float benchShelfContour(sampler2D shelves, sampler2D outline, vec2 p, int level) {
  vec4 f = contourCorners(shelves,outline,ivec2(floor(p)),level);
  return coastValue(f,fract(p),flipDiagonal(f));
}
float benchOffsetTop(vec2 start, vec2 ray, float offset) {
  float high = topElevation(start-ray*offset,ray)+offset;
  if (!variesBenchHeight() || offset == 0.0) return high;
  return benchTopBelow(start,ray,offset,high);
}

float benchShelfHit(sampler2D shelves, sampler2D outline, vec2 start, vec2 ray, float base, float rise,
                    float floorZ, out vec3 normal, out float tone, out bool wall) {
  // Fit the shelves into the tier's lower band, even when its rise is only one unit.
  float depth = min(benchShelfDepth,rise*0.65);
  float lip = min(0.55,rise*0.15);
  if (base+depth+lip+reliefHeight <= floorZ) return floorZ;
  vec2 run = ray*grid;
  float offset = base+depth+lip;
  float z = benchOffsetTop(start,ray,offset);
  float bottom;
  for (int i=1; i<=benchShelfCount+int(benchReefs); i++) {
    if (z <= floorZ) break;
    bool reef = i > benchShelfCount;
    int level = reef ? -${reefLevel} : i;
    float nextOffset = i < benchShelfCount ? base+depth+lip-shelfDrop(i+1,benchShelfCount,depth)
      : i == benchShelfCount && benchReefs ? base+lip*0.65 : base;
    bottom = max(benchOffsetTop(start,ray,nextOffset),floorZ);
    vec2 p = (start-ray*z)*grid-0.5;
    float span = max(0.0,z-bottom);
    int steps = int(ceil(span*(abs(run.x)+abs(run.y))))+2;
    float hit = traceContour(shelves,outline,p,run,span,level,steps);
    if (hit >= 0.0 && z-hit > floorZ) {
      wall = hit > 0.001;
      vec2 contact = p+run*hit, dx = vec2(1.3,0.0);
      vec2 outward = vec2(benchShelfContour(shelves,outline,contact-dx,level)-benchShelfContour(shelves,outline,contact+dx,level),
                          benchShelfContour(shelves,outline,contact-dx.yx,level)-benchShelfContour(shelves,outline,contact+dx.yx,level));
      normal = wall ? vec3(outward/max(length(outward),0.03),0.0)
                    : benchTopNormal((contact+0.5)/grid,offset);
      tone = reef ? 145.0 : 195.0-30.0*float(i-1)/float(max(1,benchShelfCount-1));
      return z-hit;
    }
    z = bottom;
    offset = nextOffset;
  }
  return floorZ;
}`;
