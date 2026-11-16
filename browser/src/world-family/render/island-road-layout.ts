import type { Point } from '../core/contracts';

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
});
export const roadLength = (points: readonly Point[]) => points.slice(1)
  .reduce((sum, point, i) => sum + distance(points[i], point), 0);

function intersection(a: Point, b: Point, c: Point, d: Point): number | undefined {
  const dx = b.x - a.x, dy = b.y - a.y, ex = d.x - c.x, ey = d.y - c.y;
  const determinant = dx * ey - dy * ex;
  if (Math.abs(determinant) < 1e-7) return undefined;
  const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / determinant;
  const u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / determinant;
  return t > 1e-7 && t < 1 - 1e-7 && u > 1e-7 && u < 1 - 1e-7 ? t : undefined;
}

function samples(points: readonly Point[], spacing: number): Point[] {
  const result = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const steps = Math.max(1, Math.ceil(distance(points[i - 1], points[i]) / spacing));
    for (let step = 1; step <= steps; step++) result.push(mix(points[i - 1], points[i], step / steps));
  }
  return result;
}

function projection(point: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x, dy = b.y - a.y, squared = dx * dx + dy * dy;
  return mix(a, b, squared ? Math.max(0, Math.min(1,
    ((point.x - a.x) * dx + (point.y - a.y) * dy) / squared)) : 0);
}

export function crossesItself(points: readonly Point[]): boolean {
  for (let i = 1; i < points.length; i++) for (let j = i + 2; j < points.length; j++) {
    if (intersection(points[i - 1], points[i], points[j - 1], points[j]) !== undefined) return true;
  }
  return false;
}

export function roundRoadCorners(
  points: readonly Point[], width: number, allowed: (a: Point, b: Point) => boolean,
  endIndex = points.length - 1,
): Point[] {
  const result = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const ab = distance(a, b), bc = distance(b, c);
    const dot = ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (ab * bc);
    let bend: Point[] | undefined;
    if (i < endIndex && dot < 0.95) {
      for (const scale of [1, 0.75, 0.5, 0.25]) {
        const trim = Math.min(width * 2, ab * 0.4, bc * 0.4) * scale;
        const from = mix(b, a, trim / ab), to = mix(b, c, trim / bc);
        const candidate = Array.from({ length: 13 }, (_, step) => {
          const t = step / 12;
          return mix(mix(from, b, t), mix(b, to, t), t);
        });
        if (allowed(result.at(-1)!, from) && candidate.slice(1).every((p, k) => allowed(candidate[k], p))
          && allowed(to, c)) { bend = candidate; break; }
      }
    }
    result.push(...(bend ?? [b]));
  }
  result.push(points.at(-1)!);
  return result.filter((point, i, all) => !i || distance(point, all[i - 1]) > 1e-7);
}

export function curveRoad(
  points: Point[], width: number, clearance: (point: Point) => number,
  allowed: (a: Point, b: Point) => boolean,
): Point[] {
  const length = roadLength(points);
  if (length < width * 12) return points;
  let relaxed = points.filter((p, i) => {
    if (!i || i === points.length - 1) return true;
    return distance(p, projection(p, points[i - 1], points[i + 1])) > 1e-7;
  });
  for (let pass = 0; pass < 3; pass++) {
    const next = [relaxed[0]];
    for (let i = 1; i < relaxed.length - 1; i++) {
      const before = relaxed[i - 1], p = relaxed[i], after = relaxed[i + 1];
      const a = mix(p, before, Math.min(0.4, width * 4 / distance(p, before)));
      const b = mix(p, after, Math.min(0.4, width * 4 / distance(p, after)));
      next.push(...(allowed(before, a) && allowed(a, b) && allowed(b, after) ? [a, b] : [p]));
    }
    next.push(relaxed.at(-1)!);
    if (!crossesItself(next)) relaxed = next;
  }
  const base = samples(relaxed, width * 2), first = base[0], last = base.at(-1)!;
  const relaxedLength = roadLength(relaxed);
  const chord = distance(first, last);
  if (chord < width * 6) return points;
  let best = points, score = -Infinity;
  for (const scale of [1, -1, 0.5, -0.5, 0]) {
    let travelled = 0;
    const offsets = base.map((point, i) => {
      if (i) travelled += distance(base[i - 1], point);
      const bow = Math.sin(Math.PI * travelled / relaxedLength) ** 2 * Math.min(width * 5, length * 0.13) * scale;
      for (const fraction of [1, 0.75, 0.5, 0.25]) {
        const offset = { x: point.x - (last.y - first.y) / chord * bow * fraction,
          y: point.y + (last.x - first.x) / chord * bow * fraction };
        if (allowed(point, offset)) return bow * fraction;
      }
      return 0;
    });
    for (let pass = 0; pass < 3; pass++) {
      const previous = [...offsets];
      for (let i = 1; i < offsets.length - 1; i++) {
        const average = (previous[i - 1] + previous[i] * 2 + previous[i + 1]) / 4;
        if (Math.abs(average) < Math.abs(offsets[i])) offsets[i] = average;
      }
    }
    const candidate = base.map((point, i) => ({
      x: point.x - (last.y - first.y) / chord * offsets[i],
      y: point.y + (last.x - first.x) / chord * offsets[i],
    }));
    candidate[0] = first;
    candidate[candidate.length - 1] = last;
    if (roadLength(candidate) > length * 1.25 || crossesItself(candidate)
      || candidate.slice(1).some((point, i) => !allowed(candidate[i], point))) continue;
    const quality = candidate.reduce((sum, point) => sum + Math.min(width * 4, clearance(point)), 0) / candidate.length
      + Math.abs(scale) * width * 0.05;
    if (quality > score) { best = candidate; score = quality; }
  }
  return best;
}

export interface SharedRoad {
  commonsEntrance: Point;
  points: readonly Point[];
}

function firstCrossing(points: readonly Point[], branches: readonly SharedRoad[]): SharedRoad | undefined {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    let first: { t: number; join: Point; branch: SharedRoad; index: number } | undefined;
    for (const branch of branches) for (let j = 1; j < branch.points.length; j++) {
      const t = intersection(a, b, branch.points[j - 1], branch.points[j]);
      if (t === undefined || first && t >= first.t) continue;
      first = { t, join: mix(a, b, t), branch, index: j };
    }
    if (first) return {
      points: [...points.slice(0, i), first.join, ...first.branch.points.slice(first.index)],
      commonsEntrance: first.branch.commonsEntrance,
    };
  }
  return undefined;
}

export function joinRoad(
  points: Point[], entrance: Point, branches: readonly SharedRoad[], width: number,
  allowed: (a: Point, b: Point) => boolean, clearance: (point: Point) => number,
  curveAllowed = allowed,
  leadLength = 0,
): SharedRoad {
  const shape = (path: Point[]) => path.length < 4 ? path
    : [...curveRoad(path.slice(0, -2), width, clearance, curveAllowed), ...path.slice(-2)];
  if (!branches.length) return { points: shape(points), commonsEntrance: entrance };
  const head = samples(points, width / 4);
  const remaining = branches.map(branch => {
    const lengths = new Float64Array(branch.points.length);
    for (let i = lengths.length - 2; i >= 0; i--) {
      lengths[i] = lengths[i + 1] + distance(branch.points[i], branch.points[i + 1]);
    }
    return lengths;
  });
  const nearRun = new Float64Array(branches.length);
  let travelled = 0;
  for (let i = 0; i < head.length; i++) {
    const point = head[i], forward = head[Math.min(i + 1, head.length - 1)];
    if (i) travelled += distance(head[i - 1], point);
    if (travelled < leadLength) continue;
    branches.forEach((branch, r) => {
      nearRun[r] = branch.points.slice(1).some((to, j) =>
        distance(point, projection(point, branch.points[j], to)) <= width * 6)
        ? nearRun[r] + (i ? distance(head[i - 1], point) : 0) : 0;
    });
    let best: { join: Point; branch: SharedRoad; index: number; gap: number } | undefined;
    for (let r = 0; r < branches.length; r++) for (let j = 1; j < branches[r].points.length; j++) {
      const branch = branches[r];
      const from = branch.points[j - 1], to = branch.points[j], join = projection(point, from, to);
      const gap = distance(point, join), dx = to.x - from.x, dy = to.y - from.y;
      const alignment = ((forward.x - point.x) * dx + (forward.y - point.y) * dy)
        / Math.max(1e-7, distance(point, forward) * distance(from, to));
      const left = distance(join, to) + remaining[r][j];
      const parallel = alignment >= Math.SQRT1_2 && left >= width * 6
        && nearRun[r] >= width * 6;
      const threshold = parallel ? width * 6 : width;
      if (gap > threshold || !allowed(point, join) || best && gap >= best.gap) continue;
      best = { join, branch, index: j, gap };
    }
    if (!best) continue;
    const { join, branch, index } = best;
    const prefix = head.slice(0, i + 1);
    const tail = [join, ...branch.points.slice(index)];
    // Round only the new branch. Existing shared geometry must remain identical.
    const incoming = prefix[Math.max(0, prefix.length - Math.ceil(width * 4))];
    const tailSamples = samples(tail, width);
    const outgoing = tailSamples[Math.min(2, tailSamples.length - 1)];
    let rounded: Point[] | undefined;
    if (incoming && outgoing) {
      const bend = Array.from({ length: 13 }, (_, step) => {
        const t = step / 12;
        return mix(mix(incoming, join, t), mix(join, outgoing, t), t);
      });
      if (bend.slice(1).every((p, k) => allowed(bend[k], p))) {
        let next = 1;
        while (next < tail.length - 1 && distance(join, tail[next]) < distance(join, outgoing) - 1e-7) next++;
        const lead = prefix.slice(0, prefix.indexOf(incoming) + 1);
        const shaped = curveRoad(lead, width, clearance,
          (a, b) => curveAllowed(a, b) && !firstCrossing([a, b], branches));
        rounded = [...shaped.slice(0, -1), ...bend, ...tail.slice(next)];
      }
    }
    const merged = (rounded && !crossesItself(rounded) ? rounded : [...prefix, ...tail])
      .filter((p, k, all) => !k || distance(p, all[k - 1]) > 1e-7);
    return firstCrossing(merged, branches) ?? { points: merged, commonsEntrance: branch.commonsEntrance };
  }
  const shaped = shape(points);
  return firstCrossing(shaped, branches) ?? { points: shaped, commonsEntrance: entrance };
}
