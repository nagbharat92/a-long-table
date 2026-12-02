import { CLIFF_FIELDS, CLIFF_LAYER_RANGES, CLIFF_MULTIPLY_COLOR, MAX_CLIFF_BANDS, cliffBands, type CliffSettings } from './cliff-settings';
import { CLIFF_PALETTE } from './palettes';
import { groundColorRgb } from './settings';

export const CLIFF_TILE_RESOLUTION = 256;

const fieldKeys = CLIFF_FIELDS.map(([key]) => key);
type FieldKey = (typeof fieldKeys)[number];
const tileKeys = [
  'patternSeed', 'scale', 'stretch', 'warp', 'fractures', 'crackWidth', 'erosion', 'detail',
] as const satisfies readonly FieldKey[];
const uniformNames = [
  ...fieldKeys.map(key => `u_rock_${key}`), 'u_rock_mode',
  'u_rock_layerColors[0]', 'u_rock_bandBounds[0]', 'u_rock_bandCount', 'u_rock_layerProfile', 'u_rock_bandNoise',
];
const locations = new WeakMap<WebGLProgram, (WebGLUniformLocation | null)[]>();
const referenceBase = groundColorRgb(CLIFF_PALETTE[3]);
const multiplyGLSL = groundColorRgb(CLIFF_MULTIPLY_COLOR).map(value => `${value}.0`).join(',');

export function cliffTileSignature(settings: Readonly<CliffSettings>): string {
  return tileKeys.map(key => settings[key]).join(':');
}

/** Binds settings to the current program; the caller owns the tile sampler and texture. */
export function bindCliffUniforms(gl: WebGL2RenderingContext, program: WebGLProgram, settings: Readonly<CliffSettings>): void {
  let uniforms = locations.get(program);
  if (!uniforms) {
    uniforms = uniformNames.map(name => gl.getUniformLocation(program, name));
    locations.set(program, uniforms);
  }
  fieldKeys.forEach((key, index) => {
    const location = uniforms[index];
    if (location != null) gl.uniform1f(location, settings[key]);
  });
  const mode = uniforms[fieldKeys.length];
  if (mode != null) gl.uniform1f(mode, Number(settings.mode === 'tile'));
  if (settings.mode === 'layers') {
    const [colors, bounds, count, profile, noise] = uniforms.slice(fieldKeys.length + 1);
    const { layers } = settings;
    const bands = cliffBands(layers);
    const base = groundColorRgb(layers.baseColor);
    if (colors != null) gl.uniform3fv(colors, [...base, ...bands.flatMap(({ color }) =>
      groundColorRgb(color).map((value, i) => base[i] + (value - referenceBase[i]) * layers.contrast / 100))]);
    if (bounds != null && bands.length) gl.uniform2fv(bounds, bands.flatMap(band => band.bounds));
    if (count != null) gl.uniform1i(count, bands.length);
    if (profile != null) gl.uniform4f(profile, layers.seed % 256, Math.floor(layers.seed / 256),
      layers.darkeningHeight, layers.darkeningOpacity / 100);
    if (noise != null) gl.uniform1f(noise, layers.bandNoise / 100);
  }
}

const uniformGLSL = (keys: readonly FieldKey[]) => keys.map(key => `uniform float u_rock_${key};`).join('\n');
const paletteGLSL = CLIFF_PALETTE.map(hex => {
  const rgb = Number.parseInt(hex.slice(1), 16);
  return `vec3(${rgb >> 16}.0,${(rgb >> 8) & 255}.0,${rgb & 255}.0)`;
}).join(',');

const fieldGLSL = `
float rockHash(vec3 p) {
  return fract(sin(dot(p,vec3(127.1,311.7,74.7))+u_rock_patternSeed*0.1237)*43758.5453);
}
vec3 rockRandom(vec3 p) {
  return vec3(rockHash(p),rockHash(p+19.19),rockHash(p+47.47));
}
float rockJoint(float a, float b) {
  return smoothstep(0.12,0.6,rockHash(vec3(min(a,b)*31.0,max(a,b)*31.0,7.0)));
}
// R: relief, G: fracture, B: stone identity/grain, A: worn edge.
vec4 rockChannels(float edge, float identity, float grain, float joint) {
  float crack=(1.0-smoothstep(u_rock_crackWidth*0.3,u_rock_crackWidth,edge))*joint;
  float worn=(1.0-smoothstep(u_rock_crackWidth,u_rock_crackWidth+0.22,edge))*joint;
  float relief=0.66-u_rock_fractures*crack*0.35-u_rock_erosion*worn*0.08
    +(grain-0.5)*u_rock_detail*0.02+(identity-0.5)*0.045;
  return vec4(clamp(relief,0.0,1.0),crack,mix(identity,grain,0.3),worn);
}`;

/** Appended after sunlit(); positions, depth below the crest and wall drop are in world units. */
export const CLIFF_SURFACE_GLSL = `
${uniformGLSL(fieldKeys)}
uniform float u_rock_mode;
uniform sampler2D u_rock_tile;
uniform vec3 u_rock_layerColors[${MAX_CLIFF_BANDS + 1}];
uniform vec2 u_rock_bandBounds[${MAX_CLIFF_BANDS}];
uniform int u_rock_bandCount;
uniform vec4 u_rock_layerProfile;
uniform float u_rock_bandNoise;
${fieldGLSL}
float rockNoise(vec3 p) {
  vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(rockHash(i),rockHash(i+vec3(1,0,0)),f.x),
                 mix(rockHash(i+vec3(0,1,0)),rockHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(rockHash(i+vec3(0,0,1)),rockHash(i+vec3(1,0,1)),f.x),
                 mix(rockHash(i+vec3(0,1,1)),rockHash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
vec4 rockVolume(vec3 p) {
  p/=u_rock_scale;
  p.z/=u_rock_stretch;
  if (u_rock_warp>0.0) {
    p+=u_rock_warp*vec3(rockNoise(p*0.47+13.0),rockNoise(p*0.47+29.0),rockNoise(p*0.47+53.0));
  }
  vec3 cell=floor(p), f=fract(p);
  float first=10.0, second=10.0, identity=0.0, neighbor=0.0;
  vec3 faceOffset=vec3(0.0), faceLean=vec3(0.0);
  for (int z=-1;z<=1;z++) for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++) {
    vec3 n=vec3(x,y,z), random=rockRandom(cell+n), r=n+0.2+0.6*random-f;
    float d=dot(r,r);
    if (d<first) {
      second=first; neighbor=identity; first=d; identity=random.x;
      faceOffset=r; faceLean=(random-0.5)*0.12;
    } else if (d<second) { second=d; neighbor=random.x; }
  }
  vec4 field=rockChannels(sqrt(second)-sqrt(first),identity,rockNoise(p*9.0),rockJoint(identity,neighbor));
  field.r+=dot(faceOffset,faceLean);
  return field;
}
vec4 rockField(vec3 p, vec3 weights) {
  if (u_rock_mode<0.5) return rockVolume(p);
  p/=u_rock_tileSize;
  // The wall hit is a divergent ray branch; implicit texture gradients are undefined here.
  return textureLod(u_rock_tile,p.yz,0.0)*weights.x
    +textureLod(u_rock_tile,p.xz,0.0)*weights.y
    +textureLod(u_rock_tile,p.xy,0.0)*weights.z;
}
const vec3 rockPalette[5]=vec3[5](${paletteGLSL});
vec3 rockWarmth() {
  vec3 warmth=rockPalette[2]-rockPalette[1];
  return warmth-dot(warmth,vec3(0.2126,0.7152,0.0722));
}
vec3 rockAlbedo(float tone) {
  float at=clamp(tone,0.0,1.0)*4.0;
  int i=min(int(at),3);
  return mix(rockPalette[i],rockPalette[i+1],at-float(i))+u_rock_warmth*rockWarmth()*1.25;
}
float layerHash(vec2 p) {
  return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);
}
float layerNoise(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.0-2.0*f);
  return 2.0*mix(mix(layerHash(i),layerHash(i+vec2(1,0)),f.x),
                 mix(layerHash(i+vec2(0,1)),layerHash(i+vec2(1,1)),f.x),f.y)-1.0;
}
vec3 wetRockTone(vec3 stone, float heightFromEdge, float strength) {
  float opacity = strength * (1.0 - smoothstep(-0.09,0.09,heightFromEdge));
  return stone * mix(vec3(1.0), vec3(${multiplyGLSL})/255.0, opacity);
}
vec3 volumeWaterline(vec3 stone, vec2 world, float heightFromWater) {
  if (u_rock_waterlineOpacity <= 0.0) return stone;
  float height = u_rock_waterlineHeight;
  float ceiling = height < 0.0 ? 0.0 : ${CLIFF_LAYER_RANGES.darkeningHeight[1].toFixed(1)};
  float rise = min(2.4,min(height-(${CLIFF_LAYER_RANGES.darkeningHeight[0].toFixed(1)}),ceiling-height));
  float edge = height;
  if (u_rock_waterlineDistortion > 0.0 && rise > 0.0) {
    vec2 seed = vec2(mod(u_rock_patternSeed,256.0),floor(u_rock_patternSeed/256.0));
    float swell = 0.5 + 0.5*mix(layerNoise(world/10.0+seed+83.0),layerNoise(world/5.0+seed+117.0),0.22);
    // Lift the wet edge without cutting dry gaps down to the sea.
    edge += rise * (u_rock_waterlineDistortion/100.0) * clamp(swell,0.0,1.0);
  }
  return wetRockTone(stone,heightFromWater-edge-0.09,u_rock_waterlineOpacity/100.0);
}
vec3 layeredCliffTone(vec2 world, float strataHeight, float heightFromWater, vec3 normal) {
  vec2 seed = u_rock_layerProfile.xy*vec2(0.73,0.91);
  float heightVariation = 0.65*layerNoise(world/24.0+seed);
  float coverage = 1.0;
  if (u_rock_bandNoise > 0.0) {
    heightVariation += u_rock_bandNoise*(1.9*layerNoise(world/11.0+seed+17.0)
      +0.55*layerNoise(world/4.5+seed+41.0));
    float cut = layerNoise(world/8.0+seed+67.0);
    coverage -= u_rock_bandNoise*smoothstep(-0.02,0.58,cut);
  }
  float bandHeight = strataHeight - heightVariation;
  vec3 stone = u_rock_layerColors[0];
  for (int i=0; i<u_rock_bandCount; i++) {
    vec2 band = u_rock_bandBounds[i];
    if (bandHeight >= band.x && bandHeight < band.y) {
      stone = mix(stone,u_rock_layerColors[i+1],coverage);
      break;
    }
  }
  stone = clamp(stone + u_rock_warmth*rockWarmth()*1.25, 0.0, 255.0);
  // Follow the strata without shifting the water-level setting or either end of the slider.
  float height = u_rock_layerProfile.z;
  float travel = min(height-(${CLIFF_LAYER_RANGES.darkeningHeight[0].toFixed(1)}),
    ${CLIFF_LAYER_RANGES.darkeningHeight[1].toFixed(1)}-height);
  float limit = max(0.0,min(travel,0.75*abs(height)));
  float edge = height + clamp(heightVariation,-limit,limit);
  return sunlit(wetRockTone(stone,heightFromWater-edge,u_rock_layerProfile.w),normal);
}
vec3 cliffMaterial(vec3 worldPosition, vec3 normal, float belowTop, float drop) {
  vec3 n=normalize(normal), p=worldPosition;
  if (u_rock_pixelSize>0.001) p=(floor(p/u_rock_pixelSize)+0.5)*u_rock_pixelSize;
  float a=radians(u_rock_rotation), c=cos(a), s=sin(a);
  mat2 rotate=mat2(c,s,-s,c);
  p.xy=rotate*p.xy+vec2(u_rock_offsetX,u_rock_offsetY);
  vec3 weights=vec3(0.0);
  if (u_rock_mode>=0.5) {
    weights=pow(abs(vec3(rotate*n.xy,n.z)),vec3(u_rock_blendSharpness));
    weights/=dot(weights,vec3(1.0));
  }
  vec4 field=rockField(p,weights);
  if (u_rock_height>0.0) {
    vec3 t=normalize(cross(n,abs(n.z)<0.9 ? vec3(0,0,1) : vec3(0,1,0)));
    vec3 b=cross(n,t);
    float e=max(0.08,u_rock_scale*0.025);
    float dx=rockField(p+vec3(rotate*t.xy,t.z)*e,weights).r-field.r;
    float dy=rockField(p+vec3(rotate*b.xy,b.z)*e,weights).r-field.r;
    vec3 slope=u_rock_height*3.0/e*(dx*t+dy*b);
    n=normalize(n-slope*min(1.0,0.85/max(length(slope),0.0001)));
  }
  float below=max(0.0,belowTop);
  float cap=min(u_rock_capDepth,max(0.0,drop)*0.45);
  float soil=cap>0.0 ? (1.0-smoothstep(0.0,cap,below))*u_rock_capOpacity/100.0 : 0.0;
  float stain=0.0;
  if (u_rock_stain>0.0) {
    float runoff=rockNoise(vec3(p.xy/u_rock_scale*2.0,0.5));
    stain=u_rock_stain*smoothstep(0.42,0.75,runoff)*exp(-below/max(1.0,drop*0.7));
  }
  float cavity=field.g*u_rock_fractures;
  float tone=0.76+(field.b-0.5)*u_rock_colorVariation-cavity*(0.52+0.22*u_rock_dirt)
    -u_rock_erosion*field.a*0.18-soil*0.6-stain*0.34;
  return sunlit(rockAlbedo(tone),n);
}`;

/** Standalone 256² RGBA material bake. The field, warp and grain are all periodic. */
export const CLIFF_TILE_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
out vec4 color;
${uniformGLSL(tileKeys)}
${fieldGLSL}
vec4 rockTile(vec2 uv, float period, float grain) {
  vec2 p=uv*period+u_rock_warp*0.35*sin(6.28318530718*uv.yx);
  vec2 cell=floor(p), f=fract(p);
  float first=100.0, second=100.0, identity=0.0, neighbor=0.0;
  vec2 faceOffset=vec2(0.0), faceLean=vec2(0.0);
  // Bound the search by the central site and the closer axial neighbor, even at extreme stretch.
  float sy=u_rock_stretch, invSy2=1.0/(sy*sy);
  vec2 span=vec2(1.0,sy)*sqrt(min(1.69+0.64*invSy2,0.64+1.69*invSy2));
  ivec2 lo=ivec2(ceil(f-span-0.8001)), hi=ivec2(floor(f+span-0.1999));
  for (int y=lo.y;y<=hi.y;y++) for (int x=lo.x;x<=hi.x;x++) {
    vec2 n=vec2(x,y);
    vec3 random=rockRandom(vec3(mod(cell+n,period),0.0));
    vec2 r=n+0.2+0.6*random.xy-f;
    r.y/=sy;
    float d=dot(r,r);
    if (d<first) {
      second=first; neighbor=identity; first=d; identity=random.x;
      faceOffset=r; faceLean=(random.xy-0.5)*0.12;
    } else if (d<second) { second=d; neighbor=random.x; }
  }
  vec4 field=rockChannels(sqrt(second)-sqrt(first),identity,grain,rockJoint(identity,neighbor));
  field.r+=dot(faceOffset,faceLean);
  return field;
}
void main() {
  vec2 uv=gl_FragCoord.xy/${CLIFF_TILE_RESOLUTION}.0;
  float tau=6.28318530718;
  float grain=0.5+0.25*sin(tau*uv.x*32.0)*sin(tau*uv.y*32.0)
    +0.125*sin(tau*(uv.x+uv.y)*61.0);
  // Blending two integer periods keeps repeat boundaries seamless while scale changes continuously.
  float density=32.0/u_rock_scale, period=floor(density);
  color=mix(rockTile(uv,period,grain),rockTile(uv,period+1.0,grain),smoothstep(0.0,1.0,fract(density)));
}`;
