import type { Point } from '../../world-family/core/contracts';

export function chooseReliefAxis(
  land: Uint8Array, width: number, height: number, tile: number, beachCells: readonly number[],
) {
  const center = (i: number): Point => ({ x: (i % width + 0.5) * tile, y: (Math.floor(i / width) + 0.5) * tile });
  const beaches = beachCells.map(center);
  const shore: Point[] = [];
  land.forEach((value, i) => {
    if (!value) return;
    const p = center(i);
    if (i % width === 0 || !land[i - 1]) shore.push({ x: p.x - tile * 0.5, y: p.y });
    if (i % width === width - 1 || !land[i + 1]) shore.push({ x: p.x + tile * 0.5, y: p.y });
    if (!land[i - width]) shore.push({ x: p.x, y: p.y - tile * 0.5 });
    if (!land[i + width]) shore.push({ x: p.x, y: p.y + tile * 0.5 });
  });
  const middle = { x: width * tile * 0.5, y: height * tile * 0.5 };
  const beachCenter = beaches.length ? beaches.reduce((sum, p) =>
    ({ x: sum.x + p.x / beaches.length, y: sum.y + p.y / beaches.length }), { x: 0, y: 0 }) : middle;
  const distanceSq = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  let high = middle, best = -Infinity;
  for (const point of shore) {
    let clearanceSq = Infinity;
    for (const beach of beaches) clearanceSq = Math.min(clearanceSq, distanceSq(point, beach));
    // Prefer a rock shore outside the full beach falloff, then maximize the rise across the island.
    const score = Math.sqrt(distanceSq(point, beachCenter)) - 6 * Math.max(0, 27 - Math.sqrt(clearanceSq));
    if (score > best) { best = score; high = point; }
  }
  const low = (beaches.length ? beaches : shore).reduce((a, b) => distanceSq(b, high) > distanceSq(a, high) ? b : a, high);
  const spanSq = Math.max(1, distanceSq(high, low));
  return { low, high, gradient: { x: (high.x - low.x) / spanSq, y: (high.y - low.y) / spanSq } };
}
