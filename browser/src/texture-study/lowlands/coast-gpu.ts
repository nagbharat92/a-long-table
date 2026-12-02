import type { LandCamera } from '../../world-family/core/landform-study';
import { DEFAULT_SUN, SUN_SKY_COLOR, sunLighting, type SunSettings } from '../../world-family/render/island-sun';
import { groundColorRgb, type GroundColorRgb } from '../settings';
import { BEACH_COLORS, DEFAULT_BEACH_SETTINGS, type BeachSettings } from '../beach-settings';
import { DEFAULT_SEABED_SETTINGS, SEABED_COLORS, type SeabedSettings } from '../seabed-settings';
import type { CliffSettings } from '../cliff-settings';
import { bindWaterPlane, WATER_PLANE_GLSL, type WaterPlaneFrame } from '../../water-plane/surface';
import { bindCliffUniforms, CLIFF_SURFACE_GLSL, CLIFF_TILE_FRAGMENT, CLIFF_TILE_RESOLUTION, cliffTileSignature } from '../cliff-material';
import type { CoastSettings } from './coast-settings';
import { contourField, contourSurface } from '../../shape-study/coast-contour';
import { cliffSurface } from './coast-cliffs';
import { beachBoundary, beachSurface, createBeachFrontage } from './coast-beaches';
import { seabedField, seabedSurface } from '../../shape-study/coast-seabed';
import { cleanSeabed } from '../../shape-study/seabed-cleanup';
import type { Strait } from '../../shape-study/coast-strait';
import { coastNoise, reliefField, reliefSurface } from '../../shape-study/coast-relief';
import { cliffDistancePass } from '../../shape-study/coast-cliffs';
import { coastVertex, coastShoreDistance, coastOccupancy, coastOpenFragments } from '../../shape-study/coast-gpu';
import { chooseReliefAxis } from './relief-axis';
import { SEA_FOG_GLSL, SEA_FOG_LAYERS_GLSL, seaFogGroup, type SeaFogFrame, type SeaFogPass } from './sea-fog';
import { reliefMeshFragment, reliefMeshLayout, reliefMeshSteps, reliefMeshVertex } from '../../shape-study/relief-mesh';
import type { WaveFrame } from '../../water-plane/wave-settings';
import { bakeShoreWaveField } from './shore-wave-field';
import { createShoreGuides, GUIDE_FRAGMENT, GUIDE_VERTEX } from './shore-guides';
import { SURF_FRAGMENT, SURF_GLSL, SURF_VERTEX } from './shore-wave';
import { ISLAND_WATER_HEIGHT } from '../../world-family/core/island-water-level';
import { BED_REFRACTION, MIRROR_FRAGMENT, WATER_OPTICS } from './water-optics';

const heightTrace = `#version 300 es
precision highp float;
uniform sampler2D land, reliefMap, cliffField;
uniform float grid, reliefHeight, beachWidth, pixelStyle;
${contourSurface}
${beachSurface}
${reliefSurface}`;
const surfFragment = heightTrace+beachBoundary+SURF_FRAGMENT;
const surfClear = new Float32Array(4), farDepth = new Float32Array([1]);

const surface = (seabed = false, optics = seabed, fog: 0 | SeaFogPass = 0) => `#version 300 es
#define SEABED ${Number(seabed)}
#define OPTICS ${Number(optics)}
#define SEA_FOG ${fog}
precision highp float;
precision highp int;
uniform sampler2D land, reliefMap, cliffField, cliffShore;
#if SEABED
uniform sampler2D seabedMap;
#endif
uniform float grid, bufferScale, reliefHeight, pixelStyle, ditherStrength;
uniform float cliffTaper, cliffLedge, sourceTile, beachWidth;
uniform vec2 edgeWarp;
uniform uint shoreSeed;
uniform vec2 minPoint, frameSize, origin, center, rotation;
uniform vec3 groundColor, sunDirection, sunDirect, sunSky;
uniform vec3 beachPalette[${BEACH_COLORS.length}];
uniform bool plan, useContour, useSun, rockMaterialEnabled;
out vec4 color;

${contourSurface}
${beachSurface}
${reliefSurface}
${coastNoise}
${beachBoundary}
${cliffSurface}
${seabed ? seabedSurface : ''}
${optics ? WATER_PLANE_GLSL : ''}
${optics ? SURF_GLSL : ''}
${optics ? WATER_OPTICS : ''}

#if SEABED
uniform vec3 seabedPalette[${SEABED_COLORS.length}];
uniform float seabedRiserShade, seabedDither;
vec3 seabedTone(int level) {
  if (level == 0) return seabedPalette[0];
  if (level == reefLevel) return seabedPalette[1];
  float index = 4.0-2.0*float(level-1)/float(max(1,shelfCount-1));
  int low = int(index);
  return mix(seabedPalette[low],seabedPalette[min(low+1,4)],fract(index));
}
  #if OPTICS
vec3 neighboringBed(vec2 point, vec3 fallback) {
  return surfIsLand(point*grid) ? fallback : seabedTone(shelfLevel(point));
}
${seabed && optics ? BED_REFRACTION : ''}
  #endif
#endif

float pixelThreshold(vec2 point) {
  const int bayer[16] = int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);
  ivec2 texel = ivec2(floor(point)) & ivec2(3);
  return (float(bayer[texel.y*4+texel.x])+0.5)/16.0;
}

${fog ? SEA_FOG_GLSL : ''}
${fog === 2 ? SEA_FOG_LAYERS_GLSL : ''}

vec3 pixelTone(vec3 tone, vec2 point) {
  float threshold = pixelThreshold(point);
  float level = dot(tone,vec3(0.2126,0.7152,0.0722))/12.0;
  float coverage = smoothstep(0.24,0.76,fract(level));
  float delta = (floor(level)+step(threshold,coverage)-level)*12.0;
  return tone+ditherStrength*delta;
}

vec3 sunlit(vec3 tone, vec3 normal) {
  vec3 srgb = tone/255.0;
  vec3 linear = mix(pow((srgb+0.055)/1.055,vec3(2.4)),srgb/12.92,lessThanEqual(srgb,vec3(0.04045)));
  vec3 light = sunDirect*max(0.0,dot(normal,sunDirection)) + sunSky*(0.8+0.2*max(0.0,normal.z));
  linear = clamp(linear*light,0.0,1.0);
  return 255.0*mix(1.055*pow(linear,vec3(1.0/2.4))-0.055,12.92*linear,lessThanEqual(linear,vec3(0.0031308)));
}

vec3 beachTone(vec2 world, float inland, vec3 normal) {
  // Break the color bands without moving the waterline or the sand mask.
  float bends = 0.36*(noise(world/12.0,shoreSeed+1061u)-0.5)
    + 0.14*(noise(world/3.0,shoreSeed+1063u)-0.5);
  float last = float(${BEACH_COLORS.length - 1});
  float band = clamp(inland*1.2+bends*4.0*inland*(1.0-inland),0.0,1.0)*last;
  int low = int(band);
  int high = min(low+1,int(last));
  float fringe = smoothstep(0.18,0.82,fract(band));
  fringe = mix(fringe,step(pixelThreshold(world),fringe),ditherStrength);
  vec3 tone = mix(beachPalette[low],beachPalette[high],fringe);
  if (useSun) tone = sunlit(tone,normal);
  return ditherStrength > 0.0 ? pixelTone(tone,world+vec2(2.0,1.0)) : tone;
}

${CLIFF_SURFACE_GLSL}

vec3 cliffRimTone(vec2 point, float z, vec3 normal, vec3 ground) {
  if (!rockMaterialEnabled || plan || !useContour || u_rock_rimReach <= 0.0) return ground;
  float inland = texture(cliffField,point*grid/vec2(textureSize(cliffField,0))).g*18.0;
  if (inland >= u_rock_rimReach) return ground;
  // Keep the rock off the authored beach mask, even when sand blend is zero.
  float sand = texture(land,point/vec2(textureSize(land,0))).g;
  float rocky = 1.0-smoothstep(0.02,0.12,sand);
  if (rocky <= 0.0) return ground;
  vec2 world = point*grid+minPoint;
  float reach = u_rock_rimReach;
  if (u_rock_rimNoise > 0.0) {
    float cut = 0.5+0.38*noise(world/15.0,shoreSeed+1009u)+0.12*noise(world/4.0,shoreSeed+1021u);
    // Cut into the inner edge without removing the band at the cliff lip.
    reach *= 1.0-0.0075*u_rock_rimNoise*cut;
  }
  float weight = rocky*smoothstep(0.0,min(0.8,reach*0.5),reach-inland);
  if (weight <= 0.0) return ground;
  // The exposed top uses the same stone field, but not the wall's soil cap.
  vec3 rock = cliffMaterial(vec3(world,z),normal,inland,0.0);
  if (ditherStrength > 0.0) rock = pixelTone(rock,world);
  return mix(ground,rock,weight);
}

vec3 cliffTone(vec3 normal) {
  return useSun ? sunlit(groundColor,normal) : groundColor*(134.0-38.0*dot(normal,vec3(0.6,0.8,-0.65)))/192.0;
}

bool solid(ivec2 cell) {
  if (any(lessThan(cell,ivec2(0))) || any(greaterThanEqual(cell,textureSize(land,0)))) return false;
  return texelFetch(land,cell,0).r > 0.5;
}
vec2 unrotate(vec2 p) {
  return vec2(rotation.x*p.x + rotation.y*p.y, -rotation.y*p.x + rotation.x*p.y);
}
void main() {
  #if SEA_FOG
  vec2 raster = (vec2(gl_FragCoord.x,fogView.z-gl_FragCoord.y)*fogView.w+fogView.xy)/bufferScale;
  vec2 screen = raster-origin;
  #else
  vec2 screen = vec2(gl_FragCoord.x,frameSize.y*bufferScale-gl_FragCoord.y)/bufferScale-origin;
  #endif
  vec2 flatPoint = plan ? screen : vec2(screen.y+0.5*screen.x,screen.y-0.5*screen.x)/0.85;
  vec2 start = (center+unrotate(flatPoint-center)-minPoint)/grid;
  vec2 ray = unrotate(vec2(-1.0/0.85))/grid;
  ray = mix(ray,vec2(1e-7),lessThan(abs(ray),vec2(1e-7)));
  #if SEA_FOG == 1
  vec2 fogPoint = (plan ? start : start-ray*beachWaterline)*grid+minPoint;
  #elif SEA_FOG == 2
  float fogStopZ = -1e6;
  #endif
  bool hasElevation = reliefHeight > 0.0 || beachWidth > 0.0;
  vec2 flatStart = start;
  float z = hasElevation && !plan ? topElevation(start,ray) : 0.0;
  start -= ray*z;
  ivec2 cell = ivec2(floor(start));
  #if SEABED
  vec3 tone = seabedPalette[0];
  float landHit = shelfFloor();
  #elif OPTICS
  vec3 tone = waterFloor;
  float landHit = -4.0;
  #else
  vec3 tone = vec3(0.0);
  float landHit = -4.0;
  #endif
  vec2 hitPoint = start;
  float inside = 0.0;
  #if OPTICS
  vec3 sandComponent = vec3(0.0);
  float sandSurface = 0.0, bedEdge = 0.0;
  bool wallSurface = false;
  #endif
  if (useContour) {
    vec2 p = start-0.5;
    vec4 f = coastCorners(ivec2(floor(p)));
    inside = coastValue(f,fract(p),flipDiagonal(f))+0.5;
  } else if (all(greaterThanEqual(cell,ivec2(0))) && all(lessThan(cell,textureSize(land,0)))) {
    inside = texelFetch(land,cell,0).r;
  }
  if (inside > 0.5) {
    landHit = z;
    #if SEA_FOG == 2
    fogStopZ = plan && hasElevation ? elevationAt(start) : z;
    #endif
    tone = groundColor;
    vec2 grade = hasElevation ? reliefGrade(start) : vec2(0.0);
    vec3 normal = normalize(vec3(-grade*1.7,1.0));
    if (useSun) tone = sunlit(tone,normal);
    else if (hasElevation) {
      vec3 light = normalize(vec3(-0.65,-0.85,0.8));
      tone += 52.0*(dot(normalize(vec3(-grade*5.0,1.0)),light)-light.z);
    }
    if (ditherStrength > 0.0) tone = pixelTone(tone,start*grid+minPoint);
    if (z >= beachWaterline) {
      vec2 sand = beachSample(start);
      tone = cliffRimTone(start,z,normal,tone);
      if (sand.x > 0.0) {
        vec2 world = start*grid+minPoint;
        // Stipple only the existing transition; never paint outside the footprint.
        float edge = mix(sand.x,step(pixelThreshold(world),sand.x),0.65*ditherStrength);
        vec3 sandColor = beachTone(world,sand.y,normal);
        tone = mix(tone,sandColor,edge);
        #if OPTICS
        sandComponent = sandColor*edge;
        sandSurface = edge;
        #endif
      }
    }
  } else if (!plan) {
    if (useContour) {
        float hit = coastHit(start-0.5,ray,4.0+z);
        vec3 face;
        float profiled = cliffTaper+cliffLedge > 0.0
          ? profiledCliffHit(start,ray,z,hit < 0.0 ? 4.0+z : hit,face) : -1.0;
        if (profiled >= 0.0) hit = profiled;
        if (hit >= 0.0) {
          landHit = z-hit;
          #if OPTICS
          wallSurface = true;
          #endif
          #if SEA_FOG == 2
          fogStopZ = landHit;
          #endif
          vec2 point = start+ray*hit;
          hitPoint = point;
          vec3 normal = profiled >= 0.0 ? face : vec3(coastNormal(point-0.5),0.0);
          vec2 wall = point*grid+minPoint;
          if (rockMaterialEnabled) {
            vec2 rim = profiled >= 0.0 ? point-normal.xy*(cliffDistance(point)/grid) : point;
            float rimHeight = max(elevationAt(rim),landHit);
            tone = cliffMaterial(vec3(wall,landHit),normal,rimHeight-landHit,max(0.02,rimHeight-beachWaterline));
          } else tone = cliffTone(normal);
          if (ditherStrength > 0.0) {
            tone = pixelTone(tone,vec2(dot(wall,vec2(0.75,0.66)),landHit));
          }
        }
    } else {
        // Trace only the four-unit height of the prism, front to back.
        ivec2 direction = ivec2(sign(ray));
        vec2 limit = (vec2(cell)+step(vec2(0.0),ray)-start)/ray;
        vec2 delta = abs(1.0/ray);
        for (int i=0; i<24; i++) {
          bool crossX = limit.x < limit.y;
          if (min(limit.x,limit.y) >= 4.0) break;
          if (crossX) { cell.x += direction.x; limit.x += delta.x; }
          else { cell.y += direction.y; limit.y += delta.y; }
          if (solid(cell)) {
            float shade = crossX ? -0.6*float(direction.x) : -0.8*float(direction.y);
            tone = groundColor*(shade < -0.25 ? 0.9 : shade > 0.25 ? 0.5 : 0.69);
            break;
          }
        }
    }
  }
  #if SEABED && OPTICS
  float seabedHit = -1e6;
  #endif
  #if SEABED
  if (plan ? inside <= 0.5 : landHit < beachWaterline) {
    int level = 0;
    float riserShade = 0.0;
    float surfaceZ = beachWaterline;
    if (plan) level = shelfLevel(flatStart);
    else surfaceZ = shelfHit(flatStart,ray,landHit,level,riserShade);
    if (level != 0) {
      #if OPTICS
      seabedHit = !plan ? surfaceZ : level == reefLevel ? beachWaterline-shelfDepth-0.15 : shelfTop(level);
      bedEdge = riserShade*seabedRiserShade;
      #endif
      tone = seabedTone(level)-riserShade*seabedRiserShade;
      if (ditherStrength*seabedDither > 0.0) {
        tone = mix(tone,pixelTone(tone,(flatStart-ray*surfaceZ)*grid+minPoint),seabedDither);
      }
    }
  }
  #endif
  #if OPTICS
  bool submerged = plan ? inside <= 0.5 : landHit < beachWaterline;
  float waterZ = beachWaterline;
  if (waterPlane && waterHeightOffset != 0.0) {
    // The terrain and shelf still use their authored datum. Only the water intersection moves.
    waterZ += waterHeightOffset;
    #if SEABED
    if (seabedHit > landHit) {
      landHit = seabedHit;
      hitPoint = plan ? flatStart : flatStart-ray*landHit;
    }
    #else
    if (landHit <= -4.0 && inside <= 0.5) landHit = -1e6;
    #endif
    if (plan && inside > 0.5 && hasElevation) landHit = elevationAt(start);
    submerged = landHit < waterZ;
  }
  vec3 surface = vec3((flatStart-ray*(plan ? beachWaterline : waterZ))*grid+minPoint,waterZ);
  #if SEA_FOG
  vec2 inset = min(raster,frameSize-raster);
  #else
  vec2 inset = min(gl_FragCoord.xy,frameSize*bufferScale-gl_FragCoord.xy)/bufferScale;
  #endif
  float edge = smoothstep(0.0,42.0,min(inset.x,inset.y));
  vec3 view = plan ? vec3(0.0,0.0,1.0) : normalize(vec3(unrotate(vec2(1.0/0.85)),1.0));
  const vec3 up = vec3(0.0,0.0,1.0);
  vec3 hit = vec3(hitPoint*grid+minPoint,landHit);
  float swell = 0.0, cover = 0.0, foam = 0.0;
  vec3 wavePoint = surface, waveNormal = up;
  if (surfEnabled) {
    vec3 wave = surfHit();
    float receiverZ = landHit;
    #if SEABED
    receiverZ = max(receiverZ,seabedHit);
    #endif
    if (wave.x > 0.0 && waterZ+wave.x > receiverZ && (submerged || (sandSurface >= 0.85 && surfTuning.y > 0.0))) {
      swell = wave.x;
      wavePoint += vec3(view.xy/view.z,1.0)*swell;
      waveNormal = normalize(vec3(wave.yz*0.34*smoothstep(0.025,0.32,swell),1.0));
      cover = submerged ? 1.0 : sandSurface*smoothstep(0.018,0.24,wavePoint.z-receiverZ);
    }
    vec2 at = wavePoint.xy-minPoint;
    if (surfTuning.z > 0.0 && (submerged || cover > 0.0)) {
      float breakup = noise((floor(wavePoint.xy)+0.5)/6.0,shoreSeed+1271u);
      if (cover > 0.0) foam = cover*surfFoam(at,wavePoint.z-receiverZ,breakup);
      else if (!surfIsLand(at)) foam = surfRockFoam(at,breakup);
      foam *= surfTuning.z;
    }
    if (!submerged && sandSurface > 0.0 && surfTuning.y > 0.0 && surfTuning.w > 0.0 && cover < 1.0) {
      float wet = sandMoisture(hit.xy-minPoint,landHit-waterZ);
      tone -= 0.18*surfTuning.w*wet*sandComponent;
    }
  }
  float waterCoverage = submerged ? 1.0 : cover;
  if (waterCoverage > 0.0 && waterPlane && waterOpacity > 0.0) {
    float direct = useSun ? min(1.0,length(sunDirect)) : 0.0;
    vec2 ripple = vec2(0.0);
    if (waterOptics.x > 0.0 || waterOptics.y > 0.0) {
      ripple = opticalRipple(wavePoint.xy)+waveNormal.xy*0.65;
    }
    vec3 soft = tone;
    #if SEABED
    if (swell > 0.0 && (seabedHit > -1e5 || (submerged && wallSurface))) {
      // Lower the contrast of submerged edges against neighboring shelf tops, not a separate water color.
      bool shelf = seabedHit > -1e5;
      vec2 p = flatStart-ray*(shelf ? seabedHit : waterZ), dx = vec2(1.6/grid,0.0), dy = dx.yx;
      vec3 bed = shelf ? tone+bedEdge : neighboringBed(p,seabedTone(1));
      soft = 0.36*bed+0.16*(neighboringBed(p-dx,bed)+neighboringBed(p+dx,bed)
        +neighboringBed(p-dy,bed)+neighboringBed(p+dy,bed));
    }
    if (waterOptics.y > 0.0 && waterOpacity < 1.0 && submerged && !wallSurface) {
      vec2 local = wavePoint.xy-minPoint;
      float offshore = texture(cliffField,local/vec2(textureSize(cliffField,0))).b*32.0;
      float room = smoothstep(0.8,4.0,offshore)*(1.0-smoothstep(27.0,32.0,offshore));
      float bed = seabedHit > -1e5 ? seabedHit : shelfFloor();
      tone = refractShelf(tone,flatStart,ray,ripple,bed,wavePoint.z,room);
      if (swell == 0.0) soft = tone;
    }
    #endif
    vec3 wet = waterSurfaceTone(tone,soft,wavePoint,waveNormal,sunDirection,view,edge,swell,direct);
    if (waterOptics.x > 0.0) {
      vec2 point = wavePoint.xy-minPoint;
      float distance = texture(cliffField,point/vec2(textureSize(cliffField,0))).r*9.0;
      wet = reflectIsland(wet,point,ripple*4.6*smoothstep(0.4,6.0,distance));
    }
    vec3 dry = waterCoverage < 1.0 && cloudShadows ? waterCloudShade(tone,hit,sunDirection,1.0) : tone;
    tone = mix(dry,wet,waterCoverage);
  } else if (!submerged && cloudShadows) {
    tone = waterCloudShade(tone,hit,sunDirection,1.0);
  }
  if (foam > 0.0) tone = mix(tone,litSurfFoam(wavePoint),clamp(foam,0.0,1.0)*smoothstep(0.0,0.15,waterOpacity));
  #if SEA_FOG == 2
  #if SEABED
  fogStopZ = max(fogStopZ,max(seabedHit,shelfFloor()));
  #endif
  float fogSeaZ = beachWaterline+waterHeightOffset;
  if (waterPlane && waterOpacity > 0.0) fogStopZ = max(fogStopZ,fogSeaZ);
  if (cover > 0.0) fogStopZ = max(fogStopZ,mix(max(landHit,waterZ),wavePoint.z,cover));
  vec2 fogUp = view.xy/view.z;
  vec3 fogAtSea = vec3(flatStart*grid+minPoint+fogUp*fogSeaZ,fogSeaZ);
  tone = layeredSeaFogTone(tone,fogAtSea,fogUp,fogStopZ-fogSeaZ);
  #elif SEA_FOG == 1
  if (submerged) tone = seaFogTone(tone,fogPoint);
  else if (cover > 0.0) tone = mix(tone,seaFogTone(tone,fogPoint),cover);
  #endif
  #endif
  color = vec4(tone/255.0,1.0);
}`;

type Frame = { width: number; height: number; origin: { x: number; y: number } };
export const COAST_BUFFER_SCALE = 2;

export function createCoastGpu(canvas: HTMLCanvasElement, onLost: () => void, erosion = false, interpolate = false) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('The coastline study requires WebGL 2.');

  function program(fragment: string, vertexSource = coastVertex) {
    const context = gl!;
    const result = context.createProgram();
    for (const [type, source] of [[context.VERTEX_SHADER, vertexSource], [context.FRAGMENT_SHADER, fragment]] as const) {
      const shader = context.createShader(type)!;
      context.shaderSource(shader, source);
      context.compileShader(shader);
      if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) {
        const error = context.getShaderInfoLog(shader);
        context.deleteShader(shader);
        context.deleteProgram(result);
        throw new Error(`Could not compile the coastline shader: ${error}`);
      }
      context.attachShader(result, shader);
      context.deleteShader(shader);
    }
    context.linkProgram(result);
    if (!context.getProgramParameter(result, context.LINK_STATUS)) {
      const error = context.getProgramInfoLog(result);
      context.deleteProgram(result);
      throw new Error(`Could not link the coastline shader: ${error}`);
    }
    return result;
  }

  const build = program(coastOccupancy);
  const landProgram = program(surface());
  const measure = erosion ? program(coastShoreDistance) : undefined;
  const clean = erosion ? program(coastOpenFragments) : undefined;
  const contour = interpolate ? program(contourField) : undefined;
  const terrain = interpolate ? program(reliefField) : undefined;
  const source = gl.createTexture();
  const mask = gl.createTexture();
  const outline = contour ? gl.createTexture() : mask;
  const heightMap = terrain ? gl.createTexture() : undefined;
  let meshProgram: WebGLProgram | undefined, meshMap: WebGLTexture | undefined;
  let bakedMesh = 0, meshTriangles = 0;
  let cliffProgram: WebGLProgram | undefined, cliffScratch: WebGLTexture | undefined, cliffDistance: WebGLTexture | undefined;
  let cliffDirty = true, cliffHasInland = false;
  let beachFrontage: WebGLTexture | undefined;
  let beachRange = 0;
  let frontage: ReturnType<typeof createBeachFrontage> | undefined;
  let surfTexture: WebGLTexture | undefined, surfSize: [number, number] | undefined;
  let surfAlt: WebGLTexture | undefined, surfRock: WebGLTexture | undefined;
  let surfMesh: WebGLBuffer | undefined, surfCount = 0, surfPass: WebGLProgram | undefined;
  let surfTarget: WebGLFramebuffer | undefined, surfHits: WebGLTexture | undefined, surfDepth: WebGLRenderbuffer | undefined;
  let surfWidth = 0, surfHeight = 0;
  let coastSamples: Uint8Array | undefined;
  let shoreGuides: ReturnType<typeof createShoreGuides> | undefined;
  type Launch = ReturnType<NonNullable<typeof shoreGuides>['launch']>;
  let launch: Launch | undefined, surfLaunch: Launch | undefined, guideLaunch: Launch | undefined;
  let guideCatch: typeof shoreGuides;
  let guideReach = -1, guideSpacing = -1;
  let guidePass: WebGLProgram | undefined, guideVao: WebGLVertexArrayObject | null = null;
  let catchBuffer: WebGLBuffer | null = null, launchBuffer: WebGLBuffer | null = null;
  let shelfProgram: WebGLProgram | undefined, shelfMap: WebGLTexture | undefined;
  let shelfViewProgram: WebGLProgram | undefined;
  let waterViewProgram: WebGLProgram | undefined;
  let mirrorProgram: WebGLProgram | undefined, mirrorTexture: WebGLTexture | undefined;
  let mirrorKey = '', mirrorBakes = 0;
  let mirrorWidth = 0, mirrorHeight = 0;
  const fogPrograms = new Map<number, WebGLProgram>();
  let rockTileProgram: WebGLProgram | undefined, rockTile: WebGLTexture | undefined;
  let rockTileKey = '', rockTileBakes = 0;
  let shelfDirty = true, cliffHasShelf = false;
  let shelfShapeKey = '';
  let shelfSamples: Uint8Array | undefined;
  let appliedReefGap: number | undefined;
  const raw = clean ? gl.createTexture() : mask;
  const core = clean ? gl.createTexture() : mask;
  const shore = measure ? gl.createTexture() : source;
  const shoreFramebuffer = measure ? gl.createFramebuffer() : undefined;
  const framebuffer = gl.createFramebuffer();
  const min = -32;
  const scale = COAST_BUFFER_SCALE;
  let worldWidth = 0, worldHeight = 0, tile = 4;
  let last: CoastSettings | undefined;
  let lastStrait: Strait | undefined;
  let islandSeed = 0, reliefKey = '';
  let reliefAxis: ReturnType<typeof chooseReliefAxis> | undefined;
  let fogGroup: ReturnType<typeof seaFogGroup> | undefined;
  let terrainBakes = 0;
  const lost = new AbortController();
  canvas.addEventListener('webglcontextlost', onLost, { signal: lost.signal });
  canvas.dataset.presentation = 'webgl2';
  canvas.dataset.terrainBakes = '0';

  function configureTexture(texture: WebGLTexture, filter: number) {
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    for (const name of [gl!.TEXTURE_MIN_FILTER, gl!.TEXTURE_MAG_FILTER]) gl!.texParameteri(gl!.TEXTURE_2D, name, filter);
    for (const name of [gl!.TEXTURE_WRAP_S, gl!.TEXTURE_WRAP_T]) gl!.texParameteri(gl!.TEXTURE_2D, name, gl!.CLAMP_TO_EDGE);
  }
  function setStrait(program: WebGLProgram, strait?: Strait) {
    gl!.uniform4f(gl!.getUniformLocation(program, 'straitFrame'),
      strait?.origin.x ?? 0, strait?.origin.y ?? 0, strait?.axis.x ?? 0, strait?.axis.y ?? 0);
    gl!.uniform2f(gl!.getUniformLocation(program, 'straitShape'), strait?.length ?? 0, strait?.bend ?? 0);
  }
  function bindInput(pass: WebGLProgram, unit: number, name: string, texture: WebGLTexture) {
    gl!.activeTexture(gl!.TEXTURE0 + unit);
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    gl!.uniform1i(gl!.getUniformLocation(pass, name), unit);
  }
  function bindSurf(pass: WebGLProgram, waves: WaveFrame) {
    const ctx = gl!;
    bindInput(pass, 7, 'surfField', surfTexture!);
    bindInput(pass, 8, 'surfAlt', surfAlt!);
    ctx.uniform2f(ctx.getUniformLocation(pass, 'surfTexel'), 1 / surfSize![0], 1 / surfSize![1]);
    ctx.uniform4f(ctx.getUniformLocation(pass, 'surfTuning'), waves.seconds, waves.reach, waves.foam / 100, waves.wet / 100);
  }
  function bindSurfaceView(pass: WebGLProgram, frame: Frame, camera: LandCamera, waterZ: number, view?: SeaFogFrame['view']) {
    const ctx = gl!;
    const uniform = (name: string) => ctx.getUniformLocation(pass, name);
    ctx.uniform3f(uniform('rasterView'), view?.x ?? 0, view?.y ?? 0, view?.stride ?? 1);
    ctx.uniform2f(uniform('resolution'), canvas.width, canvas.height);
    ctx.uniform2f(uniform('minPoint'), min, min);
    ctx.uniform2f(uniform('center'), camera.center.x, camera.center.y);
    ctx.uniform2f(uniform('origin'), frame.origin.x, frame.origin.y);
    ctx.uniform2f(uniform('rotation'), Math.cos(camera.yaw), Math.sin(camera.yaw));
    ctx.uniform1f(uniform('bufferScale'), scale);
    ctx.uniform1f(uniform('waterZ'), waterZ);
  }
  function drawGuides(draw: WebGLProgram, frame: Frame, camera: LandCamera, plan: boolean, waterZ: number,
    view?: SeaFogFrame['view']) {
    const ctx = gl!;
    const pass = guidePass ??= program(GUIDE_FRAGMENT, GUIDE_VERTEX);
    ctx.useProgram(pass);
    bindSurfaceView(pass, frame, camera, waterZ, view);
    ctx.uniform1i(ctx.getUniformLocation(pass, 'plan'), Number(plan));
    const ink = ctx.getUniformLocation(pass, 'ink');
    ctx.bindVertexArray(guideVao ??= ctx.createVertexArray());
    ctx.enableVertexAttribArray(0);
    ctx.vertexAttribDivisor(0, 1);
    for (const [buffer, length, color] of [
      [launchBuffer, launch!.lines.length, [0.33, 0.78, 1]],
      [catchBuffer, shoreGuides!.catches.length, [1, 0.83, 0.2]],
    ] as const) {
      ctx.uniform3fv(ink, color);
      ctx.bindBuffer(ctx.ARRAY_BUFFER, buffer);
      ctx.vertexAttribPointer(0, 4, ctx.FLOAT, false, 0, 0);
      ctx.drawArraysInstanced(ctx.TRIANGLE_STRIP, 0, 4, length / 4);
    }
    ctx.bindVertexArray(null);
    ctx.useProgram(draw);
  }
  function drawSurf(frame: Frame, camera: LandCamera, settings: CoastSettings, water: WaterPlaneFrame, waves: WaveFrame,
    relief: WebGLTexture, beachWidth: number, fog?: SeaFogFrame) {
    const ctx = gl!;
    const pass = surfPass ??= program(surfFragment, SURF_VERTEX);
    const width = canvas.width, height = canvas.height;
    surfTarget ??= ctx.createFramebuffer();
    surfHits ??= ctx.createTexture();
    surfDepth ??= ctx.createRenderbuffer();
    if (!surfTarget || !surfHits || !surfDepth) throw new Error('Could not allocate the wave surface.');
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, surfTarget);
    if (surfWidth !== width || surfHeight !== height) {
      configureTexture(surfHits, ctx.NEAREST);
      ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA8, width, height, 0, ctx.RGBA, ctx.UNSIGNED_BYTE, null);
      ctx.framebufferTexture2D(ctx.FRAMEBUFFER, ctx.COLOR_ATTACHMENT0, ctx.TEXTURE_2D, surfHits, 0);
      ctx.bindRenderbuffer(ctx.RENDERBUFFER, surfDepth);
      ctx.renderbufferStorage(ctx.RENDERBUFFER, ctx.DEPTH_COMPONENT16, width, height);
      ctx.framebufferRenderbuffer(ctx.FRAMEBUFFER, ctx.DEPTH_ATTACHMENT, ctx.RENDERBUFFER, surfDepth);
      if (ctx.checkFramebufferStatus(ctx.FRAMEBUFFER) !== ctx.FRAMEBUFFER_COMPLETE) throw new Error('Could not attach the wave surface.');
      surfWidth = width; surfHeight = height;
    }
    ctx.viewport(0, 0, width, height);
    ctx.clearBufferfv(ctx.COLOR, 0, surfClear);
    ctx.clearBufferfv(ctx.DEPTH, 0, farDepth);
    if (surfCount) {
      ctx.useProgram(pass);
      const uniform = (name: string) => ctx.getUniformLocation(pass, name);
      bindSurfaceView(pass, frame, camera, ISLAND_WATER_HEIGHT + water.height, fog?.view);
      ctx.uniform1f(uniform('grid'), settings.grid);
      ctx.uniform1f(uniform('beachWidth'), beachWidth);
      ctx.uniform1f(uniform('reliefHeight'), terrain ? settings.relief : 0);
      ctx.uniform1f(uniform('sandReach'), guideReach);
      ctx.uniform1f(uniform('beachRange'), beachRange);
      bindInput(pass, 0, 'land', outline);
      bindInput(pass, 1, 'reliefMap', relief);
      bindInput(pass, 2, 'cliffField', cliffDistance ?? shore);
      bindInput(pass, 6, 'beachFrontage', beachFrontage!);
      bindSurf(pass, waves);
      ctx.bindBuffer(ctx.ARRAY_BUFFER, surfMesh!);
      ctx.vertexAttribPointer(0, 2, ctx.FLOAT, false, 0, 0);
      ctx.enableVertexAttribArray(0);
      ctx.enable(ctx.DEPTH_TEST);
      ctx.drawArrays(ctx.TRIANGLES, 0, surfCount);
      ctx.disable(ctx.DEPTH_TEST);
      ctx.disableVertexAttribArray(0);
    }
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
    ctx.activeTexture(ctx.TEXTURE0);
  }
  function target(texture: WebGLTexture, w: number, h: number, format: 'R' | 'RG' | 'RGBA', allocate = true) {
    const ctx = gl!;
    ctx.bindTexture(ctx.TEXTURE_2D, texture);
    if (allocate) ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx[`${format}8`], w, h, 0, ctx[format === 'R' ? 'RED' : format], ctx.UNSIGNED_BYTE, null);
    ctx.framebufferTexture2D(ctx.FRAMEBUFFER, ctx.COLOR_ATTACHMENT0, ctx.TEXTURE_2D, texture, 0);
    if (ctx.checkFramebufferStatus(ctx.FRAMEBUFFER) !== ctx.FRAMEBUFFER_COMPLETE) throw new Error('Could not allocate a terrain edge field.');
    ctx.viewport(0, 0, w, h);
  }
  function bakeMirror(w: number, h: number, yaw: number, waterZ: number, relief: WebGLTexture,
    settings: CoastSettings, beachWidth: number) {
    const ctx = gl!;
    const key = `${terrainBakes}/${yaw}/${waterZ}/${settings.relief}/${beachWidth}`;
    if (mirrorKey === key) return;
    const pass = mirrorProgram ??= program(heightTrace+MIRROR_FRAGMENT);
    mirrorTexture ??= ctx.createTexture();
    if (!mirrorTexture) throw new Error('Could not allocate the island reflection.');
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, framebuffer);
    try {
      configureTexture(mirrorTexture, ctx.LINEAR);
      target(mirrorTexture, w, h, 'RG', w !== mirrorWidth || h !== mirrorHeight);
      mirrorWidth = w; mirrorHeight = h;
      ctx.useProgram(pass);
      const uniform = (name: string) => ctx.getUniformLocation(pass, name);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      ctx.uniform2f(uniform('mirrorRay'), -(c+s)/0.85, (s-c)/0.85);
      ctx.uniform1f(uniform('mirrorSea'), waterZ);
      ctx.uniform1f(uniform('grid'), settings.grid);
      ctx.uniform1f(uniform('reliefHeight'), settings.relief);
      ctx.uniform1f(uniform('beachWidth'), beachWidth);
      bindInput(pass, 0, 'land', outline);
      bindInput(pass, 1, 'reliefMap', relief);
      bindInput(pass, 2, 'cliffField', cliffDistance ?? shore);
      ctx.drawArrays(ctx.TRIANGLES, 0, 3);
    } finally {
      ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
      ctx.activeTexture(ctx.TEXTURE0);
    }
    mirrorKey = key;
    canvas.dataset.reflectionBakes = String(++mirrorBakes);
  }
  function updateRockTile(settings: Readonly<CliffSettings>) {
    const ctx = gl!;
    const key = cliffTileSignature(settings);
    if (key === rockTileKey) return;
    const pass = rockTileProgram ??= program(CLIFF_TILE_FRAGMENT);
    if (!rockTile) {
      const texture = ctx.createTexture();
      if (!texture) throw new Error('Could not allocate the cliff material tile.');
      rockTile = texture;
      ctx.bindTexture(ctx.TEXTURE_2D, texture);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.REPEAT);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.REPEAT);
    }
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, framebuffer);
    try {
      target(rockTile, CLIFF_TILE_RESOLUTION, CLIFF_TILE_RESOLUTION, 'RGBA');
      ctx.useProgram(pass);
      bindCliffUniforms(ctx, pass, settings);
      ctx.drawArrays(ctx.TRIANGLES, 0, 3);
    } finally {
      ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
    }
    rockTileKey = key;
    canvas.dataset.cliffTileBakes = String(++rockTileBakes);
  }
  function measureContour(field: WebGLTexture, scratch: WebGLTexture, distance: WebGLTexture, w: number, h: number,
    inland: boolean, shelves: boolean) {
    const ctx = gl!;
    const pass = cliffProgram ??= program(cliffDistancePass);
    ctx.useProgram(pass);
    ctx.uniform2f(ctx.getUniformLocation(pass, 'resolution'), w, h);
    ctx.uniform1i(ctx.getUniformLocation(pass, 'measureInland'), Number(inland));
    ctx.uniform1i(ctx.getUniformLocation(pass, 'measureSeabed'), Number(shelves));
    for (const [horizontal, input, output] of [[true, field, scratch], [false, scratch, distance]] as const) {
      target(output, w, h, horizontal || shelves ? 'RGBA' : 'RG');
      bindInput(pass, 0, 'field', input);
      ctx.uniform1i(ctx.getUniformLocation(pass, 'horizontal'), Number(horizontal));
      ctx.drawArrays(ctx.TRIANGLES, 0, 3);
    }
  }
  function bakeShelves(field: WebGLTexture, distance: WebGLTexture, output: WebGLTexture, w: number, h: number,
    coast: CoastSettings) {
    const ctx = gl!;
    const pass = shelfProgram ??= program(seabedField);
    target(output, w, h, 'RGBA');
    ctx.useProgram(pass);
    bindInput(pass, 2, 'distances', distance);
    bindInput(pass, 3, 'sourceShore', shore);
    bindInput(pass, 0, 'outline', field);
    ctx.uniform2f(ctx.getUniformLocation(pass, 'minPoint'), min, min);
    ctx.uniform2f(ctx.getUniformLocation(pass, 'edgeWarp'), coast.variation, coast.size);
    ctx.uniform1f(ctx.getUniformLocation(pass, 'sourceTile'), tile);
    ctx.uniform1f(ctx.getUniformLocation(pass, 'shelfWidth'), coast.shelfWidth);
    ctx.uniform1i(ctx.getUniformLocation(pass, 'shelfCount'), coast.shelfCount);
    ctx.uniform1f(ctx.getUniformLocation(pass, 'edgeBreakup'), coast.shelfBreakup / 50);
    ctx.uniform1f(ctx.getUniformLocation(pass, 'shelfFlow'), coast.shelfFlow / 100);
    ctx.uniform1f(ctx.getUniformLocation(pass, 'reefCoverage'), coast.reefCoverage / 100);
    ctx.uniform1ui(ctx.getUniformLocation(pass, 'shoreSeed'), coast.seed);
    ctx.uniform1ui(ctx.getUniformLocation(pass, 'islandSeed'), islandSeed >>> 0);
    ctx.drawArrays(ctx.TRIANGLES, 0, 3);
  }
  for (const [texture, filter] of [[source, gl.LINEAR], [mask, gl.NEAREST], [shore, gl.LINEAR],
    [raw, gl.NEAREST], [core, gl.NEAREST], [outline, contour ? gl.LINEAR : gl.NEAREST],
    [heightMap ?? shore, gl.LINEAR]] as const) {
    configureTexture(texture, filter);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mask, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.disable(gl.DITHER);
  return {
    upload(land: Uint8Array, width: number, height: number, tileSize: number, beachCells?: Iterable<number>, seed = 0) {
      const channels = measure ? 2 : 1;
      const padded = new Uint8Array((width + 2) * (height + 2) * channels);
      const cellOffset = (i: number) => ((Math.floor(i / width) + 1) * (width + 2) + i % width + 1) * channels;
      land.forEach((value, i) => { if (value) padded[cellOffset(i)] = 255; });
      const sandy = beachCells ? [...beachCells] : [];
      if (measure) for (const i of sandy) padded[cellOffset(i) + 1] = 255;
      if (terrain) {
        reliefAxis = chooseReliefAxis(land, width, height, tileSize, sandy);
      }
      worldWidth = width * tileSize;
      worldHeight = height * tileSize;
      tile = tileSize;
      islandSeed = seed;
      reliefKey = '';
      bakedMesh = 0;
      gl.bindTexture(gl.TEXTURE_2D, source);
      gl.texImage2D(gl.TEXTURE_2D, 0, measure ? gl.RG8 : gl.R8, width + 2, height + 2, 0,
        measure ? gl.RG : gl.RED, gl.UNSIGNED_BYTE, padded);
      if (measure && shoreFramebuffer) {
        gl.bindTexture(gl.TEXTURE_2D, shore);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, width + 2, height + 2, 0, gl.RG, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shoreFramebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shore, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Could not allocate the GPU shore-distance field.');
        gl.viewport(0, 0, width + 2, height + 2);
        gl.useProgram(measure);
        gl.bindTexture(gl.TEXTURE_2D, source);
        gl.uniform1f(gl.getUniformLocation(measure, 'tile'), tile);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      canvas.dataset.sourceUploads = String(Number(canvas.dataset.sourceUploads ?? 0) + 1);
      last = undefined;
      cliffDirty = true;
    },
    render(frame: Frame, camera: LandCamera, plan: boolean, settings: CoastSettings, groundColor: GroundColorRgb, sun?: SunSettings, showShelf = false,
      strait?: Strait, ditherEnabled = true, rock?: Readonly<CliffSettings>, seabed = DEFAULT_SEABED_SETTINGS,
      beachMaterial: Readonly<BeachSettings> = DEFAULT_BEACH_SETTINGS, water?: WaterPlaneFrame, fog?: SeaFogFrame, waves?: WaveFrame) {
      if (gl.isContextLost()) return;
      const fogView = fog?.view;
      let terrainBaked = false;
      const { grid, variation, size, seed, lobe, reach, channel, coverage, beach } = settings;
      const width = Math.ceil((worldWidth - 2 * min) / grid);
      const height = Math.ceil((worldHeight - 2 * min) / grid);
      if (!last || grid !== last.grid || variation !== last.variation || size !== last.size || seed !== last.seed
        || lobe !== last.lobe || reach !== last.reach || channel !== last.channel || coverage !== last.coverage || beach !== last.beach
        || strait !== lastStrait) {
        if (grid !== last?.grid) {
          for (const texture of new Set([mask, raw, core, outline])) {
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, width, height, 0, gl.RG, gl.UNSIGNED_BYTE, null);
          }
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, clean && channel > 0 ? raw : mask, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Could not allocate the coastline grid on the GPU.');
        gl.useProgram(build);
        gl.viewport(0, 0, width, height);
        gl.bindTexture(gl.TEXTURE_2D, source);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, shore);
        gl.uniform1i(gl.getUniformLocation(build, 'shore'), 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform1f(gl.getUniformLocation(build, 'tile'), tile);
        gl.uniform1f(gl.getUniformLocation(build, 'grid'), grid);
        gl.uniform1f(gl.getUniformLocation(build, 'variation'), variation);
        gl.uniform1f(gl.getUniformLocation(build, 'feature'), size);
        gl.uniform1ui(gl.getUniformLocation(build, 'seed'), seed);
        gl.uniform1f(gl.getUniformLocation(build, 'coverage'), coverage / 100);
        gl.uniform1f(gl.getUniformLocation(build, 'lobeSize'), lobe);
        gl.uniform1f(gl.getUniformLocation(build, 'reach'), reach);
        gl.uniform1f(gl.getUniformLocation(build, 'channel'), erosion ? channel : 0);
        gl.uniform1f(gl.getUniformLocation(build, 'beachProtection'), erosion ? beach / 100 : 0);
        gl.uniform2f(gl.getUniformLocation(build, 'minPoint'), min, min);
        setStrait(build, strait);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (clean && channel > 0) {
          // Remove unroundable slivers with an opening on fragments only, leaving mainland untouched.
          gl.useProgram(clean);
          gl.uniform1f(gl.getUniformLocation(clean, 'grid'), grid);
          gl.uniform1i(gl.getUniformLocation(clean, 'core'), 1);
          gl.bindTexture(gl.TEXTURE_2D, raw);
          for (const shrink of [true, false]) {
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shrink ? core : mask, 0);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, shrink ? raw : core);
            gl.activeTexture(gl.TEXTURE0);
            gl.uniform1i(gl.getUniformLocation(clean, 'shrink'), Number(shrink));
            gl.drawArrays(gl.TRIANGLES, 0, 3);
          }
        }
        if (contour) {
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, outline, 0);
          gl.useProgram(contour);
          gl.bindTexture(gl.TEXTURE_2D, mask);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          const samples = new Uint8Array(width * height * 4);
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, samples);
          if (waves) { coastSamples = samples; surfSize = undefined; shoreGuides = undefined; }
          fogGroup = seaFogGroup(samples, width, height, grid, min);
          beachFrontage ??= gl.createTexture();
          configureTexture(beachFrontage, gl.LINEAR);
          frontage = createBeachFrontage(samples, width, height, grid);
          beachRange = frontage.range;
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, frontage.pixels);
        }
        last = { ...settings };
        lastStrait = strait;
        cliffDirty = true;
        shelfDirty = true;
        terrainBaked = true;
      }
      const wantSurf = Boolean(waves?.show && !plan && water?.plane && water.opacity > 0);
      const sandReach = beachMaterial.reach / 100;
      if (waves && (wantSurf || waves.guides) && coastSamples && frontage) {
        if (!shoreGuides || guideReach !== sandReach) {
          shoreGuides = createShoreGuides(coastSamples, width, height, grid, frontage, sandReach);
          guideReach = sandReach;
          launch = undefined;
          canvas.dataset.guideBakes = String(Number(canvas.dataset.guideBakes ?? 0) + 1);
        }
        if (!launch || guideSpacing !== waves.spacing) {
          launch = shoreGuides.launch(waves.spacing);
          guideSpacing = waves.spacing;
        }
      }
      if (wantSurf && shoreGuides && launch && surfLaunch !== launch) {
        const field = bakeShoreWaveField(shoreGuides.shore, width * grid, height * grid, islandSeed, launch.paths);
        canvas.dataset.surfLaunches = String(launch.paths.length);
        surfTexture ??= gl.createTexture();
        surfAlt ??= gl.createTexture();
        surfRock ??= gl.createTexture();
        surfMesh ??= gl.createBuffer();
        if (!surfTexture || !surfAlt || !surfRock || !surfMesh) throw new Error('Could not allocate the shoreline wave strips.');
        for (const [texture, pixels] of [[surfTexture, field.first], [surfAlt, field.second]] as const) {
          configureTexture(texture, gl.NEAREST);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, field.width, field.height, 0, gl.RGBA, gl.FLOAT, pixels);
        }
        configureTexture(surfRock, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, field.width, field.height, 0, gl.RG, gl.UNSIGNED_BYTE, field.rock);
        gl.bindBuffer(gl.ARRAY_BUFFER, surfMesh);
        gl.bufferData(gl.ARRAY_BUFFER, field.vertices, gl.STATIC_DRAW);
        surfCount = field.vertices.length / 2;
        surfLaunch = launch;
        surfSize = [field.width, field.height];
        canvas.dataset.surfBakes = String(Number(canvas.dataset.surfBakes ?? 0) + 1);
        canvas.dataset.surfTriangles = String(surfCount / 3);
      }
      if (terrain && heightMap && reliefAxis && (settings.relief > 0 || settings.mesh > 0)) {
        const key = `${variation}/${size}/${seed}/${settings.spread}/${settings.pixel}/${settings.heightScale}`;
        const w = Math.ceil((worldWidth-2*min)/2), h = Math.ceil((worldHeight-2*min)/2);
        if (key !== reliefKey) {
          if (!reliefKey) {
            gl.bindTexture(gl.TEXTURE_2D, heightMap);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          }
          gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, heightMap, 0);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Could not allocate the GPU relief field.');
          gl.viewport(0, 0, w, h);
          gl.useProgram(terrain);
          gl.bindTexture(gl.TEXTURE_2D, shore);
          gl.uniform2f(gl.getUniformLocation(terrain, 'minPoint'), min, min);
          gl.uniform2f(gl.getUniformLocation(terrain, 'lowShore'), reliefAxis.low.x, reliefAxis.low.y);
          gl.uniform2f(gl.getUniformLocation(terrain, 'riseGradient'), reliefAxis.gradient.x, reliefAxis.gradient.y);
          gl.uniform1f(gl.getUniformLocation(terrain, 'tile'), tile);
          gl.uniform1f(gl.getUniformLocation(terrain, 'variation'), variation);
          gl.uniform1f(gl.getUniformLocation(terrain, 'feature'), size);
          gl.uniform1f(gl.getUniformLocation(terrain, 'spread'), settings.spread / 100);
          gl.uniform1f(gl.getUniformLocation(terrain, 'heightScale'), settings.heightScale);
          gl.uniform1f(gl.getUniformLocation(terrain, 'pixelStyle'), settings.pixel / 100);
          gl.uniform1ui(gl.getUniformLocation(terrain, 'shoreSeed'), seed);
          gl.uniform1ui(gl.getUniformLocation(terrain, 'islandSeed'), islandSeed >>> 0);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          reliefKey = key;
          bakedMesh = 0;
          terrainBaked = true;
        }
        const step = reliefMeshSteps[settings.mesh];
        if (step > 0 && step !== bakedMesh) {
          meshProgram ??= program(reliefMeshFragment, reliefMeshVertex);
          if (!meshMap) {
            meshMap = gl.createTexture();
            configureTexture(meshMap, gl.LINEAR);
          }
          gl.bindTexture(gl.TEXTURE_2D, meshMap);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, w, h, 0, gl.RG, gl.UNSIGNED_BYTE, null);
          gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, meshMap, 0);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Could not allocate the GPU relief mesh.');
          gl.viewport(0, 0, w, h);
          gl.useProgram(meshProgram);
          gl.bindTexture(gl.TEXTURE_2D, heightMap);
          const { columns, rows, triangles } = reliefMeshLayout(w * 2, h * 2, step);
          gl.uniform2i(gl.getUniformLocation(meshProgram, 'cells'), columns, rows);
          gl.uniform1ui(gl.getUniformLocation(meshProgram, 'islandSeed'), islandSeed >>> 0);
          gl.drawArrays(gl.TRIANGLES, 0, triangles * 3);
          bakedMesh = step;
          meshTriangles = triangles;
          terrainBaked = true;
        }
      }
      const meshActive = Boolean(settings.mesh && meshMap && bakedMesh);
      const cliffActive = interpolate && !plan && settings.taper + settings.ledge > 0;
      const beachActive = interpolate && !plan && settings.beachWidth > 0;
      const measureInland = interpolate && !plan;
      const shelfActive = interpolate && showShelf;
      const shelfWidth = Math.ceil(worldWidth - 2*min), shelfHeight = Math.ceil(worldHeight - 2*min);
      if ((cliffActive || measureInland || shelfActive) &&
          (cliffDirty || (measureInland && !cliffHasInland) || (shelfActive && !cliffHasShelf))) {
        if (!cliffScratch || !cliffDistance) {
          cliffScratch = gl.createTexture();
          cliffDistance = gl.createTexture();
          configureTexture(cliffScratch, gl.NEAREST);
          configureTexture(cliffDistance, gl.LINEAR);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        measureContour(outline, cliffScratch, cliffDistance, shelfWidth, shelfHeight, measureInland, shelfActive);
        cliffDirty = false;
        cliffHasInland = measureInland;
        cliffHasShelf = shelfActive;
        terrainBaked = true;
      }
      const nextShelfShape = `${settings.shelfWidth}/${settings.shelfBreakup}/${settings.shelfCount}/${settings.shelfFlow}/${settings.reefCoverage}`;
      if (shelfActive && (shelfDirty || shelfShapeKey !== nextShelfShape) && cliffDistance) {
        if (!shelfMap) {
          shelfMap = gl.createTexture();
          configureTexture(shelfMap, gl.NEAREST);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        bakeShelves(outline, cliffDistance, shelfMap, shelfWidth, shelfHeight, settings);
        const bytes = shelfWidth * shelfHeight * 4;
        if (shelfSamples?.length !== bytes) shelfSamples = new Uint8Array(bytes);
        gl.readPixels(0, 0, shelfWidth, shelfHeight, gl.RGBA, gl.UNSIGNED_BYTE, shelfSamples);
        shelfDirty = false;
        shelfShapeKey = nextShelfShape;
        appliedReefGap = undefined;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (shelfActive && shelfMap && shelfSamples && appliedReefGap !== settings.reefGap) {
        const cleanedShelf = cleanSeabed(shelfSamples, shelfWidth, shelfHeight, settings.reefGap);
        gl.bindTexture(gl.TEXTURE_2D, shelfMap);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, shelfWidth, shelfHeight, 0, gl.RED, gl.UNSIGNED_BYTE, cleanedShelf);
        appliedReefGap = settings.reefGap;
        terrainBaked = true;
      }
      if (terrainBaked) canvas.dataset.terrainBakes = String(++terrainBakes);
      if (rock?.mode === 'tile' && !plan) updateRockTile(rock);
      const widthInPixels = fogView?.width ?? frame.width * scale;
      const heightInPixels = fogView?.height ?? frame.height * scale;
      if (canvas.width !== widthInPixels) canvas.width = widthInPixels;
      if (canvas.height !== heightInPixels) canvas.height = heightInPixels;
      const relief = meshActive ? meshMap! : heightMap && reliefKey ? heightMap : shore;
      const wetView = !plan && water?.plane && water.opacity > 0 ? water : undefined;
      const reflect = wetView?.islandReflection ?? 0;
      if (reflect && wetView) bakeMirror(shelfWidth,shelfHeight,camera.yaw,ISLAND_WATER_HEIGHT+wetView.height,
        relief,settings,beachActive ? settings.beachWidth : 0);
      const drawWaves = wantSurf && surfSize && water ? waves : undefined;
      if (drawWaves && water) drawSurf(frame, camera, settings, water, drawWaves, relief, beachActive ? settings.beachWidth : 0, fog);
      const fogKey = fog ? fog.pass * 2 + Number(shelfActive) : 0;
      let fogProgram = fogPrograms.get(fogKey);
      if (fog && !fogProgram) {
        fogProgram = program(surface(shelfActive, true, fog.pass));
        fogPrograms.set(fogKey, fogProgram);
      }
      const draw = fogProgram ?? (shelfActive ? (shelfViewProgram ??= program(surface(true)))
        : water ? (waterViewProgram ??= program(surface(false, true))) : landProgram);
      gl.useProgram(draw);
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (fog && fogGroup) {
        const { x, y, height, stride } = fog.view;
        gl.uniform4f(gl.getUniformLocation(draw, 'fogView'), x, y, height, stride);
        gl.uniform4f(gl.getUniformLocation(draw, 'fogGroup'), ...fogGroup);
        gl.uniform1ui(gl.getUniformLocation(draw, 'fogSeed'), islandSeed >>> 0);
        if (fog.pass === 2) {
          const { haze, reach, mist } = fog.tuning;
          gl.uniform3f(gl.getUniformLocation(draw, 'fogTuning'), haze / 100, mist / 100, (reach - 50) * 0.004);
        }
      }
      bindInput(draw, 0, 'land', outline);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, relief);
      gl.uniform1i(gl.getUniformLocation(draw, 'reliefMap'), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, cliffDistance ?? shore);
      gl.uniform1i(gl.getUniformLocation(draw, 'cliffField'), 2);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, shore);
      gl.uniform1i(gl.getUniformLocation(draw, 'cliffShore'), 3);
      if (shelfActive) {
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, shelfMap ?? shore);
        gl.uniform1i(gl.getUniformLocation(draw, 'seabedMap'), 4);
        gl.uniform1f(gl.getUniformLocation(draw, 'shelfDepth'), settings.shelfDepth);
        gl.uniform1i(gl.getUniformLocation(draw, 'shelfCount'), settings.shelfCount);
        gl.uniform1i(gl.getUniformLocation(draw, 'showReefs'), Number(settings.reefCoverage > 0));
        gl.uniform3fv(gl.getUniformLocation(draw, 'seabedPalette[0]'), seabed.colors.flatMap(groundColorRgb));
        gl.uniform1f(gl.getUniformLocation(draw, 'seabedRiserShade'), seabed.riserShade / 100);
        gl.uniform1f(gl.getUniformLocation(draw, 'seabedDither'), seabed.dither / 100);
      }
      if (water) bindWaterPlane(gl, draw, water, groundColorRgb(seabed.colors[0]), islandSeed, (sun ?? DEFAULT_SUN).skyFill);
      else if (shelfActive) for (const name of ['waterPlane', 'cloudShadows', 'cloudReflections']) {
        gl.uniform1i(gl.getUniformLocation(draw, name), 0);
      }
      if (reflect && mirrorTexture) bindInput(draw, 10, 'islandMirror', mirrorTexture);
      gl.uniform3f(gl.getUniformLocation(draw, 'waterOptics'), reflect / 100,
        wetView && shelfActive && wetView.opacity < 100 ? wetView.refraction / 100 : 0,waves?.seconds ?? 0);
      bindInput(draw, 5, 'u_rock_tile', rockTile ?? shore);
      bindInput(draw, 6, 'beachFrontage', beachFrontage ?? shore);
      gl.uniform1f(gl.getUniformLocation(draw, 'sandReach'), beachFrontage && !plan ? beachMaterial.reach / 100 : 0);
      gl.uniform1f(gl.getUniformLocation(draw, 'beachRange'), beachRange);
      gl.uniform1i(gl.getUniformLocation(draw, 'surfEnabled'), Number(Boolean(drawWaves)));
      if (drawWaves) {
        bindSurf(draw, drawWaves);
        bindInput(draw, 9, 'surfHitMap', surfHits!);
        bindInput(draw, 11, 'surfRock', surfRock!);
      }
      gl.uniform3fv(gl.getUniformLocation(draw, 'beachPalette[0]'), beachMaterial.colors.flatMap(groundColorRgb));
      gl.uniform1i(gl.getUniformLocation(draw, 'rockMaterialEnabled'), Number(Boolean(rock)));
      if (rock) bindCliffUniforms(gl, draw, rock);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(gl.getUniformLocation(draw, 'cliffTaper'), cliffActive ? settings.taper : 0);
      gl.uniform1f(gl.getUniformLocation(draw, 'cliffLedge'), cliffActive ? settings.ledge : 0);
      gl.uniform1f(gl.getUniformLocation(draw, 'beachWidth'), beachActive ? settings.beachWidth : 0);
      gl.uniform2f(gl.getUniformLocation(draw, 'edgeWarp'), variation, size);
      gl.uniform1ui(gl.getUniformLocation(draw, 'shoreSeed'), seed);
      gl.uniform1f(gl.getUniformLocation(draw, 'sourceTile'), tile);
      gl.uniform1f(gl.getUniformLocation(draw, 'reliefHeight'), terrain ? settings.relief : 0);
      const pixelStyle = interpolate ? settings.pixel / 100 : 0;
      gl.uniform1f(gl.getUniformLocation(draw, 'pixelStyle'), pixelStyle);
      gl.uniform1f(gl.getUniformLocation(draw, 'ditherStrength'), ditherEnabled ? pixelStyle : 0);
      gl.uniform1f(gl.getUniformLocation(draw, 'grid'), grid);
      gl.uniform1f(gl.getUniformLocation(draw, 'bufferScale'), scale);
      gl.uniform2f(gl.getUniformLocation(draw, 'minPoint'), min, min);
      gl.uniform2f(gl.getUniformLocation(draw, 'frameSize'), frame.width, frame.height);
      gl.uniform2f(gl.getUniformLocation(draw, 'origin'), frame.origin.x, frame.origin.y);
      gl.uniform2f(gl.getUniformLocation(draw, 'center'), camera.center.x, camera.center.y);
      gl.uniform2f(gl.getUniformLocation(draw, 'rotation'), Math.cos(camera.yaw), Math.sin(camera.yaw));
      gl.uniform1i(gl.getUniformLocation(draw, 'plan'), Number(plan));
      gl.uniform3f(gl.getUniformLocation(draw, 'groundColor'), ...groundColor);
      gl.uniform1i(gl.getUniformLocation(draw, 'useContour'), Number(interpolate));
      gl.uniform1i(gl.getUniformLocation(draw, 'useSun'), Number(Boolean(sun)));
      const { intensity, skyFill } = sun ?? DEFAULT_SUN;
      const { direction, directColor } = sunLighting(sun ?? DEFAULT_SUN);
      gl.uniform3f(gl.getUniformLocation(draw, 'sunDirection'), direction.x, direction.y, direction.z);
      gl.uniform3f(gl.getUniformLocation(draw, 'sunDirect'), directColor[0] * intensity, directColor[1] * intensity, directColor[2] * intensity);
      gl.uniform3f(gl.getUniformLocation(draw, 'sunSky'), SUN_SKY_COLOR[0] * skyFill, SUN_SKY_COLOR[1] * skyFill, SUN_SKY_COLOR[2] * skyFill);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (waves?.guides && shoreGuides?.count && launch) {
        if (guideCatch !== shoreGuides) {
          guideCatch = shoreGuides;
          catchBuffer ??= gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, catchBuffer);
          gl.bufferData(gl.ARRAY_BUFFER, shoreGuides.catches, gl.STATIC_DRAW);
        }
        if (guideLaunch !== launch) {
          guideLaunch = launch;
          launchBuffer ??= gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, launchBuffer);
          gl.bufferData(gl.ARRAY_BUFFER, launch.lines, gl.STATIC_DRAW);
        }
        drawGuides(draw, frame, camera, plan, ISLAND_WATER_HEIGHT + (water?.height ?? 0), fogView);
      }
      canvas.dataset.projection = plan ? 'plan' : 'oblique';
      canvas.dataset.seaFogPass = String(fog?.pass ?? 0);
      canvas.dataset.gridUnit = String(grid);
      canvas.dataset.reliefTriangles = meshActive ? String(meshTriangles) : '0';
    },
    destroy() {
      lost.abort();
      gl.deleteProgram(build);
      gl.deleteProgram(landProgram);
      gl.deleteTexture(source);
      gl.deleteTexture(mask);
      gl.deleteFramebuffer(framebuffer);
      if (contour) {
        gl.deleteProgram(contour);
        gl.deleteTexture(outline);
      }
      if (terrain && heightMap) {
        gl.deleteProgram(terrain);
        gl.deleteTexture(heightMap);
      }
      if (meshProgram) gl.deleteProgram(meshProgram);
      if (meshMap) gl.deleteTexture(meshMap);
      if (cliffProgram) gl.deleteProgram(cliffProgram);
      if (cliffScratch) gl.deleteTexture(cliffScratch);
      if (cliffDistance) gl.deleteTexture(cliffDistance);
      if (beachFrontage) gl.deleteTexture(beachFrontage);
      if (surfTexture) gl.deleteTexture(surfTexture);
      if (surfAlt) gl.deleteTexture(surfAlt);
      if (surfRock) gl.deleteTexture(surfRock);
      if (surfMesh) gl.deleteBuffer(surfMesh);
      if (surfPass) gl.deleteProgram(surfPass);
      if (surfTarget) gl.deleteFramebuffer(surfTarget);
      if (surfHits) gl.deleteTexture(surfHits);
      if (surfDepth) gl.deleteRenderbuffer(surfDepth);
      if (guidePass) gl.deleteProgram(guidePass);
      gl.deleteVertexArray(guideVao);
      gl.deleteBuffer(catchBuffer);
      gl.deleteBuffer(launchBuffer);
      if (mirrorProgram) gl.deleteProgram(mirrorProgram);
      if (mirrorTexture) gl.deleteTexture(mirrorTexture);
      if (shelfProgram) gl.deleteProgram(shelfProgram);
      if (shelfViewProgram) gl.deleteProgram(shelfViewProgram);
      if (waterViewProgram) gl.deleteProgram(waterViewProgram);
      for (const pass of fogPrograms.values()) gl.deleteProgram(pass);
      if (shelfMap) gl.deleteTexture(shelfMap);
      if (rockTileProgram) gl.deleteProgram(rockTileProgram);
      if (rockTile) gl.deleteTexture(rockTile);
      if (clean) {
        gl.deleteProgram(clean);
        gl.deleteTexture(raw);
        gl.deleteTexture(core);
      }
      if (measure && shoreFramebuffer) {
        gl.deleteProgram(measure);
        gl.deleteTexture(shore);
        gl.deleteFramebuffer(shoreFramebuffer);
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
