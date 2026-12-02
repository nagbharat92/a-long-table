import type { LandCamera } from '../world-family/core/landform-study';
import type { CoastSettings } from './coast-settings';
import { contourField, contourSurface } from './coast-contour';
import { cliffDistancePass, cliffSurface } from './coast-cliffs';
import { beachSurface } from './coast-beaches';
import { seabedField, seabedSurface, shelfDepthProfile } from './coast-seabed';
import { cleanSeabed } from './seabed-cleanup';
import { straitField, type Strait } from './coast-strait';
import { coastNoise, reliefField, reliefSurface } from './coast-relief';
import { chooseReliefAxis } from './relief-axis';
import { reliefMeshFragment, reliefMeshLayout, reliefMeshSteps, reliefMeshVertex } from './relief-mesh';
import { DEFAULT_SUN, SUN_SKY_COLOR, sunLighting, type SunSettings } from '../world-family/render/island-sun';
import { bakeBenchFootprints, placeBenches, SECOND_BENCH_RISE, type BenchSettings } from '../benches-study/terrain';
import { benchInsetField, benchOutlineField, benchSurface } from '../benches-study/edge-gpu';

const vertex = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const shoreDistance = `#version 300 es
precision highp float;
uniform sampler2D source;
uniform float tile;
out vec4 color;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), size = textureSize(source,0);
  float nearest = 32.0, nearestBeach = 32.0;
  bool land = texelFetch(source,at,0).r > 0.5;
  // Measure to the nearest opposite cell's edge, capped at 32 world units.
  for (int y=-8; y<=8; y++) for (int x=-8; x<=8; x++) {
    ivec2 q = at+ivec2(x,y);
    if (any(lessThan(q,ivec2(0))) || any(greaterThanEqual(q,size))) continue;
    vec2 cell = texelFetch(source,q,0).rg;
    bool opposite = (cell.r > 0.5) != land, beach = cell.g > 0.5;
    if (!opposite && !beach) continue;
    float d = length(max(abs(vec2(x,y))-0.5,0.0))*tile;
    if (opposite) nearest = min(nearest,d);
    if (beach) nearestBeach = min(nearestBeach,d);
  }
  color = vec4(0.5+(land ? -nearest : nearest)/64.0,nearestBeach/32.0,0.0,1.0);
}`;

const occupancy = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D source, shore;
uniform float tile, grid, variation, feature, lobeSize, reach, channel, coverage, beachProtection;
uniform uint seed;
uniform vec2 minPoint;
out vec4 color;

${coastNoise}
${straitField}
vec2 uvAt(vec2 p) {
  return (p/tile+1.0)/vec2(textureSize(source,0));
}
float distanceToShore(vec2 p) {
  return (texture(shore,uvAt(p)).r-0.5)*64.0;
}
float breakup(vec2 p, float land) {
  float d = distanceToShore(p);
  if (d < -8.0 || d >= reach) return land;
  vec2 grad = vec2(distanceToShore(p+vec2(3,0))-distanceToShore(p-vec2(3,0)),
                   distanceToShore(p+vec2(0,3))-distanceToShore(p-vec2(0,3)));
  vec2 along = p-d*grad/max(length(grad),1.0);
  // Carry beach influence across the proposed shore in the same warped space as the land mask.
  float beachDistance = texture(shore,uvAt(along)).g*32.0;
  float beach = beachProtection*(1.0-smoothstep(2.0,20.0,beachDistance));
  // Sample along the shore so a gentle retreat connects to open water instead of punching inland holes.
  float patchSignal = noise(along/56.0,seed+407u);
  float cluster = smoothstep(-0.1,0.45,patchSignal);
  float inlet = smoothstep(0.0,0.65,noise(along/22.0,seed+149u));
  float retreat = cluster*inlet*min(6.0,reach*0.28)*(1.0-beach);
  if (land > 0.0) return float(retreat < 1.0 || d <= -retreat);
  float eligibility = smoothstep(-0.1,0.45,patchSignal + (coverage-0.5)*1.5);
  if (d < max(channel,grid) || eligibility < 0.12) return 0.0;

  // One fixed noise landscape controls the lobe centers. Size changes its contour, not its coordinates.
  float peak = noise(p/25.0,seed+281u)+0.21*noise(p/11.0,seed+193u);
  float center = mix(max(channel,grid),reach,0.44);
  float halfDepth = min(center-max(channel,grid),reach-center);
  if (halfDepth <= 0.0) return 0.0;
  float across = (d-center)/halfDepth;
  float cap = mix(0.60,0.08,(lobeSize-8.0)/18.0);
  // Above the original cutoff, relax the penalty only in quieter patches.
  float patchPenalty = min((1.0-cluster)*0.55, mix(0.55,0.15,max(0.0,coverage*2.0-1.0)));
  float beachPenalty = beach*(1.0-smoothstep(10.0,28.0,d))*1.15;
  float shape = peak - cap - across*across*0.76 - patchPenalty - beachPenalty;
  return shape > 0.0 ? 0.5 : 0.0;
}
void main() {
  vec2 p = warpCoast(minPoint+gl_FragCoord.xy*grid,variation,feature,seed);
  // The source has a one-cell water border. The same field is sampled at every resolution.
  vec2 sourceCell = texture(source,uvAt(p)).rg;
  float land = step(0.5,sourceCell.r);
  float sand = smoothstep(0.15,0.75,sourceCell.g);
  if (straitShape.x > 0.0) {
    float clearance = straitClearance(p);
    if (clearance < 5.0) {
      color = vec4(clearance < 0.0 ? 0.0 : land,sand,0.0,1.0);
      return;
    }
  }
  if (channel > 0.0) land = breakup(p,land);
  color = vec4(land,sand,0.0,1.0);
}`;

const openFragments = `#version 300 es
precision highp float;
uniform sampler2D raw, core;
uniform float grid;
uniform bool shrink;
out vec4 color;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), size = textureSize(raw,0);
  vec4 surface = texelFetch(raw,at,0);
  float land = surface.r;
  bool mainland = land > 0.75;
  bool fragment = land > 0.25 && !mainland;
  if (fragment) {
    float r = max(grid,2.5);
    int radius = int(floor(r/grid));
    bool keep = shrink;
    for (int y=-radius; y<=radius && keep==shrink; y++) for (int x=-radius; x<=radius && keep==shrink; x++) {
      if (length(vec2(x,y))*grid > r) continue;
      ivec2 q = at+ivec2(x,y);
      bool inside = all(greaterThanEqual(q,ivec2(0))) && all(lessThan(q,size));
      float sampleLand = inside ? (shrink ? texelFetch(raw,q,0).r : texelFetch(core,q,0).r) : 0.0;
      if (shrink) keep = sampleLand > 0.25 && sampleLand < 0.75;
      else keep = sampleLand > 0.4;
    }
    fragment = keep;
  }
  // Close pinholes in the mainland only; never bridge the offshore channel.
  if (grid <= 2.0 && !mainland && land < 0.25) {
    ivec2 dx = ivec2(1,0), dy = ivec2(0,1);
    if (all(greaterThan(at,ivec2(0))) && all(lessThan(at,size-1))) {
      mainland = texelFetch(raw,at-dx,0).r > 0.75 && texelFetch(raw,at+dx,0).r > 0.75
        && texelFetch(raw,at-dy,0).r > 0.75 && texelFetch(raw,at+dy,0).r > 0.75;
    }
  }
  float result = shrink ? float(fragment)*0.5 : float(mainland || fragment);
  color = vec4(result,surface.g,0.0,1.0);
}`;

const surface = (seabed = false, benches = false) => `#version 300 es
#define SEABED ${Number(seabed)}
#define BENCHES ${Number(benches)}
precision highp float;
precision highp int;
uniform sampler2D land, reliefMap, cliffField, cliffShore;
#if BENCHES
uniform sampler2D benchOutline, upperBenchOutline, benchDistance, upperBenchDistance, benchShelves, upperBenchShelves;
uniform vec2 benchRise, benchCliff;
uniform float benchHeightVariation;
uniform float benchShelfDepth;
uniform int benchShelfCount;
uniform bool benchReefs;
#endif
#if SEABED
uniform sampler2D seabedMap;
#endif
uniform float grid, bufferScale, reliefHeight, pixelStyle;
uniform float cliffTaper, cliffLedge, sourceTile, beachWidth;
uniform vec2 edgeWarp;
uniform uint shoreSeed;
uniform vec2 minPoint, frameSize, origin, center, rotation;
uniform vec3 sunDirection, sunDirect, sunSky;
uniform bool plan, showShore, useContour, useSun;
out vec4 color;

${contourSurface}
${beachSurface}
${reliefSurface}
${coastNoise}
${cliffSurface}
${seabed || benches ? shelfDepthProfile : ''}
${benches ? benchSurface : ''}
${seabed ? seabedSurface : ''}

vec3 pixelTone(vec3 tone, vec2 point) {
  const int bayer[16] = int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);
  ivec2 texel = ivec2(floor(point)) & ivec2(3);
  float threshold = (float(bayer[texel.y*4+texel.x])+0.5)/16.0;
  float level = dot(tone,vec3(0.2126,0.7152,0.0722))/12.0;
  float coverage = smoothstep(0.24,0.76,fract(level));
  float delta = (floor(level)+step(threshold,coverage)-level)*12.0;
  return tone+pixelStyle*delta;
}

vec3 sunlit(vec3 tone, vec3 normal) {
  vec3 srgb = tone/255.0;
  vec3 linear = mix(pow((srgb+0.055)/1.055,vec3(2.4)),srgb/12.92,lessThanEqual(srgb,vec3(0.04045)));
  vec3 light = sunDirect*max(0.0,dot(normal,sunDirection)) + sunSky*(0.8+0.2*max(0.0,normal.z));
  linear = clamp(linear*light,0.0,1.0);
  return 255.0*mix(1.055*pow(linear,vec3(1.0/2.4))-0.055,12.92*linear,lessThanEqual(linear,vec3(0.0031308)));
}

vec3 cliffTone(vec3 normal) {
  return useSun ? sunlit(vec3(192,190,186),normal) : vec3(134.0-38.0*dot(normal,vec3(0.6,0.8,-0.65)));
}
#if BENCHES
vec3 benchTone(vec2 flatStart, vec2 ray, float height, vec3 normal, bool wall, float shade) {
  vec3 tone = wall ? cliffTone(normal) + (shade-208.0)*0.45 : vec3(shade,shade,shade-4.0);
  if (!wall) {
    if (useSun) tone = sunlit(tone,normalize(vec3(normal.xy*1.7,normal.z)));
    else {
      vec3 light = normalize(vec3(-0.65,-0.85,0.8));
      tone += 52.0*(dot(normalize(vec3(normal.xy*5.0,normal.z)),light)-light.z);
    }
  }
  vec2 world = (flatStart-ray*height)*grid+minPoint;
  return pixelStyle == 0.0 ? tone : pixelTone(tone,wall ? vec2(dot(world,vec2(0.75,0.66)),height) : world);
}

void drawBench(sampler2D outline, sampler2D distanceField, sampler2D shelves,
               vec2 start, vec2 ray, float base, float rise, inout float landHit, inout vec3 tone) {
  vec3 normal;
  float floorZ = max(-4.0,landHit);
  float hit = benchHit(outline,start,ray,base+rise,floorZ,normal);
  if (hit > floorZ) {
    floorZ = landHit = hit;
    tone = benchTone(start,ray,hit,normal,normal.z == 0.0,208.0);
  }
  if (benchCliff.x+benchCliff.y > 0.0) {
    hit = benchCliffHit(outline,distanceField,start,ray,base,rise,floorZ,normal);
    if (hit > floorZ) {
      floorZ = landHit = hit;
      tone = benchTone(start,ray,hit,normal,true,208.0);
    }
  }
  if (benchShelfDepth > 0.0) {
    float shade;
    bool wall;
    hit = benchShelfHit(shelves,outline,start,ray,base,rise,floorZ,normal,shade,wall);
    if (hit > floorZ) {
      landHit = hit;
      tone = benchTone(start,ray,hit,normal,wall,shade);
    }
  }
}
#endif

bool solid(ivec2 cell) {
  if (any(lessThan(cell,ivec2(0))) || any(greaterThanEqual(cell,textureSize(land,0)))) return false;
  return texelFetch(land,cell,0).r > 0.5;
}
vec2 unrotate(vec2 p) {
  return vec2(rotation.x*p.x + rotation.y*p.y, -rotation.y*p.x + rotation.x*p.y);
}
void main() {
  vec2 screen = vec2(gl_FragCoord.x,frameSize.y*bufferScale-gl_FragCoord.y)/bufferScale-origin;
  vec2 flatPoint = plan ? screen : vec2(screen.y+0.5*screen.x,screen.y-0.5*screen.x)/0.85;
  vec2 start = (center+unrotate(flatPoint-center)-minPoint)/grid;
  vec2 ray = unrotate(vec2(-1.0/0.85))/grid;
  ray = mix(ray,vec2(1e-7),lessThan(abs(ray),vec2(1e-7)));
  bool hasElevation = reliefHeight > 0.0 || beachWidth > 0.0;
  vec2 flatStart = start;
  float z = hasElevation && !plan ? topElevation(start,ray) : 0.0;
  start -= ray*z;
  ivec2 cell = ivec2(floor(start));
  vec3 tone = vec3(0.0);
  #if SEABED
  float landHit = shelfFloor();
  #else
  float landHit = -4.0;
  #endif
  vec2 info = vec2(0.0);
  if (useContour) {
    vec2 p = start-0.5;
    vec4 f = coastCorners(ivec2(floor(p)));
    info = vec2(coastValue(f,fract(p),flipDiagonal(f))+0.5,texture(land,start/vec2(textureSize(land,0))).g);
  } else if (all(greaterThanEqual(cell,ivec2(0))) && all(lessThan(cell,textureSize(land,0)))) {
    info = texelFetch(land,cell,0).rg;
  }
  if (info.r > 0.5) {
    landHit = z;
    tone = vec3(208,208,204);
    if (showShore) tone = mix(tone,vec3(222,189,121),info.g);
    vec2 grade = hasElevation ? reliefGrade(start) : vec2(0.0);
    if (useSun) tone = sunlit(tone,normalize(vec3(-grade*1.7,1.0)));
    else if (hasElevation) {
      vec3 light = normalize(vec3(-0.65,-0.85,0.8));
      tone += 52.0*(dot(normalize(vec3(-grade*5.0,1.0)),light)-light.z);
    }
    if (pixelStyle > 0.0) tone = pixelTone(tone,start*grid+minPoint);
  } else if (!plan) {
    if (useContour) {
        float hit = coastHit(start-0.5,ray,4.0+z);
        vec3 face;
        float profiled = cliffTaper+cliffLedge > 0.0
          ? profiledCliffHit(start,ray,z,hit < 0.0 ? 4.0+z : hit,face) : -1.0;
        if (profiled >= 0.0) hit = profiled;
        if (hit >= 0.0) {
          landHit = z-hit;
          vec3 normal = profiled >= 0.0 ? face : vec3(coastNormal(start-0.5+ray*hit),0.0);
          tone = cliffTone(normal);
          if (pixelStyle > 0.0) {
            vec2 wall = (start+ray*hit)*grid+minPoint;
            tone = pixelTone(tone,vec2(dot(wall,vec2(0.75,0.66)),z-hit));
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
            tone = shade < -0.25 ? vec3(172,172,168) : shade > 0.25 ? vec3(96,96,94) : vec3(132,132,129);
            break;
          }
        }
    }
  }
  #if BENCHES
    drawBench(benchOutline,benchDistance,benchShelves,flatStart,ray,0.0,benchRise.x,landHit,tone);
    if (benchRise.y > 0.0) {
      drawBench(upperBenchOutline,upperBenchDistance,upperBenchShelves,flatStart,ray,benchRise.x,benchRise.y,landHit,tone);
    }
  #endif
  #if SEABED
  if (plan ? info.r <= 0.5 : landHit < beachWaterline) {
    int level = 0;
    float riserShade = 0.0;
    float surfaceZ = beachWaterline;
    if (plan) level = shelfLevel(flatStart);
    else surfaceZ = shelfHit(flatStart,ray,landHit,level,riserShade);
    if (level != 0) {
      float topTone = level == reefLevel ? 125.0 : 179.0-36.0*float(level-1)/float(max(1,shelfCount-1));
      tone = vec3(topTone-riserShade);
      if (pixelStyle > 0.0) tone = pixelTone(tone,(flatStart-ray*surfaceZ)*grid+minPoint);
    }
  }
  #endif
  color = vec4(tone/255.0,1.0);
}`;

type Frame = { width: number; height: number; origin: { x: number; y: number } };

export function createCoastGpu(canvas: HTMLCanvasElement, onLost: () => void, erosion = false, interpolate = false) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('The coastline study requires WebGL 2.');

  function program(fragment: string, vertexSource = vertex) {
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

  const build = program(occupancy);
  const landProgram = program(surface());
  const measure = erosion ? program(shoreDistance) : undefined;
  const clean = erosion ? program(openFragments) : undefined;
  const contour = interpolate ? program(contourField) : undefined;
  const terrain = interpolate ? program(reliefField) : undefined;
  const source = gl.createTexture();
  const mask = gl.createTexture();
  const outline = contour ? gl.createTexture() : mask;
  const heightMap = terrain ? gl.createTexture() : undefined;
  let benchDraft: WebGLTexture | undefined, benchMask: WebGLTexture | undefined;
  let benchScratch: WebGLTexture | undefined, benchInsetMask: WebGLTexture | undefined;
  let benchOutlineProgram: WebGLProgram | undefined, benchInsetProgram: WebGLProgram | undefined;
  let benchViewProgram: WebGLProgram | undefined, benchAndShelfViewProgram: WebGLProgram | undefined;
  const benchOutlines: WebGLTexture[] = [], benchDistances: WebGLTexture[] = [], benchShelfMaps: WebGLTexture[] = [];
  let benchDraftKey = '', benchBakeKey = '';
  let meshProgram: WebGLProgram | undefined, meshMap: WebGLTexture | undefined;
  let bakedMesh = 0, meshTriangles = 0;
  let cliffProgram: WebGLProgram | undefined, cliffScratch: WebGLTexture | undefined, cliffDistance: WebGLTexture | undefined;
  let cliffDirty = true, cliffHasInland = false;
  let shelfProgram: WebGLProgram | undefined, shelfMap: WebGLTexture | undefined;
  let shelfViewProgram: WebGLProgram | undefined;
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
  const scale = 2;
  let worldWidth = 0, worldHeight = 0, tile = 4;
  let last: CoastSettings | undefined;
  let lastStrait: Strait | undefined;
  let islandSeed = 0, reliefKey = '';
  let reliefAxis: ReturnType<typeof chooseReliefAxis> | undefined;
  let benchSource: { land: Uint8Array; width: number; height: number; beaches: number[] } | undefined;
  let benchPlan: { key: string; strait?: Strait; plan: ReturnType<typeof placeBenches> } | undefined;
  const lost = new AbortController();
  canvas.addEventListener('webglcontextlost', onLost, { signal: lost.signal });
  canvas.dataset.presentation = 'webgl2';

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
  function target(texture: WebGLTexture, w: number, h: number, format: 'R' | 'RG' | 'RGBA') {
    const ctx = gl!;
    ctx.bindTexture(ctx.TEXTURE_2D, texture);
    ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx[`${format}8`], w, h, 0, ctx[format === 'R' ? 'RED' : format], ctx.UNSIGNED_BYTE, null);
    ctx.framebufferTexture2D(ctx.FRAMEBUFFER, ctx.COLOR_ATTACHMENT0, ctx.TEXTURE_2D, texture, 0);
    if (ctx.checkFramebufferStatus(ctx.FRAMEBUFFER) !== ctx.FRAMEBUFFER_COMPLETE) throw new Error('Could not allocate a terrain edge field.');
    ctx.viewport(0, 0, w, h);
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
    coast: CoastSettings, shelves: Pick<CoastSettings, 'shelfWidth' | 'shelfBreakup' | 'shelfCount' | 'shelfFlow' | 'reefCoverage'>,
    inland: boolean) {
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
    ctx.uniform1f(ctx.getUniformLocation(pass, 'shelfWidth'), shelves.shelfWidth);
    ctx.uniform1i(ctx.getUniformLocation(pass, 'shelfCount'), shelves.shelfCount);
    ctx.uniform1f(ctx.getUniformLocation(pass, 'edgeBreakup'), shelves.shelfBreakup / 50);
    ctx.uniform1f(ctx.getUniformLocation(pass, 'shelfFlow'), shelves.shelfFlow / 100);
    ctx.uniform1f(ctx.getUniformLocation(pass, 'reefCoverage'), shelves.reefCoverage / 100);
    ctx.uniform1ui(ctx.getUniformLocation(pass, 'shoreSeed'), coast.seed);
    ctx.uniform1ui(ctx.getUniformLocation(pass, 'islandSeed'), islandSeed >>> 0);
    ctx.uniform1i(ctx.getUniformLocation(pass, 'inlandShelf'), Number(inland));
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
        benchSource = { land, width, height, beaches: sandy };
        benchPlan = undefined;
        benchDraftKey = benchBakeKey = '';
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
    render(frame: Frame, camera: LandCamera, plan: boolean, settings: CoastSettings, showShore: boolean, sun?: SunSettings, showShelf = false,
      strait?: Strait, benches?: BenchSettings) {
      if (gl.isContextLost()) return;
      const { grid, variation, size, seed, lobe, reach, channel, coverage, beach } = settings;
      if (benches && benchSource && reliefAxis) {
        const key = `${benches.limit}/${benches.share}/${benches.breakup}/${benches.scale}`;
        const { land, width, height, beaches } = benchSource;
        if (key !== benchPlan?.key || strait !== benchPlan?.strait) {
          benchPlan = { key, strait, plan: placeBenches(land, width, height, tile, beaches, islandSeed, reliefAxis, benches, strait) };
          benchDraftKey = benchBakeKey = '';
        }
        canvas.dataset.benchCount = String(benchPlan.plan.cuts.length);
        if (benchPlan.plan.cuts.length && benchDraftKey !== key) {
          const columns = worldWidth - 2 * min, rows = worldHeight - 2 * min;
          const field = bakeBenchFootprints(benchPlan.plan, land, width, height, tile, beaches, min, columns, rows);
          benchDraft ??= gl.createTexture();
          configureTexture(benchDraft, gl.LINEAR);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, columns, rows, 0, gl.RGB, gl.UNSIGNED_BYTE, field);
          benchDraftKey = key;
        }
      }
      const tiers = benches ? benchPlan?.plan.cuts.length ?? 0 : 0;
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
        }
        last = { ...settings };
        lastStrait = strait;
        cliffDirty = true;
        shelfDirty = true;
        benchBakeKey = '';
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
        }
      }
      const meshActive = Boolean(settings.mesh && meshMap && bakedMesh);
      const cliffActive = interpolate && !plan && settings.taper + settings.ledge > 0;
      const beachActive = interpolate && !plan && settings.beachWidth > 0;
      const shelfActive = interpolate && showShelf;
      const shelfWidth = Math.ceil(worldWidth - 2*min), shelfHeight = Math.ceil(worldHeight - 2*min);
      const benchCliffActive = Boolean(benches && benches.taper + benches.ledge > 0);
      const benchShelfActive = Boolean(benches && benches.shelfDepth > 0);
      if (benches && tiers && !plan && benchDraft && contour) {
        const key = [benches.inset, benchCliffActive, benchShelfActive, benches.shelfWidth, benches.shelfCount,
          benches.shelfFlow, benches.shelfBreakup, benches.reefCoverage, benches.reefGap].join('/');
        if (key !== benchBakeKey) {
          benchMask ??= gl.createTexture();
          benchOutlineProgram ??= program(benchOutlineField);
          configureTexture(benchMask, gl.NEAREST);
          gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
          const w = shelfWidth, h = shelfHeight;
          for (let tier = 0; tier < tiers; tier++) {
            const benchOutline = benchOutlines[tier] ??= gl.createTexture();
            configureTexture(benchOutline, gl.LINEAR);
            target(benchMask, w, h, 'RG');
            const cut = benchOutlineProgram;
            gl.useProgram(cut);
            bindInput(cut, 1, 'coast', outline);
            bindInput(cut, 2, 'sourceShore', shore);
            bindInput(cut, 3, 'lowerBench', tier > 0 ? benchOutlines[0] : shore);
            bindInput(cut, 0, 'draft', benchDraft);
            gl.uniform2f(gl.getUniformLocation(cut, 'minPoint'), min, min);
            gl.uniform2f(gl.getUniformLocation(cut, 'edgeWarp'), variation, size);
            gl.uniform2f(gl.getUniformLocation(cut, 'cutWarp'), benches.breakup * 0.10, benches.scale);
            gl.uniform1f(gl.getUniformLocation(cut, 'tile'), tile);
            gl.uniform1f(gl.getUniformLocation(cut, 'coastGrid'), grid);
            gl.uniform1f(gl.getUniformLocation(cut, 'channel'), channel);
            gl.uniform1ui(gl.getUniformLocation(cut, 'shoreSeed'), seed);
            gl.uniform1i(gl.getUniformLocation(cut, 'tier'), tier);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            let capMask = benchMask;
            const needsDistance = benches.inset > 0 || benchCliffActive || benchShelfActive;
            if (needsDistance) {
              benchScratch ??= gl.createTexture();
              benchDistances[tier] ??= gl.createTexture();
              configureTexture(benchScratch, gl.NEAREST);
              configureTexture(benchDistances[tier], gl.LINEAR);
            }
            if (benches.inset > 0) {
              const distance = benchDistances[tier];
              measureContour(benchMask, benchScratch!, distance, w, h, true, false);
              const shrink = benchInsetProgram ??= program(benchInsetField);
              capMask = benchInsetMask ??= gl.createTexture();
              configureTexture(capMask, gl.NEAREST);
              target(capMask, w, h, 'RG');
              gl.useProgram(shrink);
              bindInput(shrink, 0, 'mask', benchMask);
              bindInput(shrink, 1, 'distances', distance);
              gl.uniform1f(gl.getUniformLocation(shrink, 'inset'), benches.inset);
              gl.uniform1ui(gl.getUniformLocation(shrink, 'insetSeed'), islandSeed + 1061 + tier);
              gl.drawArrays(gl.TRIANGLES, 0, 3);
            }
            target(benchOutline, w, h, 'RG');
            gl.useProgram(contour);
            bindInput(contour, 0, 'mask', capMask);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            if (!benchCliffActive && !benchShelfActive) continue;
            const distance = benchDistances[tier];
            measureContour(benchOutline, benchScratch!, distance, w, h, false, benchShelfActive);
            if (benchShelfActive) {
              const shelves = benchShelfMaps[tier] ??= gl.createTexture();
              configureTexture(shelves, gl.NEAREST);
              bakeShelves(benchOutline, distance, shelves, w, h, settings, benches, true);
              const samples = new Uint8Array(w * h * 4);
              gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, samples);
              gl.bindTexture(gl.TEXTURE_2D, shelves);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, cleanSeabed(samples, w, h, benches.reefGap));
            }
          }
          benchBakeKey = key;
        }
      }
      if ((cliffActive || beachActive || shelfActive) &&
          (cliffDirty || (beachActive && !cliffHasInland) || (shelfActive && !cliffHasShelf))) {
        if (!cliffScratch || !cliffDistance) {
          cliffScratch = gl.createTexture();
          cliffDistance = gl.createTexture();
          configureTexture(cliffScratch, gl.NEAREST);
          configureTexture(cliffDistance, gl.LINEAR);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        measureContour(outline, cliffScratch, cliffDistance, shelfWidth, shelfHeight, beachActive, shelfActive);
        cliffDirty = false;
        cliffHasInland = beachActive;
        cliffHasShelf = shelfActive;
      }
      const nextShelfShape = `${settings.shelfWidth}/${settings.shelfBreakup}/${settings.shelfCount}/${settings.shelfFlow}/${settings.reefCoverage}`;
      if (shelfActive && (shelfDirty || shelfShapeKey !== nextShelfShape) && cliffDistance) {
        if (!shelfMap) {
          shelfMap = gl.createTexture();
          configureTexture(shelfMap, gl.NEAREST);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        bakeShelves(outline, cliffDistance, shelfMap, shelfWidth, shelfHeight, settings, settings, false);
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
      }
      if (canvas.width !== frame.width * scale) canvas.width = frame.width * scale;
      if (canvas.height !== frame.height * scale) canvas.height = frame.height * scale;
      const drawBenches = Boolean(benches && tiers && !plan);
      const draw = drawBenches
        ? (shelfActive ? (benchAndShelfViewProgram ??= program(surface(true, true))) : (benchViewProgram ??= program(surface(false, true))))
        : (shelfActive ? (shelfViewProgram ??= program(surface(true))) : landProgram);
      gl.useProgram(draw);
      gl.viewport(0, 0, canvas.width, canvas.height);
      bindInput(draw, 0, 'land', outline);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, meshActive ? meshMap! : heightMap && reliefKey ? heightMap : shore);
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
      }
      if (drawBenches && benches) {
        bindInput(draw, 5, 'benchOutline', benchOutlines[0]);
        bindInput(draw, 6, 'upperBenchOutline', benchOutlines[1] ?? shore);
        bindInput(draw, 7, 'benchDistance', benchDistances[0] ?? shore);
        bindInput(draw, 8, 'upperBenchDistance', benchDistances[1] ?? shore);
        bindInput(draw, 9, 'benchShelves', benchShelfMaps[0] ?? shore);
        bindInput(draw, 10, 'upperBenchShelves', benchShelfMaps[1] ?? shore);
        gl.uniform2f(gl.getUniformLocation(draw, 'benchRise'), benches.rise, tiers > 1 ? benches.rise * SECOND_BENCH_RISE : 0);
        gl.uniform1f(gl.getUniformLocation(draw, 'benchHeightVariation'), benches.heightVariation);
        gl.uniform2f(gl.getUniformLocation(draw, 'benchCliff'), benches.taper, benches.ledge);
        gl.uniform1f(gl.getUniformLocation(draw, 'benchShelfDepth'), benches.shelfDepth);
        gl.uniform1i(gl.getUniformLocation(draw, 'benchShelfCount'), benches.shelfCount);
        gl.uniform1i(gl.getUniformLocation(draw, 'benchReefs'), Number(benches.reefCoverage > 0));
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(gl.getUniformLocation(draw, 'cliffTaper'), cliffActive ? settings.taper : 0);
      gl.uniform1f(gl.getUniformLocation(draw, 'cliffLedge'), cliffActive ? settings.ledge : 0);
      gl.uniform1f(gl.getUniformLocation(draw, 'beachWidth'), beachActive ? settings.beachWidth : 0);
      gl.uniform2f(gl.getUniformLocation(draw, 'edgeWarp'), variation, size);
      gl.uniform1ui(gl.getUniformLocation(draw, 'shoreSeed'), seed);
      gl.uniform1f(gl.getUniformLocation(draw, 'sourceTile'), tile);
      gl.uniform1f(gl.getUniformLocation(draw, 'reliefHeight'), terrain ? settings.relief : 0);
      gl.uniform1f(gl.getUniformLocation(draw, 'pixelStyle'), interpolate ? settings.pixel / 100 : 0);
      gl.uniform1f(gl.getUniformLocation(draw, 'grid'), grid);
      gl.uniform1f(gl.getUniformLocation(draw, 'bufferScale'), scale);
      gl.uniform2f(gl.getUniformLocation(draw, 'minPoint'), min, min);
      gl.uniform2f(gl.getUniformLocation(draw, 'frameSize'), frame.width, frame.height);
      gl.uniform2f(gl.getUniformLocation(draw, 'origin'), frame.origin.x, frame.origin.y);
      gl.uniform2f(gl.getUniformLocation(draw, 'center'), camera.center.x, camera.center.y);
      gl.uniform2f(gl.getUniformLocation(draw, 'rotation'), Math.cos(camera.yaw), Math.sin(camera.yaw));
      gl.uniform1i(gl.getUniformLocation(draw, 'plan'), Number(plan));
      gl.uniform1i(gl.getUniformLocation(draw, 'showShore'), Number(showShore));
      gl.uniform1i(gl.getUniformLocation(draw, 'useContour'), Number(interpolate));
      gl.uniform1i(gl.getUniformLocation(draw, 'useSun'), Number(Boolean(sun)));
      const { intensity, skyFill } = sun ?? DEFAULT_SUN;
      const { direction, directColor } = sunLighting(sun ?? DEFAULT_SUN);
      gl.uniform3f(gl.getUniformLocation(draw, 'sunDirection'), direction.x, direction.y, direction.z);
      gl.uniform3f(gl.getUniformLocation(draw, 'sunDirect'), directColor[0] * intensity, directColor[1] * intensity, directColor[2] * intensity);
      gl.uniform3f(gl.getUniformLocation(draw, 'sunSky'), SUN_SKY_COLOR[0] * skyFill, SUN_SKY_COLOR[1] * skyFill, SUN_SKY_COLOR[2] * skyFill);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.dataset.projection = plan ? 'plan' : 'oblique';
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
      for (const texture of [benchDraft, benchMask, benchScratch, benchInsetMask, ...benchOutlines, ...benchDistances, ...benchShelfMaps]) {
        if (texture) gl.deleteTexture(texture);
      }
      if (benchOutlineProgram) gl.deleteProgram(benchOutlineProgram);
      if (benchInsetProgram) gl.deleteProgram(benchInsetProgram);
      if (benchViewProgram) gl.deleteProgram(benchViewProgram);
      if (benchAndShelfViewProgram) gl.deleteProgram(benchAndShelfViewProgram);
      if (cliffProgram) gl.deleteProgram(cliffProgram);
      if (cliffScratch) gl.deleteTexture(cliffScratch);
      if (cliffDistance) gl.deleteTexture(cliffDistance);
      if (shelfProgram) gl.deleteProgram(shelfProgram);
      if (shelfViewProgram) gl.deleteProgram(shelfViewProgram);
      if (shelfMap) gl.deleteTexture(shelfMap);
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
