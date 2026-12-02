import { CLIFF_FIELDS, type CliffSettings } from './cliff-settings';
import { CLIFF_PALETTE } from './palettes';

export const CLIFF_TILE_RESOLUTION = 256;

const fieldKeys = CLIFF_FIELDS.map(([key]) => key);
type FieldKey = (typeof fieldKeys)[number];
const tileKeys = [
  'patternSeed', 'scale', 'stretch', 'warp', 'fractures', 'crackWidth', 'erosion', 'detail',
] as const satisfies readonly FieldKey[];
const uniformNames = [...fieldKeys.map(key => `u_rock_${key}`), 'u_rock_mode'];
const locations = new WeakMap<WebGLProgram, (WebGLUniformLocation | null)[]>();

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
vec3 rockAlbedo(float tone) {
  float at=clamp(tone,0.0,1.0)*4.0;
  int i=min(int(at),3);
  vec3 warmth=rockPalette[2]-rockPalette[1];
  warmth-=dot(warmth,vec3(0.2126,0.7152,0.0722));
  return mix(rockPalette[i],rockPalette[i+1],at-float(i))+u_rock_warmth*warmth*1.25;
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
  if (useSun && u_rock_height>0.0) {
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
  float soil=cap>0.0 ? 1.0-smoothstep(0.0,cap,below) : 0.0;
  float stain=0.0;
  if (u_rock_stain>0.0) {
    float runoff=rockNoise(vec3(p.xy/u_rock_scale*2.0,0.5));
    stain=u_rock_stain*smoothstep(0.42,0.75,runoff)*exp(-below/max(1.0,drop*0.7));
  }
  float cavity=field.g*u_rock_fractures;
  float tone=0.76+(field.b-0.5)*u_rock_colorVariation-cavity*(0.52+0.22*u_rock_dirt)
    -u_rock_erosion*field.a*0.18-soil*0.6-stain*0.34;
  vec3 albedo=rockAlbedo(tone);
  return useSun ? sunlit(albedo,n) : albedo;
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
