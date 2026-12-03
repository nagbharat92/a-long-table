export type RidgedNoiseSettings = Readonly<{
  noiseSeed: number;
  /** First-octave lattice spacing in world units. */
  noiseScale: number;
  noiseOctaves: number;
  /** Secondary ridge strength, from 0 to 100 percent. */
  noisePersistence: number;
}>;

const maxOctaves = 12;
const detailGain = 0.65; // Keep the first octave dominant even at maximum persistence.

function noiseParameters(settings: RidgedNoiseSettings) {
  const { noiseSeed, noiseScale, noiseOctaves, noisePersistence } = settings;
  return {
    seed: noiseSeed >>> 0,
    scale: Number.isFinite(noiseScale) && noiseScale > 0 ? noiseScale : 1,
    octaves: Math.max(1, Math.min(maxOctaves, Math.floor(noiseOctaves) || 1)),
    gain: detailGain * Math.max(0, Math.min(100, noisePersistence || 0)) / 100,
  };
}

function gradient(cellX: number, cellY: number, x: number, y: number, seed: number) {
  let hash = Math.imul(cellX, 0x9e3779b1) ^ Math.imul(cellY, 0x85ebca77) ^ seed;
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  const index = (hash ^ (hash >>> 16)) & 7;
  const sign = index & 1 ? -1 : 1;
  if (index < 4) return (sign * x + (index & 2 ? -y : y)) * Math.SQRT1_2;
  return sign * (index < 6 ? x : y);
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function perlin(x: number, y: number, seed: number) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fade(fx), v = fade(fy);
  return mix(
    mix(gradient(ix, iy, fx, fy, seed), gradient(ix + 1, iy, fx - 1, fy, seed), u),
    mix(gradient(ix, iy + 1, fx, fy - 1, seed), gradient(ix + 1, iy + 1, fx - 1, fy - 1, seed), u),
    v,
  );
}

/** Row-major point samples, with the grid origin at the outer corner of its first cell. */
export function sampleRidgedNoise(
  width: number, height: number, step: number, origin: { x: number; y: number }, settings: RidgedNoiseSettings,
): Float32Array {
  const { seed, scale, octaves, gain } = noiseParameters(settings);
  const samples = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const worldY = (origin.y + (y + 0.5) * step) / scale;
    for (let x = 0; x < width; x++) {
      const worldX = (origin.x + (x + 0.5) * step) / scale;
      // Rotate and offset the lattice so grid-aligned previews don't all hit lattice corners.
      let px = 0.8 * worldX - 0.6 * worldY + 0.37;
      let py = 0.6 * worldX + 0.8 * worldY - 0.19;
      let total = 0, weight = 0, amplitude = 1;
      let octaveSeed = seed;
      for (let octave = 0; octave < octaves && amplitude > 0; octave++) {
        const ridge = Math.max(0, 1 - Math.abs(perlin(px, py, octaveSeed)) * Math.SQRT2);
        total += amplitude * ridge * ridge;
        weight += amplitude;
        amplitude *= gain;
        px = px * 2 + 0.41;
        py = py * 2 - 0.23;
        octaveSeed = (octaveSeed + 0x9e3779b9) >>> 0;
      }
      samples[y * width + x] = total / weight;
    }
  }
  return samples;
}

const fragmentShader = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 sampleOrigin;
uniform float sampleStep, scale, gain;
uniform int octaves;
uniform uint seed;
out vec4 outField;

float gradient(ivec2 cell, vec2 offset, uint octaveSeed) {
  uint hash = uint(cell.x) * 0x9e3779b1u ^ uint(cell.y) * 0x85ebca77u ^ octaveSeed;
  hash = (hash ^ (hash >> 16u)) * 0x7feb352du;
  hash = (hash ^ (hash >> 15u)) * 0x846ca68bu;
  uint index = (hash ^ (hash >> 16u)) & 7u;
  float s = (index & 1u) != 0u ? -1.0 : 1.0;
  if (index < 4u) return (s * offset.x + ((index & 2u) != 0u ? -offset.y : offset.y)) * ${Math.SQRT1_2};
  return s * (index < 6u ? offset.x : offset.y);
}

float perlin(vec2 p, uint octaveSeed) {
  vec2 base = floor(p);
  ivec2 cell = ivec2(base);
  vec2 f = p - base;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(gradient(cell, f, octaveSeed),
        gradient(cell + ivec2(1, 0), f - vec2(1, 0), octaveSeed), u.x),
    mix(gradient(cell + ivec2(0, 1), f - vec2(0, 1), octaveSeed),
        gradient(cell + ivec2(1, 1), f - vec2(1, 1), octaveSeed), u.x),
    u.y
  );
}

void main() {
  vec2 world = (sampleOrigin + gl_FragCoord.xy * sampleStep) / scale;
  vec2 p = vec2(0.8 * world.x - 0.6 * world.y + 0.37, 0.6 * world.x + 0.8 * world.y - 0.19);
  float total = 0.0, weight = 0.0, amplitude = 1.0;
  uint octaveSeed = seed;
  for (int octave = 0; octave < ${maxOctaves}; octave++) {
    if (octave >= octaves || amplitude <= 0.0) break;
    float ridge = max(0.0, 1.0 - abs(perlin(p, octaveSeed)) * ${Math.SQRT2});
    total += amplitude * ridge * ridge;
    weight += amplitude;
    amplitude *= gain;
    p = p * 2.0 + vec2(0.41, -0.23);
    octaveSeed += 0x9e3779b9u;
  }
  outField = vec4(total / weight, 0, 0, 1);
}`;

export function createRidgedNoiseGpu(
  gl: WebGL2RenderingContext, link: (fragment: string) => WebGLProgram,
): { evaluate: typeof sampleRidgedNoise; destroy(): void } | undefined {
  if (!gl.getExtension('EXT_color_buffer_float')) return;
  let program: WebGLProgram;
  try {
    program = link(fragmentShader);
  } catch {
    return;
  }
  const framebuffer = gl.createFramebuffer();
  const vao = gl.createVertexArray();
  if (!framebuffer || !vao) {
    gl.deleteFramebuffer(framebuffer);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
    return;
  }
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const originUniform = uniform('sampleOrigin'), stepUniform = uniform('sampleStep');
  const scaleUniform = uniform('scale'), octavesUniform = uniform('octaves');
  const gainUniform = uniform('gain'), seedUniform = uniform('seed');
  const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
  const drawCaps = [gl.BLEND, gl.CULL_FACE, gl.SCISSOR_TEST, gl.RASTERIZER_DISCARD];
  const packNames = [gl.PACK_ROW_LENGTH, gl.PACK_SKIP_PIXELS, gl.PACK_SKIP_ROWS];
  let texture: WebGLTexture | null = null;
  let targetWidth = 0, targetHeight = 0;
  let destroyed = false;

  function resize(w: number, h: number) {
    const next = gl.createTexture();
    if (!next) return false;
    const previous = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
    gl.bindTexture(gl.TEXTURE_2D, next);
    try {
      // RGBA32F supports portable RGBA/FLOAT readback; use only the red channel.
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h);
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, next, 0);
      if (gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        gl.deleteTexture(next);
        return false;
      }
      gl.deleteTexture(texture);
      texture = next;
      targetWidth = w;
      targetHeight = h;
      return true;
    } finally {
      gl.bindTexture(gl.TEXTURE_2D, previous);
    }
  }

  const evaluate: typeof sampleRidgedNoise = (w, h, step, origin, settings) => {
    if (w === 0 || h === 0) return new Float32Array();
    const cpu = () => sampleRidgedNoise(w, h, step, origin, settings);
    if (destroyed || gl.isContextLost() || w > maxTextureSize || h > maxTextureSize
      || w > maxViewport[0] || h > maxViewport[1]
      || (gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE) && !gl.getParameter(gl.TRANSFORM_FEEDBACK_PAUSED))) return cpu();

    const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
    try {
      if ((w !== targetWidth || h !== targetHeight) && !resize(w, h)) return cpu();
      const viewport = gl.getParameter(gl.VIEWPORT) as Int32Array;
      const previousProgram = gl.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null;
      const previousVao = gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null;
      const packBuffer = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null;
      const packValues = packNames.map(name => gl.getParameter(name) as number);
      const caps = drawCaps.filter(cap => gl.isEnabled(cap));
      const [red, green, blue, alpha] = gl.getParameter(gl.COLOR_WRITEMASK) as boolean[];
      const resetMask = !red || !green || !blue || !alpha;
      const data = new Float32Array(w * h * 4);
      try {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
        gl.viewport(0, 0, w, h);
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        for (const cap of caps) gl.disable(cap);
        if (resetMask) gl.colorMask(true, true, true, true);
        if (packBuffer) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        packNames.forEach((name, i) => { if (packValues[i]) gl.pixelStorei(name, 0); });

        const { seed, scale, octaves, gain } = noiseParameters(settings);
        gl.uniform2f(originUniform, origin.x, origin.y);
        gl.uniform1f(stepUniform, step);
        gl.uniform1f(scaleUniform, scale);
        gl.uniform1i(octavesUniform, octaves);
        gl.uniform1f(gainUniform, gain);
        gl.uniform1ui(seedUniform, seed);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, data);
      } finally {
        packNames.forEach((name, i) => { if (packValues[i]) gl.pixelStorei(name, packValues[i]); });
        if (packBuffer) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, packBuffer);
        if (resetMask) gl.colorMask(red, green, blue, alpha);
        for (const cap of caps) gl.enable(cap);
        gl.bindVertexArray(previousVao);
        gl.useProgram(previousProgram);
        gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
      }
      if (data[3] !== 1 || data[data.length - 1] !== 1) return cpu();
      const samples = new Float32Array(w * h);
      // The first framebuffer row is already our y = 0 sample row.
      for (let i = 0; i < samples.length; i++) {
        const value = data[4 * i];
        if (!(value >= 0 && value <= 1)) return cpu();
        samples[i] = value;
      }
      return samples;
    } finally {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    }
  };

  return {
    evaluate,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(framebuffer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    },
  };
}
