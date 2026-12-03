import type { Point } from './geometry';
import { isValidLandmarkMapping, type LandmarkMesh } from './landmarks';

type Rgb = readonly [number, number, number];
type Feature = readonly [number, number, number, number];
type Sample = { fine: Feature; broad: Feature };
type Sampling = { sx: number; sy: number; color(x: number, y: number): Rgb | undefined };
type WingEvidence = {
  /** Fraction of uniformly spaced samples supporting a common gradient direction. */
  support: number;
  score: number;
  from: Point;
  to: Point;
};
type StructuralFit = {
  intersection: Point;
  left: WingEvidence;
  right: WingEvidence;
  directionAgreement: number;
  score: number;
  initialScore: number;
  competingScore: number;
};
export type StructuralFrontEvidence = {
  prior?: Point;
  fit?: StructuralFit;
} & (
  | { status: 'unavailable'; reason: 'no-initial-detection' }
  | { status: 'retained'; initial: Point; refined: Point; reason: 'unsupported-geometry' |
      'insufficient-bilateral-support' | 'already-aligned' | 'insufficient-improvement' |
      'competing-lines' | 'invalid-mapping' }
  | { status: 'refined'; initial: Point; refined: Point }
);

type Line = {
  slope: number;
  midY: number;
  support: number;
  score: number;
  direction: Feature;
};
type Position = Pick<Line, 'slope' | 'midY'>;

const samples = 27;
const dot = (a: Feature, b: Feature) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const subtract = (a: Feature, b: Feature): Feature => [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const luma = ([r, g, b]: Rgb) => .2126 * r + .7152 * g + .0722 * b;

/** Fit both wings near the material split; extrapolate their intersection, not the tip of a single detail. */
export function refineStructuralFront(shape: Sampling, mesh: LandmarkMesh, points: readonly Point[]):
  { points: readonly Point[]; evidence: StructuralFrontEvidence } {
  const index = (id: string) => mesh.landmarks.findIndex(landmark => landmark.id === id);
  const frontIndex = index('top-front');
  const original = points[frontIndex];
  if (!original) return { points, evidence: { status: 'unavailable', reason: 'no-initial-detection' } };
  const initial = { ...original };
  const work = (id: string) => {
    const point = points[index(id)];
    return { x: point.x / shape.sx, y: point.y / shape.sy };
  };
  const source = (p: Point): Point => ({ x: p.x * shape.sx, y: p.y * shape.sy });
  let prior: Point | undefined, fit: StructuralFit | undefined;
  const retain = (reason: Extract<StructuralFrontEvidence, { status: 'retained' }>['reason']) => ({
    points, evidence: { status: 'retained' as const, initial, refined: initial, reason, prior, fit },
  });
  if (['top-back', 'top-left', 'top-right', 'base-front'].some(id => !points[index(id)])) return retain('unsupported-geometry');
  // An affine/orthographic image of a square is a parallelogram. This is a soft prior, not a landmark.
  const a = work('top-left'), b = work('top-right'), back = work('top-back');
  const front = work('top-front'), base = work('base-front');
  const closure = { x: a.x + b.x - back.x, y: a.y + b.y - back.y };
  prior = source(closure);
  const unit = Math.min(b.x - a.x, base.y - back.y);
  const wall = base.y - front.y;
  const gap = Math.max(1, unit * .006);
  const radius = Math.min(unit * .065, wall * .42);
  if (!(radius >= gap * 3 && a.x + unit * .25 < front.x && front.x < b.x - unit * .25 &&
      a.x + unit * .25 < closure.x && closure.x < b.x - unit * .25) ||
      distance(closure, front) > unit * .095) return retain('unsupported-geometry');

  const wings = [a, b].map(outer => {
    const slopePrior = (closure.y - outer.y) / (closure.x - outer.x);
    const slopeInitial = (front.y - outer.y) / (front.x - outer.x);
    const x0 = (outer.x + front.x) / 2;
    const y0 = (outer.y + front.y) / 2;
    const yAt = (line: Position, x: number) => line.midY + line.slope * (x - x0);
    const band = Math.ceil(radius * .85);
    const columns = Array.from({ length: samples }, (_, i) => {
      const t = .19 + .69 * (i + .5) / samples;
      const x = outer.x + t * (front.x - outer.x);
      const y0 = outer.y + t * (front.y - outer.y);
      const row = (y: number): Feature | undefined => {
        const colors: Rgb[] = [];
        for (const tap of [-2, -1, 0, 1, 2]) {
          const dx = tap * gap * .8;
          const color = shape.color(x + dx, y + dx * slopePrior);
          if (!color) return;
          colors.push(color);
        }
        let l = 0, u = 0, v = 0, texture = 0;
        for (const color of colors) {
          l += luma(color);
          u += color[0] - color[1];
          v += color[2] - (color[0] + color[1]) / 2;
        }
        for (const color of colors) texture += Math.abs(luma(color) - l / colors.length);
        return [l / 5, .45 * u / 5, .45 * v / 5, .6 * texture / 5];
      };
      const profile = Array.from({ length: 2 * band + 1 }, (_, j): Sample | undefined => {
        const y = y0 + j - band;
        const above = row(y - gap), below = row(y + gap);
        const farAbove = row(y - 2 * gap), farBelow = row(y + 2 * gap);
        if (above && below && farAbove && farBelow) {
          return { fine: subtract(above, below), broad: subtract(farAbove, farBelow) };
        }
      });
      return { x, y0, profile };
    });
    const slopeRange = Math.max(.075, Math.abs(slopePrior - slopeInitial) + .035);
    const lines: Line[] = [];
    for (let j = -8; j <= 8; j++) {
      const slope = slopePrior + slopeRange * j / 8;
      if (slope * Math.sign(front.x - outer.x) < .12) continue;
      for (let dy = -band; dy <= band; dy++) {
        const line = { slope, midY: y0 + dy };
        const gradients = columns.map(col => col.profile[Math.round(yAt(line, col.x) - col.y0) + band]);
        const mean: [number, number, number, number] = [0, 0, 0, 0];
        for (const g of gradients) if (g) {
          const weight = Math.max(24, Math.hypot(...g.broad));
          for (let k = 0; k < 4; k++) mean[k] += g.broad[k] / weight;
        }
        const length = Math.hypot(...mean);
        if (length < samples * .28) continue;
        const direction: Feature = [mean[0] / length, mean[1] / length, mean[2] / length, mean[3] / length];
        const thirds = [0, 0, 0];
        let support = 0, score = 0;
        for (const [i, g] of gradients.entries()) if (g) {
          const broad = dot(g.broad, direction), fine = dot(g.fine, direction);
          if (broad < 12 || fine < 4 || broad < Math.hypot(...g.broad) * .58) continue;
          thirds[Math.floor(3 * i / samples)]++;
          support++;
          // Prefer the localized gradient, using the wider samples to reject isolated texture.
          score += (Math.min(broad, 45) + 4 * Math.min(fine, 45)) / 5;
        }
        if (support < samples * .60 || thirds.some(count => count < 4)) continue;
        const outerGap = Math.abs(yAt(line, outer.x) - outer.y);
        if (outerGap > unit * .045) continue;
        lines.push({ ...line, support: support / samples, direction,
          score: score / samples * (1 - .12 * (outerGap / (unit * .045)) ** 2) });
      }
    }
    const strongest = lines.sort((u, v) => v.score - u.score);
    // Keep distinct offsets/slopes, so a strong family cannot hide a separate plausible line.
    const bins = new Map<string, Line>();
    for (const line of strongest) {
      const key = `${Math.round((line.midY - y0) / gap)},${Math.round((line.slope - slopePrior) * 55)}`;
      if (!bins.has(key)) bins.set(key, line);
      if (bins.size >= 90) break;
    }
    return { outer, x0, yAt, lines: [...bins.values()] };
  });
  const [left, right] = wings;
  const holdRadius = Math.max(gap * 1.65, radius * .15);
  const pairs: { point: Point; l: Line; r: Line; score: number }[] = [];
  for (const l of left.lines) for (const r of right.lines) {
    const agreement = dot(l.direction, r.direction);
    if (agreement < .35) continue;
    const x = (r.midY - r.slope * right.x0 - l.midY + l.slope * left.x0) / (l.slope - r.slope);
    const point = { x, y: left.yAt(l, x) };
    if (distance(point, front) > radius || Math.abs(point.x - front.x) > unit * .023 ||
        Math.abs(point.x - closure.x) > unit * .035 || point.y >= base.y - wall * .5) continue;
    const priorDistance = distance(point, closure) / unit;
    // A weak wing must not be rescued by a much stronger one.
    const score = Math.sqrt(l.score * r.score) * (1 - Math.min(.25, priorDistance)) * (.56 + .44 * agreement);
    pairs.push({ point, l, r, score });
  }
  pairs.sort((u, v) => v.score - u.score);
  const best = pairs[0];
  if (!best) return retain('insufficient-bilateral-support');
  const initialScore = pairs.find(pair => distance(pair.point, front) <= holdRadius)?.score ?? 0;
  const competing = pairs.find(pair => {
    if (distance(pair.point, best.point) < gap * 2.8) return false;
    const dl = pair.l.midY - best.l.midY, dr = pair.r.midY - best.r.midY;
    return dl * dr > 0 && Math.min(Math.abs(dl), Math.abs(dr)) >= gap * 1.6;
  });
  const lineEvidence = (wing: typeof left, line: Line): WingEvidence => ({
    from: source({ x: wing.outer.x, y: wing.yAt(line, wing.outer.x) }),
    to: source(best.point), support: line.support, score: line.score,
  });
  fit = { intersection: source(best.point), left: lineEvidence(left, best.l), right: lineEvidence(right, best.r),
    directionAgreement: dot(best.l.direction, best.r.direction),
    score: best.score, initialScore, competingScore: competing?.score ?? 0 };
  if (distance(best.point, front) <= holdRadius) return retain('already-aligned');
  if (Math.min(best.l.support, best.r.support) < .72) return retain('insufficient-bilateral-support');
  if (best.score < 9 || best.score < initialScore * 1.055) return retain('insufficient-improvement');
  if (competing && competing.score > best.score * .93) return retain('competing-lines');

  const refined = fit.intersection;
  const next = points.map((point, i) => i === frontIndex ? refined : point);
  if (!isValidLandmarkMapping(mesh, next)) return retain('invalid-mapping');
  return { points: next, evidence: { status: 'refined', initial, refined, prior, fit } };
}
