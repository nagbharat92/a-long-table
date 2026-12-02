import { createCardGrid, type Point } from './grid';
import { createCardPolygons, polygonBounds } from './grid-polygons';
import { DEFAULT_CARD_GRID, DEFAULT_CARD_PINCH, type CardGridSettings, type CardPinchSettings } from './grid-settings';
import { createGridFocus, FOCUS_GLSL, GRID_RELEASE_MS, GRID_SETTLE_MS, type GridFocus } from './grid-focus';

const GRID_UNIT = 11;
const BIN_SIZE = 16;
const ATLAS_WIDTH = 512;
const PICK_PRECISION = 16;

type ChannelSource = {
  texture: WebGLTexture;
  tile: number;
  min: number;
  variation: number;
  feature: number;
  seed: number;
  origin: { x: number; y: number };
  axis: { x: number; y: number };
  length: number;
  bend: number;
};

const GRID_MAINLAND = `
float cardMainlandCorner(ivec2 cell, float surface) {
  if (surface <= 0.0) return surface;
  return texelFetch(land,cell,0).b > 0.5 ? -surface : surface;
}
float cardMainlandRim(ivec2 cell, vec2 fraction, vec4 coast, bool flip) {
  vec4 mainland = vec4(cardMainlandCorner(cell,coast.x),
    cardMainlandCorner(cell+ivec2(1,0),coast.y),
    cardMainlandCorner(cell+ivec2(0,1),coast.z),
    cardMainlandCorner(cell+ivec2(1,1),coast.w));
  // Reuse the terrain's triangle so the ownership boundary can't change the visible coast.
  return coastValue(mainland,fraction,flip);
}`;

export const GRID_MASK = `
${GRID_MAINLAND}
uniform sampler2D cardSource;
uniform float cardSeaLevel, cardTile, cardMin, cardCoastWarp, cardCoastFeature;
uniform uint cardShoreSeed;
out vec4 color;
void main() {
  vec2 point = gl_FragCoord.xy/grid;
  vec2 contour = point-0.5;
  ivec2 cell = ivec2(floor(contour));
  vec4 corners = coastCorners(cell);
  vec2 fraction = fract(contour);
  bool flip = flipDiagonal(corners);
  bool dry = coastValue(corners,fraction,flip) > 0.0
    && elevationAt(point) >= cardSeaLevel;
  bool cut = false;
  if (!dry && straitShape.x > 0.0) {
    vec2 p = warpCoast(vec2(cardMin)+gl_FragCoord.xy,cardCoastWarp,cardCoastFeature,cardShoreSeed);
    vec2 uv = (p/cardTile+1.0)/vec2(textureSize(cardSource,0));
    cut = straitClearance(p) < grid && texture(cardSource,uv).r >= 0.5;
  }
  bool mainland = dry && cardMainlandRim(cell,fraction,corners,flip) > 0.0;
  color = vec4(float(mainland),float(cut),0.0,1.0);
}`;

export const GRID_SURFACE = `
${GRID_MAINLAND}
uniform highp sampler2D cardGrid;
uniform ivec2 cardBins;
uniform int cardHover;
uniform bool cardPicking;
uniform vec2 cardPickOffset;
uniform float cardSeaLevel, cardBufferPerCss;
uniform vec4 cardFocusRect;
uniform vec3 cardFocusCenter;
uniform float cardFocusAge;
uniform int cardFocusStart;

vec4 cardTexel(int index) {
  return texelFetch(cardGrid,ivec2(index%${ATLAS_WIDTH},index/${ATLAS_WIDTH}),0);
}

${FOCUS_GLSL}
vec4 cardFocusTap(ivec2 p) {
  ivec2 size = ivec2(cardFocusRect.zw);
  ivec2 at = clamp(p,ivec2(0),size-1);
  return cardTexel(cardFocusStart+at.y*size.x+at.x);
}
vec2 cardFocusPoint(vec2 local) {
  vec2 within = local-cardFocusRect.xy;
  if (any(lessThan(within,vec2(0))) || any(greaterThanEqual(within,cardFocusRect.zw))) return local;
  vec2 texel = within-0.5;
  ivec2 near = ivec2(floor(texel));
  vec2 a = fract(texel);
  vec4 field = mix(mix(cardFocusTap(near),cardFocusTap(near+ivec2(1,0)),a.x),
    mix(cardFocusTap(near+ivec2(0,1)),cardFocusTap(near+ivec2(1,1)),a.x),a.y);
  if (all(equal(field,vec4(0)))) return local;
  float phase = min(1.0,length(local-cardFocusCenter.xy)/cardFocusCenter.z);
  // Keep the click pinned even when it falls between texels on a narrow shore.
  float anchor = smoothstep(0.0,0.65,length(local-cardFocusCenter.xy));
  vec2 moved = local+field.xy*(1.0-focusEaseOut(cardFocusAge/${GRID_RELEASE_MS}.0))
    +field.zw*focusEase(cardFocusAge,phase)*anchor;
  // Interpolation or overlapping transitions can marginally exceed the coast budget.
  for (int i=0;i<4;i++) {
    vec2 samplePoint = moved/grid-0.5;
    ivec2 cell = ivec2(floor(samplePoint));
    vec4 corners = coastCorners(cell);
    if (cardMainlandRim(cell,fract(samplePoint),corners,flipDiagonal(corners)) > 0.0) return moved;
    moved = mix(local,moved,0.5);
  }
  return local;
}
vec4 cardPickColor(int targetId, vec2 point) {
  if (gl_FragCoord.x >= 1.0) {
    ivec2 fixedPoint = ivec2(clamp(floor(point*${PICK_PRECISION}.0+0.5),0.0,65535.0));
    return vec4(ivec4(fixedPoint.x & 255,fixedPoint.x >> 8,fixedPoint.y & 255,fixedPoint.y >> 8))/255.0;
  }
  return vec4(float(targetId & 255),float(targetId >> 8),0.0,255.0)/255.0;
}

float cardInk(vec2 local, vec2 dx, vec2 dy, float rim, out int target) {
  target = 0;
  ivec2 bin = ivec2(floor(local/${BIN_SIZE}.0))+1;
  if (any(lessThan(bin,ivec2(0))) || any(greaterThanEqual(bin,cardBins))) return 0.0;
  ivec2 list = ivec2(cardTexel(bin.y*cardBins.x+bin.x).xy);
  float ink = 0.0, best = -1e-4;
  bool fill = false;
  for (int i=0;i<list.y;i++) {
    int start = int(cardTexel(list.x+i).x);
    vec2 cell = cardTexel(start).xy;
    float signedEdge = 1e5, screenEdge = 1e5;
    for (int j=1;j<=int(cell.y);j++) {
      vec3 edge = cardTexel(start+j).xyz;
      float distance = dot(local,edge.xy)-edge.z;
      signedEdge = min(signedEdge,distance);
      if (!cardPicking) {
        float width = clamp(length(vec2(dot(edge.xy,dx),dot(edge.xy,dy)))*cardBufferPerCss,0.04,4.0);
        screenEdge = min(screenEdge,distance/width);
      }
    }
    int id = int(cell.x);
    if (signedEdge >= best) { target = id; best = signedEdge; }
    if (cardPicking) continue;
    bool highlighted = id == cardHover;
    fill = fill || (highlighted && signedEdge >= 0.0);
    // Keep an opaque core through the final pixelated canvas resampling.
    float edgeDistance = signedEdge >= 0.0 ? min(abs(screenEdge),rim) : abs(screenEdge);
    float line = 1.0-smoothstep(highlighted ? 0.82 : 0.49,highlighted ? 1.32 : 1.02,edgeDistance);
    ink = max(ink,line*(highlighted ? 1.0 : 0.47));
  }
  return fill ? mix(0.14,1.0,ink) : ink;
}`;

function gridTextureData(polygons: ReturnType<typeof createCardPolygons>, width: number, height: number) {
  const columns = Math.ceil(width / BIN_SIZE) + 2, rows = Math.ceil(height / BIN_SIZE) + 2;
  const bins: number[][] = Array.from({ length: columns * rows }, () => []);
  const data = new Array<number>(bins.length * 4).fill(0);
  const push = (x: number, y = 0, z = 0) => data.push(x, y, z, 0) / 4 - 1;
  for (const [index, poly] of polygons.entries()) {
    const start = push(index + 1, 0);
    for (const [i, a] of poly.entries()) {
      const b = poly[(i + 1) % poly.length];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 1e-6) continue;
      const nx = (a.y - b.y) / length, ny = (b.x - a.x) / length;
      push(nx, ny, nx * a.x + ny * a.y);
      data[start * 4 + 1]++;
    }
    const { left, right, top, bottom } = polygonBounds(poly);
    const pad = 6; // Shader antialiasing support at the widest projected stroke.
    for (let y = Math.max(0, Math.floor((top - pad) / BIN_SIZE) + 1); y <= Math.min(rows - 1, Math.floor((bottom + pad) / BIN_SIZE) + 1); y++) {
      for (let x = Math.max(0, Math.floor((left - pad) / BIN_SIZE) + 1); x <= Math.min(columns - 1, Math.floor((right + pad) / BIN_SIZE) + 1); x++) {
        bins[y * columns + x].push(start);
      }
    }
  }
  for (const [i, list] of bins.entries()) {
    data[i * 4] = data.length / 4;
    data[i * 4 + 1] = list.length;
    for (const index of list) push(index);
  }
  const textureHeight = Math.ceil(data.length / (4 * ATLAS_WIDTH));
  const pixels = new Float32Array(ATLAS_WIDTH * textureHeight * 4);
  pixels.set(data);
  return { pixels, textureHeight, columns, rows };
}

export function createCardGridOverlay(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement,
  program: (source: string) => WebGLProgram, maskShader: string) {
  const mask = program(maskShader);
  const target = gl.createFramebuffer(), scratch = gl.createTexture(), atlas = gl.createTexture();
  if (!target || !scratch || !atlas) throw new Error('Could not allocate the card grid overlay.');
  const maskUniform = (name: string) => gl.getUniformLocation(mask, name);
  let columns = 0, rows = 0, maskW = 0, maskH = 0;
  let land = new Uint8Array(0), layoutDirty = true;
  let channelCut: Uint8Array | undefined;
  let settings: Readonly<CardGridSettings> = DEFAULT_CARD_GRID;
  let pinchSettings: Readonly<CardPinchSettings> = DEFAULT_CARD_PINCH;
  let hovered = 0, version = 0;
  let drawn: WebGLProgram | undefined;
  let sites: readonly Point[] = [];
  let mainland: Uint8Array = new Uint8Array(0);
  let focus: (GridFocus & { start: number }) | undefined;
  let focusAge = 0;
  let gridTexture: ReturnType<typeof gridTextureData> | undefined;
  let atlasRows = 1;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const pixel = new Uint8Array(8);
  for (const texture of [scratch, atlas]) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  gl.activeTexture(gl.TEXTURE0 + GRID_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, atlas);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array(4));
  gl.activeTexture(gl.TEXTURE0);

  function setHover(next: number) {
    if (next === hovered) return false;
    hovered = next;
    canvas.dataset.cardHover = String(next);
    return true;
  }
  canvas.dataset.cardHover = '0';

  function resetFocus() {
    focus = undefined;
    focusAge = 0;
    delete canvas.dataset.cardFocus;
    canvas.dataset.cardMotion = 'idle';
  }
  resetFocus();

  function pickPixel(x: number, y: number, position = false) {
    if (!drawn || gl.isContextLost() || x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return 0;
    const flag = gl.getUniformLocation(drawn, 'cardPicking');
    const w = position ? 2 : 1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, w, 1);
    gl.useProgram(drawn);
    gl.uniform1i(flag, 1);
    gl.uniform2f(gl.getUniformLocation(drawn, 'cardPickOffset'), Math.floor(x), canvas.height - 1 - Math.floor(y));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, w, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    gl.uniform1i(flag, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    return pixel[0] + 256 * pixel[1];
  }

  function applyFocus(point: Point, animate: boolean) {
    if (!gridTexture || gl.isContextLost()) return false;
    const next = createGridFocus(mainland, maskW, maskH, sites, point, animate ? focus : undefined, focusAge, pinchSettings);
    if (!next) return false;
    // Share the polygon atlas: the full terrain shader already uses all 16 fragment samplers.
    const extraRows = Math.ceil(next.data.length / (4 * ATLAS_WIDTH));
    const pixels = new Float32Array(extraRows * ATLAS_WIDTH * 4);
    pixels.set(next.data);
    gl.activeTexture(gl.TEXTURE0 + GRID_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    const required = gridTexture.textureHeight + extraRows;
    if (required > atlasRows) {
      atlasRows = required;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, ATLAS_WIDTH, atlasRows, 0, gl.RGBA, gl.FLOAT, null);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ATLAS_WIDTH, gridTexture.textureHeight, gl.RGBA, gl.FLOAT, gridTexture.pixels);
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, gridTexture.textureHeight, ATLAS_WIDTH, extraRows, gl.RGBA, gl.FLOAT, pixels);
    gl.activeTexture(gl.TEXTURE0);
    const moving = animate && !reducedMotion.matches;
    focus = { ...next, start: performance.now() - (moving ? 0 : GRID_SETTLE_MS) };
    canvas.dataset.cardFocus = `${point.x},${point.y}`;
    canvas.dataset.cardMotion = moving ? 'moving' : 'settled';
    return true;
  }

  return {
    setSettings(next: Readonly<CardGridSettings>) {
      if (next.density === settings.density) return;
      settings = next;
      layoutDirty = true;
    },
    setPinchSettings(next: Readonly<CardPinchSettings>) {
      if (next.pinch === pinchSettings.pinch && next.reach === pinchSettings.reach && next.falloff === pinchSettings.falloff) return;
      pinchSettings = next;
      if (focus && !layoutDirty) applyFocus(focus.point, false);
    },
    sample(width: number, height: number, contour: WebGLTexture, relief: WebGLTexture,
      grid: number, reliefHeight: number, beachWidth: number, pixelStyle: number, seaLevel: number, channel?: ChannelSource) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      if (maskW !== width || maskH !== height) {
        gl.activeTexture(gl.TEXTURE0 + GRID_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, scratch);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        maskW = width;
        maskH = height;
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scratch, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('Could not allocate the card grid footprint.');
      }
      gl.viewport(0, 0, width, height);
      gl.useProgram(mask);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, contour);
      gl.uniform1i(maskUniform('land'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, relief);
      gl.uniform1i(maskUniform('reliefMap'), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, channel?.texture ?? contour);
      gl.uniform1i(maskUniform('cardSource'), 2);
      gl.uniform2f(maskUniform('straitShape'), channel?.length ?? 0, channel?.bend ?? 0);
      if (channel) {
        gl.uniform4f(maskUniform('straitFrame'), channel.origin.x, channel.origin.y, channel.axis.x, channel.axis.y);
        gl.uniform1f(maskUniform('cardTile'), channel.tile);
        gl.uniform1f(maskUniform('cardMin'), channel.min);
        gl.uniform1f(maskUniform('cardCoastWarp'), channel.variation);
        gl.uniform1f(maskUniform('cardCoastFeature'), channel.feature);
        gl.uniform1ui(maskUniform('cardShoreSeed'), channel.seed);
      }
      gl.uniform1f(maskUniform('grid'), grid);
      gl.uniform1f(maskUniform('reliefHeight'), reliefHeight);
      gl.uniform1f(maskUniform('beachWidth'), beachWidth);
      gl.uniform1f(maskUniform('pixelStyle'), pixelStyle);
      gl.uniform1f(maskUniform('cardSeaLevel'), seaLevel);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const samples = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, samples);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      land = Uint8Array.from({ length: width * height }, (_, i) => Number(samples[i * 4] > 127));
      channelCut = channel ? Uint8Array.from({ length: width * height }, (_, i) => Number(samples[i * 4 + 1] > 127)) : undefined;
      layoutDirty = true;
    },
    rebuild(seed: number) {
      if (!layoutDirty || !land.length) return;
      const grid = createCardGrid(land, maskW, maskH, seed, settings, channelCut);
      const polygons = createCardPolygons(grid, land, maskW, maskH);
      sites = grid.sites;
      mainland = grid.mainland;
      resetFocus();
      const data = gridTextureData(polygons, maskW, maskH);
      gridTexture = data;
      atlasRows = data.textureHeight;
      gl.activeTexture(gl.TEXTURE0 + GRID_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, ATLAS_WIDTH, data.textureHeight, 0, gl.RGBA, gl.FLOAT, data.pixels);
      gl.activeTexture(gl.TEXTURE0);
      columns = data.columns;
      rows = data.rows;
      layoutDirty = false;
      setHover(0);
      canvas.dataset.cardGridCells = String(polygons.length);
      canvas.dataset.cardGridBakes = String(++version);
    },
    bind(surface: WebGLProgram, seaLevel: number) {
      drawn = surface;
      gl.activeTexture(gl.TEXTURE0 + GRID_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.uniform1i(gl.getUniformLocation(surface, 'cardGrid'), GRID_UNIT);
      gl.uniform2i(gl.getUniformLocation(surface, 'cardBins'), columns, rows);
      gl.uniform1i(gl.getUniformLocation(surface, 'cardHover'), hovered);
      gl.uniform1f(gl.getUniformLocation(surface, 'cardSeaLevel'), seaLevel);
      // Use the CSS width already assigned by the study; avoid a layout read during wave frames.
      gl.uniform1f(gl.getUniformLocation(surface, 'cardBufferPerCss'), canvas.width / (parseFloat(canvas.style.width) || canvas.width));
      focusAge = focus ? Math.min(GRID_SETTLE_MS, reducedMotion.matches ? GRID_SETTLE_MS : performance.now() - focus.start) : 0;
      if (focus && focusAge >= GRID_SETTLE_MS && canvas.dataset.cardMotion === 'moving') canvas.dataset.cardMotion = 'settled';
      gl.uniform1i(gl.getUniformLocation(surface, 'cardFocusStart'), (gridTexture?.textureHeight ?? 0) * ATLAS_WIDTH);
      gl.uniform4f(gl.getUniformLocation(surface, 'cardFocusRect'), focus?.left ?? 0, focus?.top ?? 0, focus?.width ?? 0, focus?.height ?? 0);
      gl.uniform3f(gl.getUniformLocation(surface, 'cardFocusCenter'), focus?.point.x ?? 0, focus?.point.y ?? 0, focus?.radius ?? 1);
      gl.uniform1f(gl.getUniformLocation(surface, 'cardFocusAge'), focusAge);
      gl.activeTexture(gl.TEXTURE0);
    },
    clear: () => setHover(0),
    pick: (x: number, y: number) => setHover(pickPixel(x, y)),
    resetFocus,
    moving: () => canvas.dataset.cardMotion === 'moving',
    focus(x: number, y: number) {
      const id = pickPixel(x, y, true);
      if (!id || !gridTexture) return false;
      const point = {
        x: (pixel[4] + 256 * pixel[5]) / PICK_PRECISION,
        y: (pixel[6] + 256 * pixel[7]) / PICK_PRECISION,
      };
      if (canvas.dataset.cardFocus === `${point.x},${point.y}` || !applyFocus(point, true)) return false;
      setHover(id);
      return true;
    },
    destroy() {
      gl.deleteTexture(scratch);
      gl.deleteTexture(atlas);
      gl.deleteFramebuffer(target);
      gl.deleteProgram(mask);
    },
  };
}
