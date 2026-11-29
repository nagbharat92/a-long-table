import { animationFrame, environmentLoopTime } from './animation';
import type { WaterFoam } from './water-foam';

type Point = { x: number; y: number };
type Edge = readonly [Point, Point];
const sub = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const offset = (a: Point, b: Point, length: number) => ({ x: a.x + b.x * length, y: a.y + b.y * length });
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const normal = (a: Point) => ({ x: a.y, y: -a.x });
const unit = (a: Point) => offset({ x: 0, y: 0 }, a, 1 / Math.hypot(a.x, a.y));

export function joinShoreEdges(edges: readonly Edge[]) {
  const key = ({ x, y }: Point) => `${Math.round(x * 1e6)},${Math.round(y * 1e6)}`;
  const next = new Map(edges.map(edge => [key(edge[0]), edge]));
  const visited = new Set<Edge>();
  const loops: Point[][] = [];
  for (const first of edges) {
    if (visited.has(first)) continue;
    const points: Point[] = [];
    let edge: Edge | undefined = first;
    while (edge && !visited.has(edge)) {
      visited.add(edge);
      points.push(edge[0]);
      edge = next.get(key(edge[1]));
    }
    if (edge === first && points.length >= 3) loops.push(points);
  }
  return loops;
}

export function shoreTurn(previous: Point, corner: Point, next: Point) {
  const turn = cross(unit(sub(corner, previous)), unit(sub(next, corner)));
  return turn > 1e-6 ? 'point' : turn < -1e-6 ? 'notch' : 'straight';
}

export function drawIslandShore(ctx: CanvasRenderingContext2D, foam: WaterFoam, points: readonly Point[], elapsed: number) {
  drawJoinedShore(ctx, foam, points, { elapsed: environmentLoopTime(elapsed, foam.timing.durations), depth: 12, opacity: .86 });
}

export function drawJoinedShore(ctx: CanvasRenderingContext2D, foam: WaterFoam, points: readonly Point[],
  { elapsed, depth, opacity }: { elapsed: number; depth: number; opacity: number }) {
  const frame = foam.asset.frames![animationFrame(foam.timing, elapsed)];
  const corners = points.map((point, i) => {
    const previous = points[(i + points.length - 1) % points.length];
    const next = points[(i + 1) % points.length];
    const incoming = unit(sub(point, previous));
    const outgoing = unit(sub(next, point));
    const turn = shoreTurn(previous, point, next);
    const reach = turn === 'point' ? Math.min(depth * 1.65,
      Math.hypot(point.x - previous.x, point.y - previous.y) / 3,
      Math.hypot(point.x - next.x, point.y - next.y) / 3) : 0;
    const n = normal(incoming), m = normal(outgoing);
    const miter = offset(point, { x: n.x + m.x, y: n.y + m.y }, depth / (1 + n.x * m.x + n.y * m.y));
    return { point, incoming, outgoing, turn, reach, miter };
  });
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.imageSmoothingEnabled = false;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i], b = corners[(i + 1) % corners.length];
    const start = offset(a.point, a.outgoing, a.reach);
    const end = offset(b.point, b.incoming, -b.reach);
    const out = normal(a.outgoing);
    const outerStart = a.turn === 'notch' ? a.miter : offset(start, out, depth);
    const outerEnd = b.turn === 'notch' ? b.miter : offset(end, out, depth);
    ctx.save();
    ctx.beginPath();
    for (const [j, p] of [start, end, outerEnd, outerStart].entries()) {
      if (j === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.clip();
    ctx.translate(start.x, start.y);
    ctx.rotate(Math.atan2(a.outgoing.y, a.outgoing.x));
    ctx.drawImage(foam.image, frame.x + 81, frame.y + 52, 30, 18,
      -1, -depth, Math.hypot(end.x - start.x, end.y - start.y) + 2, depth + 1);
    ctx.restore();

    if (a.turn !== 'point') continue;
    ctx.save();
    // Fit the two axes of the source's top-left corner to the two shore edges.
    const along = a.reach / 12;
    ctx.transform(a.outgoing.x * along, a.outgoing.y * along,
      -a.incoming.x * along, -a.incoming.y * along, a.point.x, a.point.y);
    ctx.drawImage(foam.image, frame.x + 49, frame.y + 49, 32, 32, -20, -20, 32, 32);
    ctx.restore();
  }
  ctx.restore();
}
