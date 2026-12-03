import { cliffInfluence, type CliffRun, type Point } from './cliff-guides';

export type HighPoint = Point & { label: 'H1' | 'H2' | 'H3' };
type Highland = { crest: Point; ridge: Point[]; score: number; width: number };
type GuideDomain = {
  clearance: Float32Array; width: number; step: number; inset: number; anchor: number;
  cliffs?: CliffRun[]; origin?: Point;
};

const axes = Array.from({ length: 8 }, (_, i) => {
  const angle = i * Math.PI / 8;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});

const gapWidth = 4;
const secondaryRadius = 5;
const shoulderRadius = 3;
const areaForSecond = Math.PI * (8 ** 2 + secondaryRadius ** 2) + gapWidth * 10;
const areaForShoulder = areaForSecond + Math.PI * (secondaryRadius ** 2 + shoulderRadius ** 2);

function findHighland({ clearance, width, step, inset, anchor, cliffs, origin }: GuideDomain, primary?: Highland) {
  if (anchor < 0) return {};
  const height = clearance.length / width;
  const minimum = inset + 1 / 64;
  const interior = new Uint8Array(clearance.length);
  const queue = [anchor];
  interior[anchor] = 1;
  const visit = (i: number) => {
    if (interior[i] || clearance[i] < minimum) return;
    interior[i] = 1;
    queue.push(i);
  };
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k], x = i % width;
    if (x > 0) visit(i - 1);
    if (x + 1 < width) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i + width < clearance.length) visit(i + width);
  }

  const area = queue.length * step ** 2;
  if (primary && area < areaForSecond) return { area };
  const primaryIndex = primary && Math.floor(primary.crest.y / step) * width + Math.floor(primary.crest.x / step);
  const reach = 32 / step;
  const spacing = Math.max(1, Math.round(2 / step));
  let best: Highland | undefined;
  let lowRoute: LowRoute | undefined;
  for (const i of queue) {
    const x = i % width, y = Math.floor(i / width), room = clearance[i];
    if (room * step < 5 || room < minimum || ((x % spacing || y % spacing) && i !== anchor)) continue;
    const crest = { x: (x + 0.5) * step, y: (y + 0.5) * step };
    const route = primaryIndex === undefined ? undefined
      : findLowRoute(clearance, width, step, primaryIndex, i);
    if (primary && (!route || distanceToSegment(crest, primary.ridge[0], primary.ridge[2]) < gapWidth + secondaryRadius))
      continue;
    const coast = cliffs && origin && cliffInfluence({ x: crest.x + origin.x, y: crest.y + origin.y }, cliffs);
    if (coast && coast.distance < 5) continue;
    const ridgeFloor = Math.max(minimum, room * 0.53, 3 / step);
    const trace = (axis: Point, sign: number) => {
      let ridge = 0, slope = 0, onRidge = true;
      for (let d = 0.5; d <= reach; d += 0.5) {
        const u = Math.round(x + sign * d * axis.x), v = Math.round(y + sign * d * axis.y);
        if (u < 0 || u >= width || v < 0 || v >= height) break;
        const j = v * width + u;
        const available = clearance[j];
        if (available < 1 / step) break;
        if (onRidge && interior[j] && available >= ridgeFloor) ridge = d;
        else onRidge = false;
        // A descent only counts if the ray reaches lower-clearance dry land without crossing a gap.
        if (available < ridgeFloor) slope = d;
      }
      return { ridge, slope };
    };
    const rays = axes.map(axis => [trace(axis, -1), trace(axis, 1)] as const);
    for (const [k, axis] of axes.entries()) {
      const [back, forward] = rays[k];
      const shorter = Math.min(back.ridge, forward.ridge), longer = Math.max(back.ridge, forward.ridge);
      const sides = rays[(k + 4) % axes.length];
      const descent = Math.max(sides[0].slope, sides[1].slope);
      if (longer * step < 5 || descent * step < 4) continue;
      const cliffSupport = coast && coast.axis
        ? 3 * (1 - coast.distance / 30) * Math.abs(axis.x * coast.axis.x + axis.y * coast.axis.y) : 0;
      const score = step * (0.9 * room + 0.8 * longer + 0.4 * shorter + 0.55 * descent) + cliffSupport;
      if (best && (score < best.score || (score === best.score && room * step <= best.width))) continue;
      const end = (distance: number) => ({
        x: crest.x + axis.x * distance * step, y: crest.y + axis.y * distance * step,
      });
      const a = end(-back.ridge), b = end(forward.ridge);
      if (route && primary && (
        segmentsClose(a, b, primary.ridge[0], primary.ridge[2], gapWidth)
        || segmentsClose(a, b, route.saddle, route.outlet, gapWidth / 2)
        || segmentsClose(primary.ridge[0], primary.ridge[2], route.saddle, route.outlet, gapWidth / 2)
      )) continue;
      best = { crest, ridge: [a, crest, b], score, width: room * step };
      lowRoute = route;
    }
  }
  return { best, lowRoute, area };
}

type LowRoute = { saddle: Point; outlet: Point };

function distanceToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function segmentsClose(a: Point, b: Point, c: Point, d: Point, gap: number) {
  const side = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0)
    || Math.min(distanceToSegment(a, c, d), distanceToSegment(b, c, d),
      distanceToSegment(c, a, b), distanceToSegment(d, a, b)) < gap;
}

function findLowRoute(clearance: Float32Array, width: number, step: number, a: number, b: number): LowRoute | undefined {
  const ax = a % width, ay = Math.floor(a / width);
  const dx = b % width - ax, dy = Math.floor(b / width) - ay;
  const length = Math.hypot(dx, dy);
  if (length * step < 8 + secondaryRadius + gapWidth) return;
  const ux = dx / length, uy = dy / length;
  const height = clearance.length / width;
  const sample = (x: number, y: number) => {
    const col = Math.round(x), row = Math.round(y);
    return col < 0 || col >= width || row < 0 || row >= height ? 0 : clearance[row * width + col];
  };
  const ceiling = Math.min(clearance[a], clearance[b]) - 1.5 / step;
  let lowAt = 0, low = Infinity, run = 0;
  let broadLow = false;
  for (let d = 0.5; d < length; d += 0.5) {
    const value = sample(ax + ux * d, ay + uy * d);
    if (value < 1 / step) return;
    run = value <= ceiling ? run + 0.5 : 0;
    if (run * step >= gapWidth) broadLow = true;
    if (value < low) { low = value; lowAt = d; }
  }
  if (!broadLow) return;
  const x = ax + ux * lowAt, y = ay + uy * lowAt;
  const point = (px: number, py: number) => ({ x: (px + 0.5) * step, y: (py + 0.5) * step });
  // Clearance is only a layout proxy: find an opening to lower-clearance dry land, not a stream.
  for (const side of [-1, 1]) {
    for (let d = 0.5; d * step <= 24; d += 0.5) {
      const px = x - side * uy * d, py = y + side * ux * d;
      const value = sample(px, py);
      if (value < 1 / step || value > low + 1 / step) break;
      if (d * step >= gapWidth && value <= low - 1.5 / step)
        return { saddle: point(x, y), outlet: point(px, py) };
    }
  }
}

function findShoulder({ clearance, width, step, inset, cliffs, origin }: GuideDomain, hill: Highland, route: LowRoute) {
  const sideX = hill.crest.x - route.saddle.x, sideY = hill.crest.y - route.saddle.y;
  const alongX = route.outlet.x - route.saddle.x, alongY = route.outlet.y - route.saddle.y;
  const walks = Math.hypot(alongX, alongY), flank = Math.hypot(sideX, sideY);
  let best: Point | undefined, bestScore = -Infinity;
  for (let i = 0; i < clearance.length; i++) {
    const room = clearance[i] * step;
    if (room < Math.max(inset * step, shoulderRadius + 1) || room > hill.width * 0.82) continue;
    const x = (i % width + 0.5) * step, y = (Math.floor(i / width) + 0.5) * step;
    const dx = x - hill.crest.x, dy = y - hill.crest.y;
    const reach = Math.hypot(dx, dy);
    if (reach < gapWidth + 2 * shoulderRadius || reach > hill.width || reach - room > hill.width * 0.25) continue;
    const towardGap = -(dx * sideX + dy * sideY) / flank;
    const downstream = (dx * alongX + dy * alongY) / walks;
    const edge = distanceToSegment({ x, y }, route.saddle, route.outlet);
    if (towardGap < 1 || downstream < 2 || edge < gapWidth / 2 + shoulderRadius) continue;
    if (distanceToSegment({ x, y }, hill.ridge[0], hill.ridge[2]) < shoulderRadius) continue;
    if (cliffs && origin && cliffInfluence({ x: x + origin.x, y: y + origin.y }, cliffs).distance < 4) continue;
    const score = room + 0.5 * downstream - Math.abs(edge - (gapWidth + shoulderRadius));
    if (score > bestScore) { best = { x, y }; bestScore = score; }
  }
  return best;
}

export function placeHighland(domain: GuideDomain): Highland | undefined {
  return findHighland(domain).best;
}

export function extendHighland(domain: GuideDomain, main: Highland) {
  const { best: secondary, lowRoute, area } = findHighland(domain, main);
  const shoulder = secondary && lowRoute && area !== undefined && area >= areaForShoulder
    ? findShoulder(domain, secondary, lowRoute) : undefined;
  return { secondary, shoulder, lowRoute };
}

export function chooseHighlands(candidates: Highland[]) {
  const [main, other] = [...candidates].sort((a, b) => b.score - a.score || b.width - a.width);
  return {
    main,
    secondary: main && other && other.score >= 0.72 * main.score && other.width >= 0.75 * main.width ? other : undefined,
  };
}

export function highlandLines(highland: Highland | undefined, markerRadius: number) {
  if (!highland) return new Float32Array();
  const { crest, ridge } = highland;
  const lines: number[] = [];
  for (let i = 1; i < ridge.length; i++) {
    const a = ridge[i - 1], b = ridge[i];
    if (a.x !== b.x || a.y !== b.y) lines.push(a.x, a.y, b.x, b.y);
  }
  lines.push(...markerLines(crest, Math.min(markerRadius, highland.width * 0.4)));
  return new Float32Array(lines);
}

export function markerLines({ x, y }: Point, r: number) {
  return [x - r, y, x, y - r, x, y - r, x + r, y,
    x + r, y, x, y + r, x, y + r, x - r, y];
}
