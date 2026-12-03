import { center, orthographicProjection, SQUARE_SIDE, type Address } from '../geometry-lab/geometry';
import type { RasterRequest } from './raster-worker';
import { colourMatrix, type SurfaceSettings } from './modulation';
import type { NoiseAtlas } from './noise';

export function projectNoiseMask(atlas: NoiseAtlas, topSpans: Uint32Array, addresses: readonly Address[], request: RasterRequest) {
  const { frame, verticalRatio, yaw, elevation } = request;
  const { size, steps, span, samples } = atlas;
  const mask = new Uint8Array(frame.width * frame.height);
  const { inverse } = orthographicProjection(yaw, elevation);
  const scale = steps / SQUARE_SIDE;
  const world = (x: number, y: number) => inverse({
    x: (x - frame.origin.x) / frame.pixelsPerUnit,
    y: (y - frame.origin.y) / (frame.pixelsPerUnit * verticalRatio),
  }, 0);
  const start = world(.5, .5), col = world(1.5, .5), row = world(.5, 1.5);
  const colX = (col.x - start.x) * scale, colY = (col.y - start.y) * scale;
  const rowX = (row.x - start.x) * scale, rowY = (row.y - start.y) * scale;
  const origins = addresses.map(address => center('square', address));
  const limit = span * steps - 1e-6;
  for (let index = 0; index < topSpans.length; index += 3) {
    const first = topSpans[index] / 4, end = topSpans[index + 1] / 4, tile = topSpans[index + 2];
    const tileSpace = atlas.space === 'tile';
    const offset = tileSpace ? tile * size * size : 0;
    const minX = tileSpace ? origins[tile].x - SQUARE_SIDE / 2 : atlas.minX;
    const minY = tileSpace ? origins[tile].y - SQUARE_SIDE / 2 : atlas.minY;
    const x0 = (start.x - minX) * scale, y0 = (start.y - minY) * scale;
    // Visible spans can straddle rows; advance the orthographic inverse per row.
    for (let p = first; p < end;) {
      const y = Math.floor(p / frame.width), x = p - y * frame.width;
      const rowEnd = Math.min(end, (y + 1) * frame.width);
      let u = x0 + x * colX + y * rowX, v = y0 + x * colY + y * rowY;
      for (; p < rowEnd; p++, u += colX, v += colY) {
        const a = Math.min(limit, Math.max(0, u)), b = Math.min(limit, Math.max(0, v));
        const i = a | 0, j = b | 0, at = offset + j * size + i;
        const t = a - i, s = b - j;
        const upper = samples[at] + (samples[at + 1] - samples[at]) * t;
        const lower = samples[at + size] + (samples[at + size + 1] - samples[at + size]) * t;
        mask[p] = Math.round(upper + (lower - upper) * s);
      }
    }
  }
  return mask;
}

export function worldColourMatrices({ brightness, saturation, hue }: SurfaceSettings) {
  return Array.from({ length: 256 }, (_, value) => {
    const influence = value === 128 ? 0 : (value - 128) / (value < 128 ? 128 : 127);
    return colourMatrix({ brightness: brightness * influence, saturation: saturation * influence, hue: hue * influence });
  });
}

export function paintNoise(source: Uint8ClampedArray, dest: Uint8ClampedArray, spans: Uint32Array, mask: Uint8Array,
  space: 'world' | 'tile', showMask: boolean, matrices: readonly Float32Array[]) {
  dest.set(source);
  for (let index = 0; index < spans.length; index += 3) {
    const end = spans[index + 1], tileMatrix = matrices[spans[index + 2]];
    for (let at = spans[index]; at < end; at += 4) {
      const value = mask[at / 4];
      if (showMask) { dest[at] = dest[at + 1] = dest[at + 2] = value; continue; }
      if (space === 'tile' && !value || space === 'world' && value === 128) continue;
      const m = space === 'tile' ? tileMatrix : matrices[value];
      const r = source[at], g = source[at + 1], b = source[at + 2];
      const mix = space === 'tile' ? value / 255 : 1;
      dest[at] = r + (m[0] * r + m[1] * g + m[2] * b - r) * mix;
      dest[at + 1] = g + (m[3] * r + m[4] * g + m[5] * b - g) * mix;
      dest[at + 2] = b + (m[6] * r + m[7] * g + m[8] * b - b) * mix;
    }
  }
}
