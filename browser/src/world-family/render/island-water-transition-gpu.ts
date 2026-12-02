import FastNoiseLite from 'fastnoise-lite';
import { WATER_TRANSITION_FIELDS, type WaterTransitionSettings } from './island-water-transition-settings';
import { SHELF_FILTER_WEIGHTS, SHELF_NOISE_SEEDS } from './island-water-transition';

export const SHELF_UNIFORMS = WATER_TRANSITION_FIELDS.filter(([key]) => key !== 'seed').map(([key]) => `u_${key}`);

/** Hashes stay in JS integer arithmetic; the GPU evaluates the original simplex basis. */
export function shelfGradientAtlas(seed: number, min: number, size: number): Uint8Array {
  const field = new FastNoiseLite() as unknown as {
    _Gradients2D: number[];
  };
  const pixels = new Uint8Array(size * 3 * size * 2 * 4);
  const encode = (n: number) => Math.round((n + 1) * 32767.5);
  const palette = new Uint8Array(128 * 4);
  for (let i = 0; i < 128; i++) {
    const gx = encode(field._Gradients2D[i * 2]), gy = encode(field._Gradients2D[i * 2 + 1]);
    palette.set([gx >>> 8, gx & 255, gy >>> 8, gy & 255], i * 4);
  }
  const xs = Int32Array.from({ length: size }, (_, x) => Math.imul(x + min, 501125321));
  for (let layer = 0; layer < SHELF_NOISE_SEEDS.length; layer++) {
    const ox = layer % 3 * size, oy = Math.floor(layer / 3) * size;
    for (let y = 0; y < size; y++) {
      const rowSeed = seed ^ SHELF_NOISE_SEEDS[layer] ^ Math.imul(y + min, 1136930381);
      for (let x = 0; x < size; x++) {
        let hash = Math.imul(rowSeed ^ xs[x], 0x27d4eb2d);
        hash ^= hash >> 15;
        const p = (hash & 254) * 2, i = ((y + oy) * size * 3 + x + ox) * 4;
        pixels[i] = palette[p]; pixels[i + 1] = palette[p + 1];
        pixels[i + 2] = palette[p + 2]; pixels[i + 3] = palette[p + 3];
      }
    }
  }
  return pixels;
}

export function bindShelfSettings(gl: WebGLRenderingContext, uniforms: Record<string, WebGLUniformLocation>, settings: Readonly<WaterTransitionSettings>): void {
  for (const [key] of WATER_TRANSITION_FIELDS) if (key !== 'seed') gl.uniform1f(uniforms[`u_${key}`], settings[key]);
}

// OpenSimplex2S's skew/unskew basis and four contributing lattice vertices,
// with gradients supplied by the pinned fastnoise-lite dependency (not generic GLSL noise).
export const SHELF_SIMPLEX_GLSL = `
uniform sampler2D u_gradients;
uniform float u_gradientMin;
uniform float u_gradientSize;
float shelfContribution(vec2 cell, vec2 delta, float layer) {
  float a=max(0.0,2.0/3.0-dot(delta,delta));
  vec2 tile=vec2(mod(layer,3.0),floor(layer/3.0));
  vec4 code=texture2D(u_gradients,(cell-u_gradientMin+0.5+tile*u_gradientSize)/(u_gradientSize*vec2(3.0,2.0)));
  vec2 gradient=vec2(dot(code.rg,vec2(65280.0,255.0)),dot(code.ba,vec2(65280.0,255.0)))/32767.5-1.0;
  return a*a*a*a*dot(gradient,delta);
}
float shelfNoise(vec2 p,float scale,float layer) {
  const float G=0.21132486540518713;
  p/=scale;
  p+=(p.x+p.y)*0.3660254037844386;
  vec2 cell=floor(p), f=fract(p);
  float t=(f.x+f.y)*G;
  vec2 d=f-t;
  vec2 a, b;
  if(t>G) {
    a=f.x*2.0-f.y>1.0 ? vec2(2.0,1.0) : vec2(0.0,1.0);
    b=f.y*2.0-f.x>1.0 ? vec2(1.0,2.0) : vec2(1.0,0.0);
  } else {
    a=f.x*2.0-f.y<0.0 ? vec2(-1.0,0.0) : vec2(1.0,0.0);
    b=f.y*2.0-f.x<0.0 ? vec2(0.0,-1.0) : vec2(0.0,1.0);
  }
  return 18.24196194486065*(
    shelfContribution(cell,d,layer)+shelfContribution(cell+1.0,d-1.0+2.0*G,layer)
    +shelfContribution(cell+a,d-a+(a.x+a.y)*G,layer)
    +shelfContribution(cell+b,d-b+(b.x+b.y)*G,layer));
}
`;

export const SHELF_MASK_GLSL = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_staticCoast;
uniform sampler2D u_foundation;
uniform vec2 u_waterMin;
uniform float u_waterSpan;
${SHELF_UNIFORMS.map(name => `uniform float ${name};`).join('\n')}
${SHELF_SIMPLEX_GLSL}
float coastDistance(vec2 p) {
  vec4 c=texture2D(u_foundation,(p-u_waterMin)/u_waterSpan);
  return dot(c.rg,vec2(65280.0,255.0))/65535.0*512.0-128.0;
}
float coverage(vec2 p,float coast) {
  vec2 warped=p+vec2(shelfNoise(p,u_warpScale,1.0),shelfNoise(p,u_warpScale,2.0))*u_warpStrength;
  float reach=u_reach+shelfNoise(p,u_shelfScale,0.0)*u_shelfVariation;
  float activity=smoothstep(-0.5,0.45,shelfNoise(p+vec2(417.0,-931.0),u_shelfScale,0.0));
  float field=coast-reach
    +shelfNoise(warped*vec2(1.0,u_channelStretch),u_channelScale,3.0)*(u_channelStrength+activity*u_channelVariation)
    +shelfNoise(warped,u_detailScale,4.0)*(u_detailStrength+activity*u_detailVariation);
  float softness=max(0.001,u_edgeSoftness);
  return smoothstep(-softness,softness,field);
}
float weight(int i) { return i==0 ? ${SHELF_FILTER_WEIGHTS[2]}.0 : (i==-1 || i==1 ? ${SHELF_FILTER_WEIGHTS[1]}.0 : ${SHELF_FILTER_WEIGHTS[0]}.0); }
void main() {
  vec2 p=u_waterMin+v_uv*u_waterSpan;
  vec4 coast=texture2D(u_staticCoast,v_uv);
  vec4 foundation=texture2D(u_foundation,v_uv);
  float distance=coastDistance(p);
  if(distance<=0.0 || distance>=120.0) {
    gl_FragColor=vec4(coast.rgb,distance<=0.0 ? 0.0 : 1.0);
    return;
  }
  float radius=u_coastSmoothing;
  float l=coastDistance(p-vec2(radius,0.0)), r=coastDistance(p+vec2(radius,0.0));
  float t=coastDistance(p-vec2(0.0,radius)), b=coastDistance(p+vec2(0.0,radius));
  float smoothed=distance*0.25+(l+r+t+b)*0.125
    +(coastDistance(p+vec2(-radius,-radius))+coastDistance(p+vec2(radius,-radius))
      +coastDistance(p+vec2(-radius,radius))+coastDistance(p+vec2(radius,radius)))*0.0625;
  vec2 gradient=radius>0.0 ? vec2(r-l,b-t)/(radius*2.0)
    : vec2(coastDistance(p+vec2(1.0,0.0))-coastDistance(p-vec2(1.0,0.0)),
      coastDistance(p+vec2(0.0,1.0))-coastDistance(p-vec2(0.0,1.0)))*0.5;
  float filtered=0.0;
  if(distance>16.0) {
    for(int row=-2;row<=2;row++) for(int col=-2;col<=2;col++) {
      vec2 offset=vec2(float(col),float(row))*u_contourSmoothing;
      filtered+=coverage(p+offset,smoothed+dot(gradient,offset))*weight(row)*weight(col)/256.0;
    }
  }
  float mask=mix(filtered,1.0,smoothstep(104.0,120.0,distance));
  mask=mix(1.0,mask,smoothstep(0.0,16.0,u_reach))*smoothstep(16.0,28.0,distance);
  float reach=foundation.b*128.0, shelf=foundation.a;
  float depth=clamp(distance/reach,0.0,1.0);
  float lagoon=min(0.48,depth*0.8);
  depth=mix(depth,mix(lagoon,1.0,mask),smoothstep(20.0,32.0,distance));
  gl_FragColor=vec4(coast.rgb,depth*depth*(1.0-shelf*(1.0-depth)));
}
`;
