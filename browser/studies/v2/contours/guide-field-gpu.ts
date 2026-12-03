import type { GuideParameters } from '../../shape-study/node-parameters';

export type GuideField = { distance: Float32Array; inset: number; outline?: Uint8Array };
export type EvaluateGuideField = (seeds: Uint8Array, width: number, height: number, step: number,
  largest: boolean, settings: GuideParameters) => GuideField;

const shader = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D field, peak;
uniform ivec2 size;
uniform int phase, stride;
uniform vec3 limits;
uniform bool largest;
out vec4 outField;
const float far = 1e6;
const float diagonal = 0.414213562373095;
vec2 rowAt(ivec2 p) { return texelFetch(field, p, 0).rg; }
float scalar(ivec2 p) { return texelFetch(field, p, 0).r; }
vec2 octile(vec2 dx, float dy) { return max(dx, vec2(dy)) + diagonal * min(dx, vec2(dy)); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (phase == 0) {
    float seed = scalar(p);
    outField = vec4(seed == 0.0 ? 0.0 : far, seed > 0.0 && seed < 0.5 ? 0.0 : far, 0, 0);
  } else if (phase == 1) {
    vec2 nearest = rowAt(p);
    if (p.x >= stride) nearest = min(nearest, rowAt(p - ivec2(stride, 0)) + float(stride));
    if (p.x + stride < size.x) nearest = min(nearest, rowAt(p + ivec2(stride, 0)) + float(stride));
    outField = vec4(nearest, 0, 0);
  } else if (phase == 2) {
    vec2 row = rowAt(p);
    float best = min(row.x, row.y + 1.0);
    // Octile distance is monotonic in each axis, so only the nearest source of each weight in a row matters.
    for (int dy = 1; dy <= max(p.y, size.y - 1 - p.y) && float(dy) < best; dy++) {
      if (p.y >= dy) {
        vec2 lower = octile(rowAt(p - ivec2(0, dy)), float(dy));
        best = min(best, min(lower.x, lower.y + 1.0));
      }
      if (p.y + dy < size.y) {
        vec2 upper = octile(rowAt(p + ivec2(0, dy)), float(dy));
        best = min(best, min(upper.x, upper.y + 1.0));
      }
    }
    outField = vec4(best, 0, 0, 0);
  } else if (phase == 3) {
    float center = scalar(p);
    float smoothDistance = 0.0;
    if (center > 0.0 && p.x > 0 && p.y > 0 && p.x + 1 < size.x && p.y + 1 < size.y)
      smoothDistance = (4.0 * center + scalar(p - ivec2(1, 0)) + scalar(p + ivec2(1, 0))
        + scalar(p - ivec2(0, 1)) + scalar(p + ivec2(0, 1))) / 8.0;
    outField = vec4(smoothDistance, 0, 0, 0);
  } else if (phase == 4) {
    ivec2 q = p * 2;
    ivec2 hi = size - 1;
    outField = vec4(max(max(scalar(q), scalar(min(q + ivec2(1, 0), hi))),
      max(scalar(min(q + ivec2(0, 1), hi)), scalar(min(q + ivec2(1, 1), hi)))), 0, 0, 0);
  } else {
    float deepest = texelFetch(peak, ivec2(0), 0).r;
    float inset = max(limits.x, limits.y * deepest);
    float value = scalar(p);
    float eligible = float(deepest > inset && (largest || deepest - inset >= limits.z));
    outField = vec4(value, inset, clamp(floor(127.5 + (value - inset) * 32.0), 0.0, 255.0), eligible);
  }
}`;

export function createGuideFieldGpu(gl: WebGL2RenderingContext, link: (fragment: string) => WebGLProgram) {
  if (!gl.getExtension('EXT_color_buffer_float')) return;
  const program = link(shader);
  const framebuffer = gl.createFramebuffer();
  const seedTexture = gl.createTexture();
  const work = [gl.createTexture(), gl.createTexture()] as const;
  const smooth = gl.createTexture();
  const textures = [seedTexture, ...work, smooth];
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const fieldUniform = uniform('field'), peakUniform = uniform('peak'), sizeUniform = uniform('size');
  const phaseUniform = uniform('phase'), strideUniform = uniform('stride'), limitsUniform = uniform('limits');
  const largestUniform = uniform('largest');
  let width = 0, height = 0;
  const evaluate: EvaluateGuideField = (seeds, w, h, step, largest, settings) => {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.useProgram(program);
    gl.uniform1i(fieldUniform, 0);
    gl.uniform1i(peakUniform, 1);
    gl.bindTexture(gl.TEXTURE_2D, seedTexture);
    if (w !== width || h !== height) {
      width = w;
      height = h;
      for (const texture of textures) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (texture === seedTexture) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, null);
        else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, null);
      }
      gl.bindTexture(gl.TEXTURE_2D, seedTexture);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, work[0], 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('Could not allocate the GPU terrain guide field.');
      }
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RED, gl.UNSIGNED_BYTE, seeds);
    function pass(phase: number, from: WebGLTexture, to: WebGLTexture, inputWidth = width,
      inputHeight = height, outputWidth = width, outputHeight = height) {
      gl.uniform1i(phaseUniform, phase);
      gl.uniform2i(sizeUniform, inputWidth, inputHeight);
      gl.bindTexture(gl.TEXTURE_2D, from);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, to, 0);
      gl.viewport(0, 0, outputWidth, outputHeight);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // Use a distinct texture on the second sampler, even in phases that don't sample the peak.
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, seedTexture);
    gl.activeTexture(gl.TEXTURE0);
    let active = 0;
    pass(0, seedTexture, work[active]);
    for (let stride = 1; stride < width; stride *= 2) {
      gl.uniform1i(strideUniform, stride);
      pass(1, work[active], work[1 - active]);
      active = 1 - active;
    }
    pass(2, work[active], work[1 - active]);
    pass(3, work[1 - active], smooth);
    active = 0;
    let maxSource = smooth;
    for (let rw = width, rh = height; rw > 1 || rh > 1;) {
      const nw = Math.ceil(rw / 2), nh = Math.ceil(rh / 2);
      pass(4, maxSource, work[active], rw, rh, nw, nh);
      maxSource = work[active];
      active = 1 - active;
      rw = nw;
      rh = nh;
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, maxSource);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform3f(limitsUniform, settings.guideSetback / step, settings.guideInset / 100, settings.guidePocket / step);
    gl.uniform1i(largestUniform, Number(largest));
    pass(5, smooth, work[active]);
    const data = new Float32Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, data);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    const distance = new Float32Array(width * height);
    const outline = data[3] === 1 ? new Uint8Array(data.length) : undefined;
    for (let i = 0; i < distance.length; i++) {
      distance[i] = data[4 * i];
      if (outline) outline[4 * i] = data[4 * i + 2];
    }
    return { distance, inset: data[1], outline };
  };
  return {
    evaluate,
    destroy() {
      gl.deleteProgram(program);
      gl.deleteFramebuffer(framebuffer);
      for (const texture of textures) gl.deleteTexture(texture);
    },
  };
}
