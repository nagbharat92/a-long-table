import type { createBeachFrontage } from './coast-beaches';

type Joint = { x: number; y: number; sand: boolean; edges: Edge[] };
type Edge = { a: Joint; b: Joint; length: number; start: number; seen: boolean };

/** Match the triangles and water-facing diagonal in coast-contour.ts, not the original tile map. */
export function traceShore(outline: Uint8Array, width: number, height: number, grid: number) {
  const r = (x: number, y: number) => x < 0 || y < 0 || x >= width || y >= height
    ? -127.5 : outline[4 * (y * width + x)] - 127.5;
  function onLand(x: number, y: number) {
    const u = x / grid - 0.5, v = y / grid - 0.5;
    const ix = Math.floor(u), iy = Math.floor(v);
    let s = u - ix;
    const t = v - iy;
    let a = r(ix, iy), b = r(ix + 1, iy), c = r(ix, iy + 1), d = r(ix + 1, iy + 1);
    if (a > 0 && d > 0 && b < 0 && c < 0) { [a, b, c, d] = [b, a, d, c]; s = 1 - s; }
    return (s >= t ? a * (1 - s) + b * (s - t) + d * t : a * (1 - t) + c * (t - s) + d * s) > 0;
  }
  const edges: Edge[] = [];
  const joints = new Map<number, Joint>();
  const stride = width + 2;
  const id = (x: number, y: number) => (y + 1) * stride + x + 1;
  const sampleCount = stride * (height + 2);
  for (let y = -1; y < height; y++) for (let x = -1; x < width; x++) {
    const corners = [r(x, y), r(x + 1, y), r(x, y + 1), r(x + 1, y + 1)];
    if (corners.every(z => z > 0) || corners.every(z => z < 0)) continue;
    const flip = corners[0] > 0 && corners[3] > 0 && corners[1] < 0 && corners[2] < 0;
    for (const [i, j, k] of flip ? [[0, 1, 2], [1, 3, 2]] : [[0, 1, 3], [0, 3, 2]]) {
      const points: Joint[] = [];
      for (let [a, b] of [[i, j], [j, k], [k, i]]) {
        if (corners[a] * corners[b] >= 0) continue;
        if (a > b) [a, b] = [b, a];
        const ax = x + a % 2, ay = y + (a >> 1), bx = x + b % 2, by = y + (b >> 1);
        const key = id(ax, ay) * sampleCount + id(bx, by);
        let point = joints.get(key);
        if (!point) {
          const t = corners[a] / (corners[a] - corners[b]);
          const land = corners[a] > 0 ? a : b;
          point = {
            x: (ax + (bx - ax) * t + 0.5) * grid,
            y: (ay + (by - ay) * t + 0.5) * grid,
            sand: outline[4 * ((y + (land >> 1)) * width + x + land % 2) + 1] >= 105,
            edges: [],
          };
          joints.set(key, point);
        }
        points.push(point);
      }
      if (points.length !== 2) continue;
      const [a, b] = points;
      const edge = { a, b, length: Math.hypot(b.x - a.x, b.y - a.y), start: 0, seen: false };
      a.edges.push(edge);
      b.edges.push(edge);
      edges.push(edge);
    }
  }
  return { edges, onLand };
}

export function paintedSand(width: number, height: number, grid: number,
  frontage: ReturnType<typeof createBeachFrontage>, sandReach: number) {
  return (x: number, y: number) => {
    // Sample the same land-normalized, painted frontage that colors the sand.
    const u = Math.max(0, Math.min(width - 1, x / grid - 0.5));
    const v = Math.max(0, Math.min(height - 1, y / grid - 0.5));
    const ix = Math.floor(u), iy = Math.floor(v), fx = u - ix, fy = v - iy;
    const a = 4 * (iy * width + ix), b = a + 4 * Number(ix + 1 < width);
    const row = 4 * width * Number(iy + 1 < height);
    const read = (c: number) => {
      const p = frontage.pixels;
      return (p[a + c] * (1 - fx) + p[b + c] * fx) * (1 - fy)
        + (p[a + row + c] * (1 - fx) + p[b + row + c] * fx) * fy;
    };
    if (read(3) < 0.8 * Math.max(read(2), 0.255)) return false;
    const distance = Math.max(0, read(0) * frontage.range / 255 - grid * 0.5);
    const inland = read(1) * frontage.range / 255;
    return sandReach * (distance + inland) - distance > Math.min(0.8, inland) * 0.8;
  };
}

export function walkShoreChains({ edges }: ReturnType<typeof traceShore>,
  visit: (chain: Edge[], span: number, loop: boolean) => void) {
  function walk(from: Joint, first: Edge) {
    if (first.seen) return;
    const chain: Edge[] = [];
    let node = from, edge: Edge | undefined = first, span = 0;
    while (edge && !edge.seen) {
      if (edge.a !== node) [edge.a, edge.b] = [edge.b, edge.a];
      edge.seen = true;
      edge.start = span;
      span += edge.length;
      chain.push(edge);
      node = edge.b;
      edge = node.edges.find(other => !other.seen);
    }
    visit(chain, span, node === from);
  }
  for (const edge of edges) walk(edge.a, edge);
}

export function shorePoint(chain: Edge[], s: number, span: number) {
  s = (s % span + span) % span;
  let a = 0, b = chain.length - 1;
  while (a < b) {
    const mid = Math.ceil((a + b) / 2);
    if (chain[mid].start <= s) a = mid; else b = mid - 1;
  }
  const e = chain[a], t = (s - e.start) / e.length;
  return [e.a.x + (e.b.x - e.a.x) * t, e.a.y + (e.b.y - e.a.y) * t] as const;
}
