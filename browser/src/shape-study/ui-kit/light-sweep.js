import { element } from './ui-kit.js';

const fragmentSource = `
  precision mediump float;
  uniform vec2 size;
  uniform float pixel;
  uniform float progress;
  uniform vec3 tint;

  float bayer2(vec2 cell) {
    vec2 p = mod(cell, 2.);
    return 2. * p.x + 3. * p.y - 4. * p.x * p.y;
  }

  void main() {
    vec2 cells = size / pixel;
    vec2 grid = floor(vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / pixel);
    vec2 cell = grid + .5;
    float radius = min(16., cells.x * .42);
    float lean = (cell.y - cells.y * .5) * .24;
    float pad = radius + cells.y * .12;
    float center = mix(-pad, cells.x + pad, progress);
    float intensity = 1. - clamp(abs(cell.x + lean - center) / radius, 0., 1.);
    intensity *= mix(1., .62, cell.y / cells.y);
    float rank = 4. * bayer2(grid) + bayer2(floor(grid * .5));
    float edge = 1. - step(2., min(cell.y, cells.y - cell.y));
    float speck = edge * step((rank + .5) / 16., intensity * .43);
    gl_FragColor = vec4(tint, speck);
  }
`;

function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false });
  if (!gl) return null;
  const program = gl.createProgram();
  const shaders = [];
  let buffer;
  try {
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, 'attribute vec2 p; void main(){gl_Position=vec4(p,0.,1.);}'],
      [gl.FRAGMENT_SHADER, fragmentSource],
    ]) {
      const shader = gl.createShader(kind);
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const size = gl.getUniformLocation(program, 'size');
    const pixel = gl.getUniformLocation(program, 'pixel');
    const progress = gl.getUniformLocation(program, 'progress');
    const tint = gl.getUniformLocation(program, 'tint');
    return {
      setup(width, height, scale, color) {
        gl.viewport(0, 0, width, height);
        gl.uniform2f(size, width, height);
        gl.uniform1f(pixel, 2 * scale);
        gl.uniform3fv(tint, color);
      },
      draw(time) {
        gl.uniform1f(progress, time);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      destroy() { gl.deleteBuffer(buffer); gl.deleteProgram(program); },
    };
  } catch (error) {
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }
}

export function lightSweep({ signal, onAvailability } = {}) {
  const canvas = element('canvas', 'ui-light-sweep');
  canvas.setAttribute('aria-hidden', 'true');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const forced = matchMedia('(forced-colors: active)');
  let renderer, animation, unavailable = false;
  const blocked = () => signal?.aborted || reduced.matches || forced.matches;
  function stop() {
    cancelAnimationFrame(animation);
    canvas.remove();
  }
  function update() {
    stop();
    onAvailability?.(blocked() ? 'static' : unavailable ? 'unavailable' : 'ready');
  }
  reduced.addEventListener('change', update, { signal });
  forced.addEventListener('change', update, { signal });
  canvas.addEventListener('webglcontextlost', () => { unavailable = true; update(); }, { signal });
  signal?.addEventListener('abort', () => { stop(); renderer?.destroy(); }, { once: true });
  update();

  return surface => {
    stop();
    if (!surface?.isConnected || blocked() || unavailable) return;
    const { width, height } = surface.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    if (!renderer) {
      try { renderer = createRenderer(canvas); }
      catch (error) { console.warn('[UI light sweep] Using the static control style.', error); }
      if (!renderer) { unavailable = true; update(); return; }
    }
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    surface.append(canvas);
    const color = getComputedStyle(canvas).color.match(/[\d.]+/g).slice(0, 3).map(value => Number(value) / 255);
    renderer.setup(canvas.width, canvas.height, scale, color);
    const start = performance.now();
    function frame(now) {
      const time = Math.max(0, (now - start) / 380);
      if (time >= 1 || !canvas.isConnected) { stop(); return; }
      renderer.draw(time);
      animation = requestAnimationFrame(frame);
    }
    animation = requestAnimationFrame(frame);
  };
}

export function bindLightSweep(root, signal) {
  const sweep = lightSweep({ signal });
  let pending;
  root.addEventListener('click', event => {
    const control = event.target instanceof Element && event.target.closest('button[aria-pressed], details > summary');
    if (!control || !root.contains(control)) return;
    const details = control.matches('summary') ? control.parentElement : null;
    const selected = () => details ? details.open : control.getAttribute('aria-pressed') === 'true';
    const before = selected();
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      if (before === selected()) return;
      sweep(selected() ? control.querySelector(':scope > .surface') : null);
    });
  }, { capture: true, signal });
  signal?.addEventListener('abort', () => cancelAnimationFrame(pending), { once: true });
}
