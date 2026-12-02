import { CLOUD_SHADOW_GLSL, cloudTransmission } from '../../../src/world-family/render/island-cloud-shadows';
import { CLOUD_REFLECTION_GLSL, reflectClouds } from '../../../src/world-family/render/island-cloud-reflections';
import { CLOUD_LIGHTING_GLSL } from '../../../src/world-family/render/island-cloud-lighting';
import { WATER_SURFACE_GLSL, waterSurfaceNormal, waterViewDirection } from '../../../src/world-family/render/island-water-surface';

function compareCloudField(reflections = false) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const gl = canvas.getContext('webgl', { antialias: false })!;
  if (!gl) throw new Error('Cloud field comparison requires WebGL.');
  const program = gl.createProgram()!;
  const shaders: WebGLShader[] = [];
  let buffer: WebGLBuffer | null = null;
  try {
    for (const [type, source] of [
      [gl.VERTEX_SHADER, 'attribute vec2 p; void main(){gl_Position=vec4(p,0.0,1.0);}'],
      [gl.FRAGMENT_SHADER, `precision highp float;
        uniform float seconds; uniform float seed; uniform float height; uniform vec3 sun;
        ${CLOUD_SHADOW_GLSL}
        ${CLOUD_LIGHTING_GLSL}
        ${WATER_SURFACE_GLSL}
        ${CLOUD_REFLECTION_GLSL}
        void main() {
          vec3 point=vec3(gl_FragCoord.xy*4.0-128.0,height);
          ${reflections ? `vec3 normal=waterSurfaceNormal(point.xy,mod(seconds,2560.0));
          gl_FragColor=vec4(reflectClouds(vec3(45.0,100.0,113.0)/255.0,point,normal,sun,seconds,seed,0.3),1.0);`
    : `float t=cloudTransmission(point,sun,seconds,seed);
          gl_FragColor=vec4(vec3(t),1.0);`}
        }`],
    ] as const) {
      const shader = gl.createShader(type)!;
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader)!);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program)!);
    gl.useProgram(program);
    buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const sun = reflections ? waterViewDirection('oblique', 0.7) : { x: -0.5, y: -0.5, z: Math.SQRT1_2 };
    gl.uniform3f(gl.getUniformLocation(program, 'sun'), sun.x, sun.y, sun.z);
    const pixels = new Uint8Array(128 * 128 * 4);
    const results = [];
    for (const seed of [12, 77, 902479]) for (const seconds of [0, 30, -10, 4095.875, 4096, 4096.125]) for (const height of [0, 24]) {
      gl.uniform1f(gl.getUniformLocation(program, 'seed'), seed);
      gl.uniform1f(gl.getUniformLocation(program, 'seconds'), seconds);
      gl.uniform1f(gl.getUniformLocation(program, 'height'), height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, 128, 128, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let mismatches = 0, maximum = 0;
      for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
        const point = { x: (x + 0.5) * 4 - 128, y: (y + 0.5) * 4 - 128, z: height };
        const transmission = reflections ? 0 : Math.round(255 * cloudTransmission(point, sun, seconds, seed));
        const expected = reflections
          ? reflectClouds([45, 100, 113], point, waterSurfaceNormal(point.x, point.y, seconds), sun, seconds, seed, 0.3)
          : [transmission, transmission, transmission];
        const error = Math.max(...expected.map((value, channel) => Math.abs(value - pixels[(y * 128 + x) * 4 + channel])));
        if (error > 1) mismatches++;
        maximum = Math.max(maximum, error);
      }
      results.push({ seed, seconds, height, maximum, mismatchFraction: mismatches / (128 * 128) });
    }
    return results;
  } finally {
    if (buffer) gl.deleteBuffer(buffer);
    shaders.forEach(shader => gl.deleteShader(shader));
    gl.deleteProgram(program);
  }
}

declare global {
  interface Window { compareCloudField: typeof compareCloudField }
}
window.compareCloudField = compareCloudField;
