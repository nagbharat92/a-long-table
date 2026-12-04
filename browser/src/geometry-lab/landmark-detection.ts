import { refineStructuralFront, type StructuralFrontEvidence } from './front-vertex-refinement';
import type { Point } from './geometry';
import { isValidLandmarkMapping, type LandmarkMesh } from './landmarks';
import type { ProjectionImage } from './projection';

export type LandmarkDetection = {
  points?: readonly Point[];
  review: readonly string[];
  warnings: readonly string[];
  evidence?: {
    contourSupport?: readonly number[];
    materialSupport?: readonly number[];
    structuralFront?: StructuralFrontEvidence;
    cubeFront?: {
      status: 'supported' | 'ambiguous' | 'unsupported' | 'incompatible-outline';
      prior: Point;
      outlineDisagreement: number;
      wallRatio: number;
      best?: Point;
      competing?: Point;
      scoreMargin?: number;
    };
  };
};

const alphaCut = 128;
const workLimit = 640;
const ids = ['top-back', 'top-right', 'top-front', 'top-left', 'base-right', 'base-front', 'base-left'] as const;
type Id = typeof ids[number];
type Axis = 'x' | 'y';
type Line = { axis: Axis; slope: number; intercept: number; support: number };
type Profile = readonly (number | undefined)[];
type Rgb = readonly [number, number, number];
type Edge = readonly [Id, Id];
const rim: readonly Edge[] = [
  ['top-left', 'top-back'], ['top-back', 'top-right'],
  ['base-left', 'base-front'], ['base-front', 'base-right'],
  ['top-left', 'base-left'], ['top-right', 'base-right'],
];
const joins: readonly Edge[] = [['top-left', 'top-front'], ['top-front', 'top-right']];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const at = (line: Line, u: number) => line.intercept + line.slope * u;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function contour(image: ProjectionImage) {
  const scale = Math.min(1, workLimit / Math.max(image.width, image.height));
  const w = Math.max(1, Math.round(image.width * scale)), h = Math.max(1, Math.round(image.height * scale));
  const sx = image.width / w, sy = image.height / h;
  const offset = (x: number, y: number) => 4 * (Math.floor(y * sy) * image.width + Math.floor(x * sx));
  const alpha = new Uint8Array(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) alpha[i] = image.rgba[offset(x + .5, y + .5) + 3];
  }
  const labels = new Int32Array(alpha.length), queue = new Int32Array(alpha.length);
  let label = 0, main = 0, largest = 0, runnerUp = 0;
  for (let start = 0; start < alpha.length; start++) {
    if (alpha[start] < alphaCut || labels[start]) continue;
    label++;
    let tail = 0;
    const add = (i: number) => {
      if (alpha[i] >= alphaCut && !labels[i]) {
        labels[i] = label;
        queue[tail++] = i;
      }
    };
    add(start);
    for (let head = 0; head < tail; head++) {
      const i = queue[head], x = i % w;
      if (x > 0) add(i - 1);
      if (x + 1 < w) add(i + 1);
      if (i >= w) add(i - w);
      if (i + w < alpha.length) add(i + w);
    }
    if (tail > largest) {
      runnerUp = largest;
      largest = tail;
      main = label;
    } else runnerUp = Math.max(runnerUp, tail);
  }
  if (largest < 100 || runnerUp > largest * .25) return undefined;

  const firstX = new Int32Array(h).fill(w), lastX = new Int32Array(h).fill(-1);
  const firstY = new Int32Array(w).fill(h), lastY = new Int32Array(w).fill(-1);
  let left = w, right = -1, top = h, bottom = -1;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      if (labels[i] !== main) continue;
      firstX[y] = Math.min(firstX[y], x); lastX[y] = x;
      firstY[x] = Math.min(firstY[x], y); lastY[x] = y;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  const spanX = right - left + 1, spanY = bottom - top + 1;
  if (spanX < 24 || spanY < 16 || largest < spanX * spanY * .38) return undefined;

  // The cut crosses between adjacent pixel centers. Image borders are not alpha evidence.
  const profile = (samples: Int32Array, axis: Axis, direction: number): Profile => Array.from(samples, (v, u) => {
    if (v < 0 || v >= (axis === 'x' ? h : w) || v + direction < 0 || v + direction >= (axis === 'x' ? h : w)) return;
    const i = axis === 'x' ? v * w + u : u * w + v;
    const outside = alpha[i + direction * (axis === 'x' ? w : 1)];
    if (outside >= alphaCut) return;
    return v + .5 + direction * (alpha[i] - (alphaCut - .5)) / (alpha[i] - outside);
  });
  const color = (x: number, y: number): Rgb | undefined => {
    const ix = Math.floor(x), iy = Math.floor(y);
    if (ix < 0 || ix >= w || iy < 0 || iy >= h || labels[iy * w + ix] !== main) return;
    const i = offset(ix + .5, iy + .5);
    if (image.rgba[i + 3] < 180) return;
    return [image.rgba[i], image.rgba[i + 1], image.rgba[i + 2]];
  };
  return {
    w, h, sx, sy, left, top, spanX, spanY, color,
    profiles: [profile(firstY, 'x', -1), profile(lastY, 'x', 1),
      profile(firstX, 'y', -1), profile(lastX, 'y', 1)],
  };
}
type Contour = NonNullable<ReturnType<typeof contour>>;

/** Robust line consensus, not a fit to extreme pixels. Each third must contribute to a line. */
function fitProfile(profile: Profile, axis: Axis, from: number, to: number, slopeMin: number, slopeMax: number,
  tolerance: number, near?: Line, radius = Infinity): Line | undefined {
  const bins: { u: number; v: number; third: number }[] = [];
  const count = Math.min(56, Math.floor(to - from));
  if (count < 6) return;
  for (let i = 0; i < count; i++) {
    const index = Math.floor(from + (to - from) * ((i + .5) / count));
    const u = index + .5, v = profile[index];
    if (v !== undefined && (!near || Math.abs(v - at(near, u)) <= radius)) {
      bins.push({ u, v, third: Math.floor(i * 3 / count) });
    }
  }
  let best: { inliers: typeof bins; error: number } | undefined;
  for (let i = 0; i < bins.length; i++) {
    const a = bins[i];
    for (let j = i + 1; j < bins.length; j++) {
      const b = bins[j];
      if (b.u - a.u < (to - from) * .35) continue;
      const slope = (b.v - a.v) / (b.u - a.u);
      if (slope < slopeMin || slope > slopeMax) continue;
      let error = 0;
      const inliers = bins.filter(({ u, v }) => {
        const d = Math.abs(v - (a.v + slope * (u - a.u)));
        if (d > tolerance) return false;
        error += d * d;
        return true;
      });
      if (inliers.length < count * .60 || [0, 1, 2].some(third =>
        inliers.filter(bin => bin.third === third).length < Math.max(1, count * .105))) continue;
      if (!best || inliers.length > best.inliers.length ||
          (inliers.length === best.inliers.length && error < best.error)) best = { inliers, error };
    }
  }
  if (!best) return;
  const n = best.inliers.length;
  const u = best.inliers.reduce((sum, p) => sum + p.u, 0) / n;
  const v = best.inliers.reduce((sum, p) => sum + p.v, 0) / n;
  const slope = best.inliers.reduce((sum, p) => sum + (p.u - u) * (p.v - v), 0) /
    best.inliers.reduce((sum, p) => sum + (p.u - u) ** 2, 0);
  if (slope < slopeMin || slope > slopeMax) return;
  return { axis, slope, intercept: v - slope * u, support: n / count };
}

function intersection(a: Line, b: Line): Point | undefined {
  if (a.axis === 'y') return b.axis === 'x' ? intersection(b, a) : undefined;
  if (b.axis === 'x') {
    const delta = a.slope - b.slope;
    if (Math.abs(delta) < .07) return;
    const x = (b.intercept - a.intercept) / delta;
    return { x, y: at(a, x) };
  }
  const delta = 1 - a.slope * b.slope;
  if (Math.abs(delta) < .25) return;
  const x = (b.intercept + b.slope * a.intercept) / delta;
  return { x, y: at(a, x) };
}

const anchorLine = (a: Point, b: Point, axis: Axis): Line => {
  const other = axis === 'x' ? 'y' : 'x';
  const slope = (b[other] - a[other]) / (b[axis] - a[axis]);
  return { axis, slope, intercept: a[other] - slope * a[axis], support: 0 };
};
const magnitude = (v: Rgb) => Math.hypot(...v);
const dot = (a: Rgb, b: Rgb) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
type MaterialLine = Line & { direction: Rgb; strength: number; score: number };
type MaterialPair = { point: Point; left: MaterialLine; right: MaterialLine; centerSupport: number; score: number };

function cubeFrontPrior(fit: ReadonlyMap<Id, Point>, unit: number, expectedWallToTop: number) {
  const left = fit.get('top-left')!, right = fit.get('top-right')!, back = fit.get('top-back')!;
  const lowLeft = fit.get('base-left')!, lowRight = fit.get('base-right')!, lowFront = fit.get('base-front')!;
  // The same corner can be predicted independently by closing the top parallelogram
  // or subtracting the extruded wall vectors from the fitted base tip.
  const prior = { x: left.x + right.x - back.x, y: left.y + right.y - back.y };
  const wallLeft = { x: lowFront.x + left.x - lowLeft.x, y: lowFront.y + left.y - lowLeft.y };
  const wallRight = { x: lowFront.x + right.x - lowRight.x, y: lowFront.y + right.y - lowRight.y };
  const outlineDisagreement = Math.max(distance(prior, wallLeft), distance(prior, wallRight),
    distance(wallLeft, wallRight)) / unit;
  const wallRatio = (lowFront.y - prior.y) / (prior.y - back.y) / expectedWallToTop;
  const search = Math.min(unit * .065, (lowFront.y - prior.y) * .22);
  const supports = (pair: MaterialPair) => distance(pair.point, prior) <= search &&
    Math.abs(at(pair.left, left.x) - left.y) <= unit * .045 &&
    Math.abs(at(pair.right, right.x) - right.y) <= unit * .045;
  const weight = (point: Point) => 1 - .35 * (distance(point, prior) / search) ** 2;
  return { prior, outlineDisagreement, wallRatio, supports, weight };
}

function materialProfiles(shape: Contour, from: number, to: number, gap: number, samples: number) {
  return Array.from({ length: samples }, (_, i) => {
    const x = from + (to - from) * ((i + .5) / samples);
    const data: ({ broad: Rgb; fine: Rgb } | undefined)[] = new Array(shape.h);
    const row = (y: number): Rgb | undefined => {
      const a = shape.color(x - gap * .5, y), b = shape.color(x, y), c = shape.color(x + gap * .5, y);
      if (!a || !b || !c) return;
      const r = (a[0] + b[0] + c[0]) / 3, g = (a[1] + b[1] + c[1]) / 3, bAvg = (a[2] + b[2] + c[2]) / 3;
      // Separate brightness from hue so light and dark rock can support the same material change.
      return [(r + 2 * g + bAvg) * .30, (g - r) * 2, bAvg - (r + g) / 2];
    };
    const rows = Array.from({ length: shape.h }, (_, y) => row(y + .5));
    const fine = Math.max(1, Math.round(gap * .4));
    for (let y = gap * 2; y + gap * 2 < shape.h; y++) {
      const a = rows[y - gap], b = rows[y - gap * 2], c = rows[y + gap], d = rows[y + gap * 2];
      const e = rows[y - fine], f = rows[y + fine];
      if (!a || !b || !c || !d || !e || !f) continue;
      data[y] = {
        broad: [(a[0] + b[0] - c[0] - d[0]) / 2, (a[1] + b[1] - c[1] - d[1]) / 2,
          (a[2] + b[2] - c[2] - d[2]) / 2],
        fine: [e[0] - f[0], e[1] - f[1], e[2] - f[2]],
      };
    }
    return { x, data };
  });
}

function materialLines(shape: Contour, fit: ReadonlyMap<Id, Point>, base: readonly Line[],
  estimates?: ReadonlyMap<Id, Point>, radius = Infinity, cube?: ReturnType<typeof cubeFrontPrior>) {
  const front = fit.get('base-front')!;
  const peak = fit.get('top-back')!;
  const unit = Math.min(shape.spanX, shape.spanY);
  const gap = Math.max(1, Math.round(unit * .013));
  const centerX = front.x;
  const estimate = estimates?.get('top-front');
  const center = materialProfiles(shape, centerX - shape.spanX * .05, centerX + shape.spanX * .05, gap, 13);
  const sideCandidates = joins.map(([a, b], side) => {
    const outer = fit.get(side === 0 ? a : b)!;
    const half = centerX - outer.x;
    const columns = materialProfiles(shape, outer.x + half * .19, outer.x + half * .89, gap, 27);
    const dir = side === 0 ? 1 : -1;
    const bottom = base[side];
    const slopeRange = Math.max(.19, Math.abs(bottom.slope) * .61);
    const slopeStep = Math.max(.008, gap / Math.abs(half) / 3);
    const lower = Math.max(outer.y + unit * .075, peak.y + unit * .25);
    const upper = front.y - Math.max(gap * 3, unit * .025);
    const lines: MaterialLine[] = [];
    for (let slope = bottom.slope - slopeRange; slope <= bottom.slope + slopeRange; slope += slopeStep) {
      if (slope * dir < .08) continue;
      const nearY = estimate && estimate.y + slope * (centerX - estimate.x);
      const from = nearY === undefined ? lower : Math.max(lower, nearY - radius);
      const to = nearY === undefined ? upper : Math.min(upper, nearY + radius);
      for (let y = Math.floor(from) + .5; y <= to; y++) {
        const intercept = y - slope * centerX;
        if (cube && (Math.abs(slope * outer.x + intercept - outer.y) > unit * .045 ||
            Math.abs(slope * cube.prior.x + intercept - cube.prior.y) > unit * .095)) continue;
        const changes = columns.map(col => {
          const row = col.x * slope + intercept;
          if (at(bottom, col.x) - row < gap * 3) return;
          return col.data[Math.floor(row)];
        });
        const mean = changes.reduce<[number, number, number]>((sum, change) => {
          if (change) {
            const weight = Math.max(28, magnitude(change.broad));
            for (let c = 0; c < 3; c++) sum[c] += change.broad[c] / weight;
          }
          return sum;
        }, [0, 0, 0]);
        const length = magnitude(mean);
        if (length < columns.length * .32) continue;
        const direction: Rgb = [mean[0] / length, mean[1] / length, mean[2] / length];
        const groups = [0, 0, 0];
        let support = 0, signal = 0, localization = 0;
        for (let i = 0; i < changes.length; i++) {
          const change = changes[i];
          if (!change) continue;
          const contrast = dot(change.broad, direction);
          if (contrast < 12 || contrast < magnitude(change.broad) * .52) continue;
          groups[Math.floor(i * 3 / changes.length)]++;
          support++;
          signal += Math.min(contrast, 48); // One high-contrast rock cannot stand in for the whole lip.
          localization += clamp(dot(change.fine, direction), 0, 48);
        }
        if (groups.some(group => group < 3) || support < columns.length * .55) continue;
        const strength = signal / support;
        const score = (signal + localization * .45) / columns.length * (length / columns.length) ** .5;
        lines.push({ axis: 'x', slope, intercept, support: support / columns.length, direction, strength, score });
      }
    }
    // Keep distinct candidate heights; otherwise one broad peak crowds out alternative transitions.
    const strongest = new Map<number, typeof lines[number]>();
    for (const line of lines.sort((a, b) => b.score - a.score)) {
      const bin = Math.floor(at(line, centerX) / 2) * 1000 + Math.round((line.slope + 3) * 25);
      if (!strongest.has(bin)) strongest.set(bin, line);
      if (strongest.size === 72) break;
    }
    return [...strongest.values()];
  });

  const [left, right] = sideCandidates;
  const pairs: MaterialPair[] = [];
  const maxX = shape.spanX * .10;
  for (const l of left) {
    for (const r of right) {
      const point = intersection(l, r);
      if (!point || Math.abs(point.x - centerX) > maxX ||
          point.y >= front.y - gap * 2 || point.y < peak.y + unit * .25) continue;
      if (estimate && distance(point, estimate) > radius) continue;
      const centerSupport = center.reduce((sum, { x, data }) => {
        const line = x < point.x ? l : r;
        const change = data[Math.floor(at(line, x))];
        if (!change) return sum;
        return sum + clamp(dot(change.broad, line.direction), 0, 48) +
          .45 * clamp(dot(change.fine, line.direction), 0, 48);
      }, 0) / center.length;
      const score = (l.score + r.score) * (1 - .26 * (Math.abs(point.x - centerX) / maxX) ** 2) + centerSupport * .65;
      const pair = { point, left: l, right: r, centerSupport, score };
      if (!cube || cube.supports(pair)) pairs.push(cube ? { ...pair, score: score * cube.weight(point) } : pair);
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const best = pairs[0];
  if (!best) return {};
  const leftMid = (fit.get('top-left')!.x + centerX) / 2;
  const rightMid = (fit.get('top-right')!.x + centerX) / 2;
  const distinct = Math.max(gap * (cube ? 2 : 3), unit * (cube ? .025 : .05));
  // Two materially separate ridges disagree along both wings, not merely at their extrapolated tip.
  const competing = pairs.find(pair => {
    const dl = at(pair.left, leftMid) - at(best.left, leftMid);
    const dr = at(pair.right, rightMid) - at(best.right, rightMid);
    return dl * dr > 0 && Math.min(Math.abs(dl), Math.abs(dr)) > distinct;
  });
  if (competing && competing.score >= best.score * .91) return { best, competing, ambiguous: true } as const;
  const uncertain = best.centerSupport < 18 || pairs.some(pair => pair.score > best.score * .96 &&
    distance(pair.point, best.point) > distinct);
  return { best, competing, uncertain };
}

function solve(image: ProjectionImage, mesh: LandmarkMesh, estimates?: readonly Point[]): LandmarkDetection {
  const review = new Set<string>();
  const warnings: string[] = [];
  const finish = (points?: readonly Point[], evidence?: LandmarkDetection['evidence']): LandmarkDetection => ({
    ...(points ? { points } : {}),
    review: mesh.landmarks.map(({ id }) => id).filter(id => review.has(id)), warnings, evidence,
  });
  const reject = (warning: string, landmarks = mesh.landmarks.map(({ id }) => id)) => {
    warnings.push(warning);
    landmarks.forEach(id => review.add(id));
    return finish();
  };
  if (mesh.landmarks.length !== ids.length || !ids.every(id => mesh.landmarks.some(point => point.id === id)) ||
      !isValidLandmarkMapping(mesh, mesh.initial)) return reject('Landmark detection requires a square slab with visible sides.');
  if (!Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height) || image.width < 1 || image.height < 1 ||
      image.rgba.length !== image.width * image.height * 4) return reject('The source pixel data is incomplete.');
  if (estimates && !isValidLandmarkMapping(mesh, estimates)) return reject('The supplied landmark estimates are not a valid mesh.');

  const shape = contour(image);
  if (!shape) return reject('No single slab-sized alpha silhouette was found.');
  const prior = new Map(mesh.landmarks.map(({ id, destination }) => [id, destination]));
  const near = estimates && new Map(mesh.landmarks.map(({ id }, index) =>
    [id as Id, { x: estimates[index].x / shape.sx, y: estimates[index].y / shape.sy }]));
  const { spanX, spanY, left, profiles } = shape;
  const unit = Math.min(spanX, spanY);
  const radius = Math.max(3, unit * .075);
  const tolerance = Math.max(1.05, unit * .012);
  const leftX = prior.get('top-left')!.x, priorW = prior.get('top-right')!.x - leftX;
  const priorH = prior.get('base-front')!.y - prior.get('top-back')!.y;
  const lines: (Line | undefined)[] = [];
  for (const [i, [a, b]] of rim.entries()) {
    const p = prior.get(a)!, q = prior.get(b)!;
    const axis = i < 4 ? 'x' : 'y';
    const hint = near && anchorLine(near.get(a)!, near.get(b)!, axis);
    let start: number, end: number, min: number, max: number;
    if (axis === 'x') {
      start = near?.get(a)!.x ?? left + spanX * (p.x - leftX) / priorW;
      end = near?.get(b)!.x ?? left + spanX * (q.x - leftX) / priorW;
      const slope = (q.y - p.y) / (q.x - p.x) * (spanY / priorH) / (spanX / priorW);
      min = Math.min(slope * .26, slope * 2.25);
      max = Math.max(slope * .26, slope * 2.25);
    } else {
      const x = left + spanX * (i === 4 ? .03 : .97);
      const top = lines[i - 4], base = lines[i - 2];
      start = near?.get(a)!.y ?? (top ? at(top, x) : 0);
      end = near?.get(b)!.y ?? (base ? at(base, x) : 0);
      min = -.30;
      max = .30;
    }
    // Opposite small endpoint errors can tilt a short wall sharply; constrain its position, not its estimated angle.
    const inset = (end - start) * (axis === 'x' ? .19 : .23);
    const line = fitProfile(profiles[i < 4 ? Math.floor(i / 2) : i - 2],
      axis, start + inset, end - inset, min, max, tolerance, hint, radius);
    lines.push(line);
    if (!line || line.support < .77) {
      review.add(a);
      review.add(b);
    }
  }
  const evidence: NonNullable<LandmarkDetection['evidence']> = { contourSupport: lines.map(line => line?.support ?? 0) };
  if (lines.some(line => !line)) {
    warnings.push(near ? 'The slab outline is not supported near the estimates.' : 'The alpha outline does not support six slab edges.');
    review.add('top-front');
    return finish(undefined, evidence);
  }
  const [tl, tr, bl, br, l, r] = lines as Line[];
  const fit = new Map<Id, Point>();
  const corners = [
    ['top-back', tl, tr], ['top-left', tl, l], ['top-right', tr, r],
    ['base-left', bl, l], ['base-right', br, r], ['base-front', bl, br],
  ] as const;
  for (const [id, a, b] of corners) {
    const point = intersection(a, b);
    if (!point || point.x < -tolerance || point.x > shape.w + tolerance ||
        point.y < -tolerance || point.y > shape.h + tolerance ||
        (near && distance(point, near.get(id)!) > radius)) {
      review.add(id);
    } else {
      fit.set(id, point);
    }
  }
  if (fit.size !== corners.length) {
    warnings.push('The outline intersections are outside the supported landmark neighborhood.');
    review.add('top-front');
    return finish(undefined, evidence);
  }
  // Shallow legacy references have too little vertical separation for this search band.
  const wallFraction = (prior.get('base-front')!.y - prior.get('top-front')!.y) / priorH;
  const cube = !near && wallFraction >= .4 ? cubeFrontPrior(fit, unit, wallFraction / (1 - wallFraction)) : undefined;
  // Authored cubes can have visibly foreshortened walls; the bundled Island art is about .54–.56.
  const compatible = cube && cube.outlineDisagreement <= .085 && cube.wallRatio >= .48 && cube.wallRatio <= 1.45;
  const source = (p: Point): Point => ({ x: p.x * shape.sx, y: p.y * shape.sy });
  const { best, competing, ambiguous, uncertain } = compatible
    ? materialLines(shape, fit, [bl, br], undefined, Infinity, cube)
    : materialLines(shape, fit, [bl, br], near, near ? radius : Infinity);
  if (cube) evidence.cubeFront = {
    status: !compatible ? 'incompatible-outline' : ambiguous ? 'ambiguous' : best ? 'supported' : 'unsupported',
    prior: source(cube.prior), outlineDisagreement: cube.outlineDisagreement, wallRatio: cube.wallRatio,
    best: best && source(best.point), competing: competing && source(competing.point),
    scoreMargin: best && competing ? 1 - competing.score / best.score : undefined,
  };
  if (!best || ambiguous) {
    review.add('top-front');
    warnings.push(cube && !compatible ? 'The alpha outline departs from the expected cube projection. Check the structural landmarks.' :
      ambiguous ? 'More than one material transition could be the front top edge.' :
      'No continuous material transition separates the front top from the walls.');
    return finish(undefined, evidence);
  }
  if (cube && !compatible) {
    review.add('top-front');
    warnings.push('The alpha outline departs from the expected cube projection. Check the structural landmarks.');
  }
  fit.set('top-front', best.point);
  if (uncertain) review.add('top-front');
  for (const [id, line] of [['top-left', best.left], ['top-right', best.right]] as const) {
    const outer = fit.get(id)!;
    if (Math.abs(at(line, outer.x) - outer.y) > unit * .08) review.add(id);
    if (line.support < .72 || line.strength < 22) review.add('top-front');
  }
  const points = mesh.landmarks.map(({ id }) => {
    const p = fit.get(id as Id)!;
    return source(p);
  });
  if (!isValidLandmarkMapping(mesh, points)) return reject('The observed edges do not form a valid landmark mesh.');
  if (review.size) warnings.push('Check the marked landmarks: the outline or material transition is less conclusive there.');
  const baseline = { ...evidence, materialSupport: [best.left.support, best.right.support] };
  if (estimates || cube) return finish(points, baseline);
  const structural = refineStructuralFront(shape, mesh, points);
  return finish(structural.points, { ...baseline, structuralFront: structural.evidence });
}

/** Detect all seven supported landmarks in continuous original-image pixels. */
export function detectLandmarks(image: ProjectionImage, mesh: LandmarkMesh): LandmarkDetection {
  const result = solve(image, mesh);
  return result.points || result.evidence?.cubeFront ? result : { ...result, evidence: { ...result.evidence,
    structuralFront: { status: 'unavailable', reason: 'no-initial-detection' } } };
}

/** Refine only against evidence near the supplied landmarks; never replace them with a global fit. */
export function refineLandmarks(image: ProjectionImage, mesh: LandmarkMesh, estimates: readonly Point[]): LandmarkDetection {
  return solve(image, mesh, estimates);
}
