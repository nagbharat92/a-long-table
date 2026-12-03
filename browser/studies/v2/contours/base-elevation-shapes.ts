import { cliffInfluence, type CliffRun, type Point } from './cliff-guides';
import type { TopographyBank } from './topography';

type Station = Point & { height: number };
type Path = readonly Station[];
export type ElevationShape = { crest: Path; spur?: Path; valley?: Path; width: number };
type Highland = { crest: Point; ridge: readonly Point[]; width: number };
type LowRoute = { saddle: Point; outlet: Point };

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mix = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max));
const station = (point: Point, height: number): Station => ({ ...point, height });

function direction(a: Point, b: Point) {
  const length = distance(a, b) || 1;
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

function offset(p: Point, d: Point, amount: number) {
  return { x: p.x + d.x * amount, y: p.y + d.y * amount };
}

function segments(path: readonly Point[]) {
  return path.slice(1).map((b, i) => ({ a: path[i], b, length: distance(path[i], b) }));
}

export function elevationGuideLines(path: Path | undefined, dashed = false) {
  if (!path) return new Float32Array();
  const points: number[] = [];
  for (const { a, b, length } of segments(path)) {
    const count = dashed ? Math.ceil(length / 3.5) : 1;
    for (let i = 0; i < count; i++) {
      for (const t of [i / count, (i + (dashed ? 0.62 : 1)) / count]) {
        const p = mix(a, b, t);
        points.push(p.x, p.y);
      }
    }
  }
  return Float32Array.from(points);
}

export function fitElevationShape(
  bank: TopographyBank,
  main: Highland,
  isDryBank: (point: Point) => boolean,
  seed: number,
  cliffs: CliffRun[],
  options: { secondary?: Highland; outlet?: LowRoute; shoulder?: Point; relativeHeight?: number } = {},
) {
  const { clearance, origin, step, width } = bank;
  const { secondary, outlet, shoulder, relativeHeight = 1 } = options;
  function room({ x, y }: Point) {
    const col = Math.floor((x - origin.x) / step), row = Math.floor((y - origin.y) / step);
    if (col < 0 || col >= width || row < 0 || row >= clearance.length / width) return 0;
    return clearance[row * width + col] * step;
  }
  function fits(path: readonly Point[], setback: number) {
    return segments(path).every(({ a, b, length }) => {
      if (length < step) return false;
      const count = Math.ceil(length / (step / 2));
      for (let i = 0; i <= count; i++) {
        const point = mix(a, b, i / count);
        if (room(point) < setback || !isDryBank(point)) return false;
      }
      return true;
    });
  }
  const ridgeSetback = Math.max(6, step * 3);
  const peak = relativeHeight * clamp(main.width / 29, 0.28, 1);
  const ends = main.ridge.filter(p => distance(p, main.crest) >= step * 3);
  const [a, b] = ends;
  if (!a || !fits([a, main.crest], ridgeSetback)) return;
  const end = b && fits([main.crest, b], ridgeSetback) ? b : undefined;
  if (distance(a, main.crest) + (end ? distance(end, main.crest) : 0) < step * 7) return;

  const sign = (Math.imul(seed ^ (Math.floor(main.crest.x) << 12), 0x45d9f3b) >>> 30) % 2 ? 1 : -1;
  const bend = (p: Point, q: Point, side: number) => {
    const heading = direction(p, q), middle = mix(p, q, 0.53);
    const across = { x: -heading.y, y: heading.x };
    const amount = Math.min(main.width * 0.23, distance(p, q) * 0.24);
    for (const shift of [side * amount, -side * amount, side * amount * 0.5, 0]) {
      const candidate = offset(middle, across, shift);
      if (fits([p, candidate, q], ridgeSetback)) return candidate;
    }
  };
  const wing = (p: Point, q: Point, h: number, side: number) => {
    const mid = bend(p, q, side);
    return mid ? [station(mid, h * 0.68), station(q, h * 0.21)] : [station(q, h * 0.21)];
  };
  const offValley = (path: Path, start: Point, end: Point) => {
    const heading = direction(start, end), length = distance(start, end);
    return segments(path).every(({ a, b, length: section }) => {
      const count = Math.ceil(section / step);
      return Array.from({ length: count + 1 }, (_, i) => mix(a, b, i / count)).every(p => {
        const along = clamp((p.x - start.x) * heading.x + (p.y - start.y) * heading.y, 0, length);
        return distance(p, offset(start, heading, along)) >= 8;
      });
    });
  };

  let crest: Station[] = [
    ...wing(main.crest, a, peak, sign).reverse(), station(main.crest, peak),
    ...(end ? wing(main.crest, end, peak, -sign) : []),
  ];
  let valley: Station[] | undefined, spur: Station[] | undefined, saddle: Point | undefined;
  const markers: (Point & { label: string })[] = [{ ...main.crest, label: relativeHeight < 1 ? 'H2: Lower ridge' : 'H1: Crest' }];

  if (secondary && outlet && peak >= 0.65 && secondary.width >= 12) {
    const heading = direction(outlet.saddle, outlet.outlet);
    // Keep the high connection behind the head of the valley, not on its floor.
    const saddlePoint = [14, 11, 9].map(n => offset(outlet.saddle, heading, -n)).find(p =>
      fits([main.crest, p, secondary.crest], ridgeSetback));
    const exitStart = offset(outlet.saddle, heading, -1.5);
    let exit: Point | undefined;
    for (let d = step; d <= 48; d += step) {
      const point = offset(exitStart, heading, d);
      if (!fits([exitStart, point], Math.max(step * 2, 4))
          || cliffInfluence(point, cliffs).distance < 3) break;
      if (d >= 7 && room(point) <= 7) { exit = point; break; }
    }
    if (saddlePoint && exit) {
      const otherPeak = peak * clamp(secondary.width / main.width, 0.52, 0.69);
      const outer = ends.reduce((best, p) => distance(p, saddlePoint) > distance(best, saddlePoint) ? p : best, a);
      const tail = [...secondary.ridge].sort((p, q) => distance(q, saddlePoint) - distance(p, saddlePoint))
        .find(p => (p.x - secondary.crest.x) * (secondary.crest.x - saddlePoint.x)
            + (p.y - secondary.crest.y) * (secondary.crest.y - saddlePoint.y) > 0
          && fits([secondary.crest, p], ridgeSetback));
      const withBends = (left?: Point, right?: Point) => [
        ...wing(main.crest, outer, peak, sign).reverse(), station(main.crest, peak),
        ...(left ? [station(left, peak * 0.72)] : []),
        station(saddlePoint, otherPeak * 0.64),
        ...(right ? [station(right, otherPeak * 0.80)] : []),
        station(secondary.crest, otherPeak),
        ...(tail ? wing(secondary.crest, tail, otherPeak, -sign) : []),
      ];
      const linked = [
        withBends(bend(main.crest, saddlePoint, sign), bend(saddlePoint, secondary.crest, -sign)),
        withBends(bend(main.crest, saddlePoint, -sign), bend(saddlePoint, secondary.crest, sign)),
        withBends(),
      ].find(path => offValley(path, exitStart, exit));
      if (linked) {
        saddle = saddlePoint;
        crest = linked;
        valley = [station(exitStart, otherPeak * 0.39), station(mix(exitStart, exit, 0.55), otherPeak * 0.15), station(exit, 0)];
        markers.push({ ...saddlePoint, label: 'Saddle' }, { ...secondary.crest, label: 'H2: Lower summit' }, { ...exit, label: 'Valley outlet' });
      }
    }
  }

  if (valley && saddle && main.width >= 24) {
    const [head, , exit] = valley;
    const valleyHeading = direction(head, exit);
    const outer = { x: -valleyHeading.y, y: valleyHeading.x };
    const anchors = crest.slice(1, -1).filter(p => p.height > peak * 0.45 && distance(p, head) >= 13);
    for (const attachment of anchors.sort((a, b) => distance(a, head) - distance(b, head))) {
      const candidates = [
        ...(shoulder ? [shoulder] : []),
        offset(attachment, outer, main.width * 0.43),
        offset(attachment, outer, -main.width * 0.43),
      ];
      const tip = candidates.find(p => distance(p, attachment) >= 10 && distance(p, attachment) <= main.width
        && crest.every(knot => distance(knot, p) >= 8) && fits([attachment, p], ridgeSetback)
        && offValley([attachment, station(p, 0)], head, exit));
      if (!tip) continue;
      spur = [attachment, station(tip, Math.min(peak * 0.20, attachment.height * 0.40))];
      markers.push({ ...tip, label: 'Lower spur' });
      break;
    }
  }
  const shape: ElevationShape = { crest, spur, valley, width: main.width };
  return { shape, markers };
}
