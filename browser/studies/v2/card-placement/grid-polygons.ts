import type { createCardGrid, Point } from './grid';

const COAST_PADDING = 2.5;

function turn(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function hull(points: Point[]) {
  const sorted = points.sort((a, b) => a.x - b.x || a.y - b.y);
  const chain = (ordered: Point[]) => {
    const side: Point[] = [];
    for (const p of ordered) {
      while (side.length > 1 && turn(side[side.length - 2], side[side.length - 1], p) <= 0) side.pop();
      side.push(p);
    }
    return side.slice(0, -1);
  };
  return [...chain(sorted), ...chain(sorted.reverse())];
}

function bisect(poly: Point[], site: Point, x: number, y: number) {
  const nx = x - site.x, ny = y - site.y;
  const limit = (nx * nx + ny * ny) / 2;
  const distance = (p: Point) => (p.x - site.x) * nx + (p.y - site.y) * ny - limit;
  if (poly.every(p => distance(p) <= 0)) return poly;
  const clipped: Point[] = [];
  let a = poly[poly.length - 1], da = distance(a);
  for (const b of poly) {
    const db = distance(b);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      clipped.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    }
    if (db <= 0) clipped.push(b);
    a = b;
    da = db;
  }
  return clipped;
}

export function polygonBounds(poly: readonly Point[]) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const { x, y } of poly) {
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  return { left, right, top, bottom };
}

export function createCardPolygons({ labels, sites, mainland }: ReturnType<typeof createCardGrid>,
  land: Uint8Array, width: number, height: number): Point[][] {
  const edges: Point[][] = sites.map(() => []);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
    const id = labels[i];
    if (id && (!x || x === width - 1 || labels[i - 1] !== id || labels[i + 1] !== id ||
      labels[i - width] !== id || labels[i + width] !== id)) edges[id - 1].push({ x: x + 0.5, y: y + 0.5 });
  }
  return sites.map((site, index) => {
    // Pad the supported footprint, then cut back to exact shared Voronoi seams.
    // Starting from dry ground avoids unbounded outer Voronoi cells.
    const seedHull = edges[index].length > 1 ? hull(edges[index]) : edges[index];
    let poly = hull(seedHull.flatMap(({ x, y }) => [-COAST_PADDING, COAST_PADDING].flatMap(dx =>
      [-COAST_PADDING, COAST_PADDING].map(dy => ({ x: x + dx, y: y + dy })))));
    const radius = Math.max(...poly.map(p => Math.hypot(p.x - site.x, p.y - site.y)));
    for (const other of sites) {
      if (other !== site && (other.x - site.x) ** 2 + (other.y - site.y) ** 2 < 4 * radius * radius) {
        poly = bisect(poly, site, other.x, other.y);
      }
    }
    // Use nearby detached land as a guard, not as a playable site. Even a narrow
    // channel retains a complete outline on the mainland side of the islet.
    const reach = 2 * Math.max(...poly.map(p => Math.hypot(p.x - site.x, p.y - site.y)));
    const minX = Math.max(0, Math.floor(site.x - reach)), maxX = Math.min(width - 1, Math.floor(site.x + reach));
    const minY = Math.max(0, Math.floor(site.y - reach)), maxY = Math.min(height - 1, Math.floor(site.y + reach));
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const i = y * width + x;
      if (!land[i] || mainland[i]) continue;
      const guardX = Math.max(x, Math.min(x + 1, site.x));
      const guardY = Math.max(y, Math.min(y + 1, site.y));
      poly = bisect(poly, site, guardX, guardY);
    }
    return poly;
  });
}
