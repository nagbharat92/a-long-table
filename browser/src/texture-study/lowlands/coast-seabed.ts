import { coastNoise } from './coast-relief';
import { reefLevel } from '../../shape-study/seabed-cleanup';

export const seabedField = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D outline, distances, sourceShore;
uniform vec2 minPoint, edgeWarp;
uniform float sourceTile, shelfWidth, edgeBreakup, shelfFlow, reefCoverage;
uniform int shelfCount;
uniform uint shoreSeed, islandSeed;
uniform bool inlandShelf;
out vec4 color;
${coastNoise}

float shelfFraction(float progress) {
  const float breaks[6] = float[6](0.0,0.20,0.42,0.68,0.85,1.0);
  float index = progress*5.0;
  int low = int(index);
  return mix(breaks[low],breaks[low+1],fract(index));
}

float flowingShelf(vec2 world, float d, float edge, float width, uint key) {
  float level = float(shelfCount), limit = edge;
  vec2 flow = world+10.0*vec2(noise(world/29.0,key+181u),noise(world/29.0,key+197u));
  for (int i=shelfCount-1; i>=1; i--) {
    float t = float(i)/float(shelfCount);
    uint phase = key+uint(i)*127u;
    float bend = noise(flow/24.0,phase+313u)+0.36*noise(flow/12.0,phase+379u);
    // Clip each contour to the one below it. A tread can pinch out without inverting.
    limit = min(limit,width*(shelfFraction(t)+0.46*shelfFlow*bend*smoothstep(0.0,0.45,t)));
    if (d >= limit) break;
    level = float(i);
  }
  return level;
}

bool reefNetwork(vec2 world, float d, float edge, uint key) {
  float gap = d-edge;
  if (gap < 2.5 || d > 29.5) return false;
  vec2 warped = world+6.0*vec2(noise(world/17.0,key+727u),noise(world/17.0,key+751u));
  float groups = noise(world/29.0,key+587u);
  float lobes = noise(warped/9.5,key+811u)+0.24*noise(warped/4.5,key+863u);
  float cutoff = mix(0.87,0.06,reefCoverage);
  // Taper the cluster field out near the shelf and the distance-field limit.
  float margin = 1.0-smoothstep(2.5,6.0,gap)+smoothstep(25.0,29.5,d);
  return groups > mix(0.38,-0.38,reefCoverage)
    && lobes+0.5*groups > cutoff+1.05*margin;
}

void main() {
  vec2 size = vec2(textureSize(distances,0));
  vec2 uv = gl_FragCoord.xy/size;
  float d = texture(distances,uv).b*32.0;
  float level = 0.0;
  vec2 ground = texture(outline,uv).rg;
  if (ground.r <= 0.5 && d < 30.0 && (!inlandShelf || ground.g > 0.5)) {
    // Keep an unbroken lip on the contour before introducing offshore variation.
    level = 1.0;
    if (d > 1.75) {
      vec2 texel = 1.0/size;
      vec2 dx = vec2(texel.x,0.0), dy = vec2(0.0,texel.y);
      vec2 outward = vec2(texture(distances,uv+dx).b-texture(distances,uv-dx).b,
                          texture(distances,uv+dy).b-texture(distances,uv-dy).b);
      vec2 world = gl_FragCoord.xy+minPoint;
      vec2 rim = world-d*outward/max(length(outward),0.015);
      vec2 source = warpCoast(rim,edgeWarp.x,edgeWarp.y,shoreSeed);
      vec2 shoreUv = (source/sourceTile+1.0)/vec2(textureSize(sourceShore,0));
      float sand = inlandShelf ? 1.0 : 1.0-smoothstep(3.0,22.0,texture(sourceShore,shoreUv).g*32.0);
      uint key = islandSeed ^ (shoreSeed*747796405u);
      float broad = noise(rim/31.0,shoreSeed+1409u);
      float cut = smoothstep(0.05,0.65,noise(world/13.0,shoreSeed+1699u));
      float width = min(shelfWidth+1.5,mix(5.5,18.0,sand)*(shelfWidth/18.0)*(1.0+0.32*broad));
      float edge = width-mix(2.0,7.0,sand)*edgeBreakup*cut*smoothstep(width*0.62,width,d);
      level = d <= edge ? flowingShelf(world,d,edge,width,key)
        : (reefCoverage > 0.0 && reefNetwork(world,d,edge,key) ? ${reefLevel}.0 : 0.0);
    }
  }
  color = vec4(level/255.0,float(level == 1.0 && d <= 1.75),0.0,1.0);
}`;

export const shelfDepthProfile = `
float shelfDrop(int level, int count, float depth) {
  const float depths[5] = float[5](0.0,0.75,2.0,3.5,4.75);
  float index = 4.0*float(level-1)/float(max(1,count-1));
  int low = int(index);
  return mix(depths[low],depths[min(low+1,4)],fract(index))*(depth/4.75);
}`;

export const seabedSurface = `
uniform float shelfDepth;
uniform int shelfCount;
uniform bool showReefs;
const int reefLevel = ${reefLevel};
float shelfFloor() { return beachWaterline-shelfDepth-0.75; }

float shelfContour(vec2 p, int level) {
  vec4 f = contourCorners(seabedMap,ivec2(floor(p)),level);
  return coastValue(f,fract(p),flipDiagonal(f));
}
int shelfLevel(vec2 point) {
  vec2 p = point*grid-0.5;
  for (int level=1;level<=shelfCount;level++) {
    if (shelfContour(p,level)>0.0) return level;
  }
  return showReefs && shelfContour(p,-reefLevel)>0.0 ? reefLevel : 0;
}
float shelfTop(int level) {
  return beachWaterline-shelfDrop(level,shelfCount,shelfDepth);
}
float shelfHit(vec2 start, vec2 ray, float landHit, out int tread, out float shade) {
  vec2 run = ray*grid;
  float floorZ = max(shelfFloor(),landHit);
  // At each depth, all shallower treads form one solid contour.
  for (int level=1;level<=shelfCount;level++) {
    float z = shelfTop(level);
    if (z <= floorZ) break;
    float bottom = level == shelfCount ? floorZ : max(floorZ,shelfTop(level+1));
    vec2 p = (start-ray*z)*grid-0.5;
    float hit = contourHit(seabedMap,p,run,z-bottom,level);
    if (hit >= 0.0 && z-hit > floorZ) {
      tread = level;
      shade = 0.0;
      if (hit > 0.02 || (level > 1 && shelfContour(p,level-1)>0.0)) {
        vec2 contact = p+run*hit, dx = vec2(2.5,0.0), dy = dx.yx;
        vec2 outward = vec2(shelfContour(contact-dx,level)-shelfContour(contact+dx,level),
                            shelfContour(contact-dy,level)-shelfContour(contact+dy,level));
        float contrast = level == shelfCount ? 10.0 : min(20.0,36.0/float(shelfCount-1));
        shade = contrast + 3.0*dot(outward/max(length(outward),0.03),vec2(0.6,0.8));
      }
      return z-hit;
    }
  }
  tread = 0;
  shade = 0.0;
  float reefTop = beachWaterline-shelfDepth-0.15;
  if (showReefs && reefTop > floorZ) {
    float hit = contourHit(seabedMap,(start-ray*reefTop)*grid-0.5,run,reefTop-floorZ,-reefLevel);
    if (hit >= 0.0 && reefTop-hit > floorZ) {
      tread = reefLevel;
      shade = hit > 0.02 ? 14.0 : 0.0;
      return reefTop-hit;
    }
  }
  return shelfFloor();
}
`;
