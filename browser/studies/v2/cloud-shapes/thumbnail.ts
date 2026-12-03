import { coastNoise } from '../shape-study/coast-relief';
import { cloudShadowShader } from '../world-family/render/island-cloud-shadows';
import { bindCloudEdge, type CloudNoise } from './edge-breakup';

const vertex = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

const width = 480, height = 288;
const fragment = `#version 300 es
precision highp float;
precision highp int;
uniform float sampleSeed;
out vec4 color;
${coastNoise}
${cloudShadowShader(true)}
void main() {
  vec2 p = (gl_FragCoord.xy - vec2(${width}.0, ${height}.0) * 0.5) * 0.60;
  p.y = -p.y;
  vec2 cell = vec2(0.0);
  float light = cloudLocalTransmission(p, cell, sampleSeed, 0.0);
  float darkness = 0.45 - cloudShadowHash(cell, mod(sampleSeed + 227.0, 251.0)) * 0.2;
  color = vec4(1.0, 1.0, 1.0, clamp((1.0 - light) / darkness, 0.0, 1.0));
}`;

export function createCloudThumbnail(signal: AbortSignal, onLost: () => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.className = 'cloud-sample';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Cloud footprint');
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false });
  if (!gl) throw new Error('The cloud thumbnail requires WebGL2.');
  canvas.addEventListener('webglcontextlost', onLost, { signal });
  const program = gl.createProgram();
  if (!program) throw new Error('The cloud thumbnail could not create a shader program.');
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('The cloud thumbnail could not create a shader.');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const message = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(`The cloud thumbnail shader could not compile: ${message}`);
      }
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`The cloud thumbnail could not link: ${gl.getProgramInfoLog(program)}`);
    }
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  }
  const seedUniform = gl.getUniformLocation(program, 'sampleSeed');
  signal.addEventListener('abort', () => {
    gl.deleteProgram(program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }, { once: true });
  return {
    canvas,
    draw(seed: number, active: boolean, noise: CloudNoise) {
      gl.useProgram(program);
      gl.uniform1f(seedUniform, seed);
      bindCloudEdge(gl, program, active, noise);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
