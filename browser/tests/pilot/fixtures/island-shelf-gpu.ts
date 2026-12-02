import FastNoiseLite from 'fastnoise-lite';
import type { World } from '../../../src/world-family/core/contracts';
import { createIslandCoastalSlope } from '../../../src/world-family/render/island-coastal-slope';
import type { IslandShoreField } from '../../../src/world-family/render/island-shore-field';
import { SHELF_NOISE_SEEDS } from '../../../src/world-family/render/island-water-transition';
import { bindShelfSettings, shelfGradientAtlas, SHELF_MASK_GLSL, SHELF_SIMPLEX_GLSL } from '../../../src/world-family/render/island-water-transition-gpu';
import { DEFAULT_WATER_TRANSITION_SETTINGS, WATER_TRANSITION_FIELDS } from '../../../src/world-family/render/island-water-transition-settings';
import { WATER_MAX_DEPTH } from '../../../src/world-family/render/island-water-settings';

function harness(fragment: string, size: number) {
  const gl = document.createElement('canvas').getContext('webgl')!;
  gl.canvas.width = gl.canvas.height = size;
  const shaders: WebGLShader[] = [], textures: WebGLTexture[] = [];
  function shader(type: number, source: string) {
    const s = gl.createShader(type)!;
    shaders.push(s);
    gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)!);
    return s;
  }
  const program = gl.createProgram()!;
  gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 v_uv; void main(){v_uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}'));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program)!);
  gl.useProgram(program);
  const buffer = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const u = new Proxy({} as Record<string, WebGLUniformLocation>, { get: (_, name: string) => gl.getUniformLocation(program, name)! });
  const pixels = new Uint8Array(size * size * 4);
  return {
    gl, u,
    texture(unit: number, name: string, width: number, height: number, data: Uint8Array, linear = false) {
      const texture = gl.createTexture()!;
      textures.push(texture);
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.uniform1i(u[name], unit);
    },
    draw() {
      gl.viewport(0, 0, size, size); gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('Shelf fixture WebGL error.');
      return pixels;
    },
    destroy() {
      textures.forEach(t => gl.deleteTexture(t)); shaders.forEach(s => gl.deleteShader(s));
      gl.deleteProgram(program); gl.deleteBuffer(buffer);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

function compareNoise() {
  const size = 32, min = -384, extent = 768;
  const h = harness(`precision highp float; varying vec2 v_uv;
    uniform float scale; uniform float layer;
    ${SHELF_SIMPLEX_GLSL}
    void main() {
      vec2 p=vec2(-143.0,-1059.0)+v_uv*vec2(1024.0,2304.0);
      float n=shelfNoise(p,scale,layer);
      float code=floor((n*.5+.5)*65535.0+.5);
      gl_FragColor=vec4(floor(code/256.0),mod(code,256.0),0.,255.)/255.;
    }`, size);
  const { gl, u } = h;
  let maximum = 0, samples = 0;
  try {
    gl.uniform1f(u.u_gradientMin, min); gl.uniform1f(u.u_gradientSize, extent);
    for (const seed of [902486, 902486 ^ 999999, -77]) {
      h.texture(0, 'u_gradients', extent * 3, extent * 2, shelfGradientAtlas(seed, min, extent));
      for (let layer = 0; layer < 5; layer++) for (const scale of [6, 8, 14, 40, 78, 210, 500]) {
        const noise = new FastNoiseLite(seed ^ SHELF_NOISE_SEEDS[layer]);
        noise.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2S);
        noise.SetFractalType(FastNoiseLite.FractalType.None);
        noise.SetFrequency(1 / scale);
        gl.uniform1f(u.layer, layer); gl.uniform1f(u.scale, scale);
        const pixels = h.draw();
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
          const i = (y * size + x) * 4;
          const actual = (pixels[i] * 256 + pixels[i + 1]) / 65535 * 2 - 1;
          const expected = noise.GetNoise(-143 + (x + .5) / size * 1024, -1059 + (y + .5) / size * 2304);
          maximum = Math.max(maximum, Math.abs(actual - expected)); samples++;
        }
      }
    }
    return { maximum, samples };
  } finally { h.destroy(); }
}

function compareMask() {
  const size = 256, span = 256, min = -64;
  const world: World = {
    seed: 902486, width: 16, height: 16, tileSize: 8, seaLevel: 0,
    cells: new Uint8Array(256).fill(1), heights: new Float32Array(256),
    generatorVersion: 'gpu-shelf-fixture', provenance: 'test-fixture',
  };
  const h = harness(SHELF_MASK_GLSL, size), { gl, u } = h;
  const results: { coast: string; settings: string; maximum: number; mean: number; samples: number }[] = [];
  try {
    h.texture(0, 'u_staticCoast', size, size, new Uint8Array(size * size * 4));
    gl.uniform2f(u.u_waterMin, min, min); gl.uniform1f(u.u_waterSpan, span);
    gl.uniform1f(u.u_gradientMin, -128); gl.uniform1f(u.u_gradientSize, 384);
    for (const curved of [false, true]) {
      const shore: IslandShoreField = {
        distance: (x, y) => curved ? Math.hypot(x - 64, y - 64) - 40 : y,
        sample(x, y) { return { distance: this.distance(x, y), beachWeight: 1 } as ReturnType<IslandShoreField['sample']>; },
      };
      const slope = createIslandCoastalSlope(world, shore);
      const foundation = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const px = min + x + .5, py = min + y + .5;
        const distance = shore.distance(px, py), code = Math.round((distance + 128) / 512 * 65535);
        const p = slope.parameters!(px, py);
        foundation.set([code >>> 8, code & 255, Math.round(p.reach / 128 * 255), Math.round(p.shelf * 255)], (y * size + x) * 4);
      }
      h.texture(1, 'u_foundation', size, size, foundation, true);
      const cases = [
        ['default', { ...DEFAULT_WATER_TRANSITION_SETTINGS }],
        ...WATER_TRANSITION_FIELDS.flatMap(([key, , min, max]) => [min, max].map(value =>
          [`${key}=${value}`, { ...DEFAULT_WATER_TRANSITION_SETTINGS, [key]: value }] as const)),
        ...(['min', 'max'] as const).map((name, i) => [name,
          Object.fromEntries(WATER_TRANSITION_FIELDS.map(([key, , min, max]) => [key, i ? max : min])) as typeof DEFAULT_WATER_TRANSITION_SETTINGS] as const),
      ] as const;
      let seed: number | undefined;
      for (const [name, settings] of cases) {
        if (settings.seed !== seed) {
          h.texture(2, 'u_gradients', 1152, 768, shelfGradientAtlas(world.seed ^ settings.seed, -128, 384));
          seed = settings.seed;
        }
        bindShelfSettings(gl, u, settings);
        const pixels = h.draw();
        const reference = createIslandCoastalSlope(world, shore, undefined, { breakup: true, transitionSettings: settings });
        let maximum = 0, total = 0, samples = 0;
        // The real renderer's 128-unit coast padding contains these filter taps.
        for (let y = 50; y < size - 50; y += 3) for (let x = 50; x < size - 50; x += 3) {
          const expected = Math.round(reference.sample(min + x + .5, min + y + .5) / WATER_MAX_DEPTH * 255);
          const error = Math.abs(pixels[(y * size + x) * 4 + 3] - expected);
          maximum = Math.max(maximum, error); total += error; samples++;
        }
        results.push({ coast: curved ? 'curved' : 'straight', settings: name, maximum, mean: total / samples, samples });
      }
    }
    return results;
  } finally { h.destroy(); }
}

window.shelfGpuFixture = { compareNoise, compareMask };
declare global {
  interface Window { shelfGpuFixture: { compareNoise: typeof compareNoise; compareMask: typeof compareMask } }
}
