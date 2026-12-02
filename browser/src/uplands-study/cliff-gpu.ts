import { CLIFF_FIELDS, validateCliffSettings, type CliffSettings } from './cliff-settings';
import type { LandTriangle } from '../world-family/core/landform-study';
import { classifyTriangleLayer } from '../world-family/core/island-layers';

export const CLIFF_TILE_RESOLUTION = 256;
export const CLIFF_GPU_REVISION = 'pale-linear-2';
export const CLIFF_UNIFORMS = [
  ...CLIFF_FIELDS.map(([key]) => `u_rock_${key}`),
  'u_rock_mode', 'u_rock_tile', 'u_rock_visibility', 'u_rock_light', 'u_rock_enabled',
] as const;

/** Leave every authored grass lip intact, including its maximum 0.28-unit noise. */
export function cliffFace(triangle: LandTriangle): readonly [number, number, number] {
  const top = triangle.wallTop ?? Math.max(...triangle.vertices.map(p => p.z));
  const bottom = triangle.wallBottom ?? Math.min(...triangle.vertices.map(p => p.z));
  const eligible = classifyTriangleLayer(triangle) === 'uplands' && triangle.plane !== 'top'
    && triangle.level > 0 && !triangle.submerged && top > bottom;
  return [Number(eligible), top, bottom];
}

const uniformGLSL = CLIFF_FIELDS.map(([key]) => `uniform float u_rock_${key};`).join('\n');
const hashGLSL = `
float rockHash(vec3 p) {
  return fract(sin(dot(p,vec3(127.1,311.7,74.7))+u_rock_patternSeed*0.1237)*43758.5453);
}
vec3 rockRandom(vec3 p) {
  return vec3(rockHash(p),rockHash(p+19.19),rockHash(p+47.47));
}
float rockNoise(vec3 p) {
  vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(rockHash(i),rockHash(i+vec3(1,0,0)),f.x),
                 mix(rockHash(i+vec3(0,1,0)),rockHash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(rockHash(i+vec3(0,0,1)),rockHash(i+vec3(1,0,1)),f.x),
                 mix(rockHash(i+vec3(0,1,1)),rockHash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
// R: relief, G: fracture mask, B: stone identity/grain, A: eroded edge.
float rockJoint(float a, float b) {
  return smoothstep(0.12,0.6,rockHash(vec3(min(a,b)*31.0,max(a,b)*31.0,7.0)));
}
vec4 rockChannels(float edge, float identity, float grain, float joint) {
  float crack=(1.0-smoothstep(u_rock_crackWidth*0.3,u_rock_crackWidth,edge))*joint;
  float worn=(1.0-smoothstep(u_rock_crackWidth,u_rock_crackWidth+0.22,edge))*joint;
  float relief=0.66-u_rock_fractures*crack*0.35-u_rock_erosion*worn*0.08
    +(grain-0.5)*u_rock_detail*0.02+(identity-0.5)*0.045;
  return vec4(clamp(relief,0.0,1.0),crack,clamp(identity*0.7+grain*0.3,0.0,1.0),worn);
}`;

export const CLIFF_VERTEX_DECLARATIONS = `
attribute vec3 a_rockNormal;
attribute vec3 a_rockWall;
varying vec3 v_rockNormal;
varying vec3 v_rockWall;
`;
export const CLIFF_VERTEX_ASSIGNMENTS = `
  v_rockNormal=a_rockNormal;
  v_rockWall=a_rockWall;
`;

/** Shared world-space cellular field: no per-face UVs or triangle-local randomness. */
export const CLIFF_SURFACE_GLSL = `
${uniformGLSL}
uniform float u_rock_mode;
uniform float u_rock_enabled;
uniform sampler2D u_rock_tile;
uniform sampler2D u_rock_visibility;
// intensity, skyFill, sun warmth, cast shadow strength (same convention as IslandSun).
uniform vec4 u_rock_light;
varying vec3 v_rockNormal;
varying vec3 v_rockWall;
${hashGLSL}
vec3 rockCoordinates(vec3 p) {
  float a=radians(u_rock_rotation), c=cos(a), s=sin(a);
  p.xy=mat2(c,s,-s,c)*p.xy+vec2(u_rock_offsetX,u_rock_offsetY);
  return p;
}
vec4 rockVolume(vec3 p) {
  p/=u_rock_scale;
  p.z/=u_rock_stretch;
  p+=u_rock_warp*vec3(rockNoise(p*0.47+13.0),rockNoise(p*0.47+29.0),rockNoise(p*0.47+53.0));
  vec3 cell=floor(p), f=fract(p);
  float first=10.0, second=10.0, identity=0.0, neighbor=0.0;
  vec3 faceOffset=vec3(0.0), faceLean=vec3(0.0);
  for (int z=-1;z<=1;z++) for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++) {
    vec3 n=vec3(float(x),float(y),float(z));
    vec3 random=rockRandom(cell+n), r=n+0.2+0.6*random-f;
    float d=dot(r,r);
    if (d<first) {
      second=first; neighbor=identity; first=d; identity=random.x;
      faceOffset=r; faceLean=(random-0.5)*0.12;
    } else if (d<second) { second=d; neighbor=random.x; }
  }
  float edge=sqrt(second)-sqrt(first);
  vec4 field=rockChannels(edge,identity,rockNoise(p*9.0),rockJoint(identity,neighbor));
  field.r+=dot(faceOffset,faceLean);
  return field;
}
vec2 rockUV(vec2 uv) { return uv/u_rock_tileSize; }
vec4 rockField(vec3 p, vec3 n) {
  p=rockCoordinates(p);
  if (u_rock_mode<0.5) return rockVolume(p);
  // A real, GPU-rendered seamless square texture, repeated by the sampler.
  vec3 projectedNormal=rockCoordinates(n)-rockCoordinates(vec3(0.0));
  vec3 w=pow(abs(projectedNormal),vec3(u_rock_blendSharpness)); w/=max(dot(w,vec3(1.0)),0.0001);
  return texture2D(u_rock_tile,rockUV(p.yz))*w.x
    +texture2D(u_rock_tile,rockUV(p.xz))*w.y
    +texture2D(u_rock_tile,rockUV(p.xy))*w.z;
}
vec3 rockLinear(vec3 c) {
  c=clamp(c,0.0,1.0);
  return mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),c));
}
vec3 rockSRGB(vec3 c) {
  c=clamp(c,0.0,1.0);
  return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(vec3(0.0031308),c));
}
vec3 rockMaterial(vec3 original, vec3 position, vec2 atlasUV, float cloud) {
  if (u_rock_enabled<0.5 || v_rockWall.x<0.5) return original;
  float drop=v_rockWall.y-v_rockWall.z;
  float below=v_rockWall.y-position.z;
  float lip=min(0.75,drop*0.1)+0.28;
  if (below<=lip) return original;
  vec3 n=normalize(v_rockNormal);
  vec3 p=position;
  if (u_rock_pixelSize>0.001) p=(floor(p/u_rock_pixelSize)+0.5)*u_rock_pixelSize;
  vec4 field=rockField(p,n);
  // Tangent-plane finite differences shade relief; geometry and silhouettes never move.
  vec3 tangent=normalize(cross(n,abs(n.z)<0.9 ? vec3(0,0,1) : vec3(0,1,0)));
  vec3 bitangent=cross(n,tangent);
  float e=max(0.08,u_rock_scale*0.025);
  float dx=(rockField(p+tangent*e,n).r-field.r)/e;
  float dy=(rockField(p+bitangent*e,n).r-field.r)/e;
  vec3 slope=u_rock_height*3.0*(dx*tangent+dy*bitangent);
  slope*=min(1.0,0.85/max(length(slope),0.0001));
  vec3 reliefNormal=normalize(n-slope);
  float variation=(field.b-0.5)*u_rock_colorVariation;
  vec3 albedo=vec3(0.79,0.775,0.72)+variation
    +u_rock_warmth*vec3(0.095,0.025,-0.075);
  float cavity=field.g*u_rock_fractures;
  albedo*=1.0-u_rock_dirt*cavity*0.55-u_rock_erosion*field.a*0.12;
  float cap=min(u_rock_capDepth,max(0.02,(drop-lip)*0.45));
  float soil=1.0-smoothstep(lip,lip+max(0.02,cap),below);
  float runoff=rockNoise(vec3(position.xy/u_rock_scale*2.0,0.5));
  float stain=u_rock_stain*smoothstep(0.42,0.75,runoff)*exp(-below/max(1.0,drop*0.7));
  albedo=mix(albedo,vec3(0.32,0.26,0.18),clamp(soil*0.65+stain*0.45,0.0,0.9));
  float visibility=texture2D(u_rock_visibility,atlasUV).r;
  float direct=u_rock_light.x*max(0.0,dot(reliefNormal,u_sunDirection))
    *(1.0-u_rock_light.w*(1.0-visibility))*cloud;
  float sky=u_rock_light.y*(0.8+0.2*max(0.0,reliefNormal.z))*(1.0-cavity*0.3);
  vec3 sunlight=vec3(1.0+u_rock_light.z*0.12,1.0-u_rock_light.z*0.04,1.0-u_rock_light.z*0.22);
  vec3 color=rockSRGB(rockLinear(albedo)*(direct*sunlight+sky*vec3(0.92,0.98,1.08)));
  return mix(original,color,smoothstep(lip,lip+0.25,below));
}`;

const tileVertex = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() { v_uv=a_position*0.5+0.5; gl_Position=vec4(a_position,0,1); }
`;
// The lattice is periodic before hashing, including its domain warp and fine detail.
export const CLIFF_TILE_FRAGMENT = `
precision highp float;
varying vec2 v_uv;
${uniformGLSL}
${hashGLSL}
vec4 rockTile(float period) {
  vec2 p=v_uv*period;
  float tau=6.28318530718;
  p+=u_rock_warp*0.35*vec2(sin(tau*v_uv.y),sin(tau*v_uv.x));
  vec2 cell=floor(p), f=fract(p);
  float first=10.0, second=10.0, identity=0.0, neighbor=0.0;
  vec2 faceOffset=vec2(0.0), faceLean=vec2(0.0);
  for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++) {
    vec2 n=vec2(float(x),float(y)), wrapped=mod(cell+n,period);
    vec3 random=rockRandom(vec3(wrapped,0.0));
    vec2 r=n+0.2+0.6*random.xy-f;
    // An integer lattice period keeps the material seamless at every block size.
    r.y/=u_rock_stretch;
    float d=dot(r,r);
    if (d<first) {
      second=first; neighbor=identity; first=d; identity=random.x;
      faceOffset=r; faceLean=(random.xy-0.5)*0.12;
    } else if (d<second) { second=d; neighbor=random.x; }
  }
  float grain=0.5+0.25*sin(tau*v_uv.x*32.0)*sin(tau*v_uv.y*32.0)
    +0.125*sin(tau*(v_uv.x+v_uv.y)*61.0);
  vec4 field=rockChannels(sqrt(second)-sqrt(first),identity,grain,rockJoint(identity,neighbor));
  field.r+=dot(faceOffset,faceLean);
  return field;
}
void main() {
  // Blend adjacent integer-period fields rather than quantizing the scale slider.
  // Both source materials are independently seamless squares.
  float density=32.0/u_rock_scale, period=floor(density);
  gl_FragColor=mix(rockTile(period),rockTile(period+1.0),smoothstep(0.0,1.0,fract(density)));
}`;

type GL = WebGLRenderingContext;
interface TileProgram {
  program: WebGLProgram;
  position: number;
  uniforms: Record<string, WebGLUniformLocation>;
}

function createTileProgram(gl: GL): TileProgram {
  const shaders: WebGLShader[] = [];
  let program: WebGLProgram | null = null;
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, tileVertex], [gl.FRAGMENT_SHADER, CLIFF_TILE_FRAGMENT]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('Could not allocate rock tile shader.');
      shaders.push(shader);
      gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Rock tile compilation failed.');
    }
    program = gl.createProgram();
    if (!program) throw new Error('Could not allocate rock tile program.');
    shaders.forEach(shader => gl.attachShader(program!, shader));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Rock tile linking failed.');
    const uniforms: TileProgram['uniforms'] = {};
    for (const [key] of CLIFF_FIELDS) {
      const location = gl.getUniformLocation(program, `u_rock_${key}`);
      if (location !== null) uniforms[`u_rock_${key}`] = location;
    }
    return { program, position: gl.getAttribLocation(program, 'a_position'), uniforms };
  } catch (error) {
    if (program) gl.deleteProgram(program);
    throw error;
  } finally { shaders.forEach(shader => gl.deleteShader(shader)); }
}

export function bindCliffUniforms(gl: GL, uniforms: Record<string, WebGLUniformLocation>, settings: Readonly<CliffSettings>): void {
  for (const [key] of CLIFF_FIELDS) {
    const location = uniforms[`u_rock_${key}`];
    if (location !== undefined) gl.uniform1f(location, settings[key]);
  }
}

const tileKeys: readonly (keyof CliffSettings)[] = [
  'patternSeed', 'scale', 'stretch', 'warp', 'fractures', 'crackWidth', 'erosion', 'detail',
];
export function cliffTileSignature(settings: Readonly<CliffSettings>): string {
  return tileKeys.map(key => settings[key]).join(':');
}

/** Owns a bounded POT FBO material, never a CPU-generated atlas. Lazily created for tile mode. */
export function createCliffTile(gl: GL) {
  const compiled = createTileProgram(gl);
  const extension = gl.getExtension('OES_vertex_array_object');
  const vaoExtension = typeof extension?.createVertexArrayOES === 'function' ? extension : undefined;
  const vao = vaoExtension?.createVertexArrayOES();
  const texture = gl.createTexture(), framebuffer = gl.createFramebuffer(), buffer = gl.createBuffer();
  if (!texture || !framebuffer || !buffer) {
    gl.deleteProgram(compiled.program);
    if (texture) gl.deleteTexture(texture);
    if (framebuffer) gl.deleteFramebuffer(framebuffer);
    if (buffer) gl.deleteBuffer(buffer);
    if (vao) vaoExtension!.deleteVertexArrayOES(vao);
    throw new Error('Could not allocate GPU rock tile.');
  }
  let signature = '', destroyed = false;
  return {
    texture,
    update(input: Readonly<CliffSettings>): boolean {
      if (destroyed) throw new Error('GPU rock tile has been destroyed.');
      const settings = validateCliffSettings(input), next = cliffTileSignature(settings);
      if (next === signature) return false;
      const previous = {
        framebuffer: gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null,
        viewport: gl.getParameter(gl.VIEWPORT) as Int32Array,
        program: gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null,
        buffer: gl.getParameter(gl.ARRAY_BUFFER_BINDING) as WebGLBuffer | null,
        activeTexture: gl.getParameter(gl.ACTIVE_TEXTURE) as number,
        texture: gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null,
        colorMask: gl.getParameter(gl.COLOR_WRITEMASK) as boolean[],
        clearColor: gl.getParameter(gl.COLOR_CLEAR_VALUE) as Float32Array,
        vao: vaoExtension ? gl.getParameter(vaoExtension.VERTEX_ARRAY_BINDING_OES) as WebGLVertexArrayObjectOES | null : null,
      };
      const capabilities = [gl.DEPTH_TEST, gl.CULL_FACE, gl.BLEND, gl.SCISSOR_TEST, gl.STENCIL_TEST, gl.DITHER];
      const enabled = capabilities.map(cap => gl.isEnabled(cap));
      const a = compiled.position;
      const attribute = {
        enabled: gl.getVertexAttrib(a, gl.VERTEX_ATTRIB_ARRAY_ENABLED) as boolean,
        buffer: gl.getVertexAttrib(a, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING) as WebGLBuffer | null,
        size: gl.getVertexAttrib(a, gl.VERTEX_ATTRIB_ARRAY_SIZE) as number,
        type: gl.getVertexAttrib(a, gl.VERTEX_ATTRIB_ARRAY_TYPE) as number,
        normalized: gl.getVertexAttrib(a, gl.VERTEX_ATTRIB_ARRAY_NORMALIZED) as boolean,
        stride: gl.getVertexAttrib(a, gl.VERTEX_ATTRIB_ARRAY_STRIDE) as number,
        offset: gl.getVertexAttribOffset(a, gl.VERTEX_ATTRIB_ARRAY_POINTER),
      };
      try {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, CLIFF_TILE_RESOLUTION, CLIFF_TILE_RESOLUTION, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('GPU rock tile framebuffer is incomplete.');
        capabilities.forEach(cap => gl.disable(cap));
        gl.colorMask(true, true, true, true);
        gl.viewport(0, 0, CLIFF_TILE_RESOLUTION, CLIFF_TILE_RESOLUTION);
        gl.useProgram(compiled.program);
        bindCliffUniforms(gl, compiled.uniforms, settings);
        if (vao) vaoExtension!.bindVertexArrayOES(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.generateMipmap(gl.TEXTURE_2D);
        signature = next;
        return true;
      } finally {
        if (vao) {
          vaoExtension!.bindVertexArrayOES(previous.vao);
        } else if (attribute.buffer) {
          gl.bindBuffer(gl.ARRAY_BUFFER, attribute.buffer);
          gl.vertexAttribPointer(a, attribute.size, attribute.type, attribute.normalized, attribute.stride, attribute.offset);
        }
        if (!vao && !attribute.enabled) gl.disableVertexAttribArray(a);
        gl.bindBuffer(gl.ARRAY_BUFFER, previous.buffer);
        gl.bindFramebuffer(gl.FRAMEBUFFER, previous.framebuffer);
        gl.viewport(previous.viewport[0], previous.viewport[1], previous.viewport[2], previous.viewport[3]);
        gl.useProgram(previous.program);
        gl.bindTexture(gl.TEXTURE_2D, previous.texture);
        gl.activeTexture(previous.activeTexture);
        gl.colorMask(previous.colorMask[0], previous.colorMask[1], previous.colorMask[2], previous.colorMask[3]);
        gl.clearColor(previous.clearColor[0], previous.clearColor[1], previous.clearColor[2], previous.clearColor[3]);
        capabilities.forEach((cap, i) => { if (enabled[i]) gl.enable(cap); else gl.disable(cap); });
      }
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      gl.deleteTexture(texture); gl.deleteFramebuffer(framebuffer); gl.deleteBuffer(buffer); gl.deleteProgram(compiled.program);
      if (vao) vaoExtension!.deleteVertexArrayOES(vao);
    },
  };
}
