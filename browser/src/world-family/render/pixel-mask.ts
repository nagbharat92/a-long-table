/** Bounded eight-neighbour distance to selected pixels, in source-pixel units. */
export function pixelMaskDistances(width: number, height: number, mask: Uint8Array, reach: number): Float32Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0
    || width * height > 2048 * 2048 || mask.length !== width * height || mask.some(value => value > 1)
    || !Number.isFinite(reach) || reach <= 0) {
    throw new RangeError('Pixel mask distances require a bounded binary pixel grid and positive finite reach.');
  }
  const distances = Float32Array.from(mask, value => value ? 0 : reach);
  for (const direction of [1, -1]) {
    for (let y = direction > 0 ? 0 : height - 1; y >= 0 && y < height; y += direction) {
      for (let x = direction > 0 ? 0 : width - 1; x >= 0 && x < width; x += direction) {
        const index = y * width + x;
        const nx = x - direction, ny = y - direction;
        if (nx >= 0 && nx < width) distances[index] = Math.min(distances[index], distances[y * width + nx] + 1);
        if (ny < 0 || ny >= height) continue;
        distances[index] = Math.min(distances[index], distances[ny * width + x] + 1);
        for (const dx of [-1, 1]) {
          if (x + dx >= 0 && x + dx < width) {
            distances[index] = Math.min(distances[index], distances[ny * width + x + dx] + Math.SQRT2);
          }
        }
      }
    }
  }
  return distances;
}
