import type { Point } from './geometry';
import type { LandmarkRegistration } from './landmark-registration';
import { artworkFit, type ProjectionReference, type Registration } from './projection';

type Triangle = readonly [number, number, number];
type Edge = readonly [number, number];
type Bounds = { left: number; top: number; right: number; bottom: number };
type Location = { triangle: Triangle; u: number; v: number };
type ContinuousSample = {
  mapSource: (x: number, y: number) => Point | undefined;
  vertices: readonly Point[];
  material: readonly Point[];
};

export type ContinuousMesh = {
  readonly triangles: readonly Triangle[];
  /** One vertex index per structural annotation, in registration order. */
  readonly constraints: readonly number[];
  readonly rest: readonly Point[];
  readonly corrected: readonly Point[];
  readonly source: readonly Point[];
  readonly materialLocations: readonly Location[];
  readonly artwork: Readonly<{ width: number; height: number }>;
  readonly fit: ReturnType<typeof artworkFit>;
  readonly bounds: Bounds;
};

const MIN_AREA = 1e-11; // Twice the area in a coordinate system with a unit long edge.
const PIN_SPACING = 1e-6;
const GRID_SPACING = .065;
const mix = (a: Point, b: Point, t: number): Point =>
  ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const delta = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const area = (a: Point, b: Point, c: Point) => cross(delta(b, a), delta(c, a));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const finite = (p: Point) => Number.isFinite(p?.x) && Number.isFinite(p?.y);
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const edgeKey = (a: number, b: number) => a < b ? `${a}:${b}` : `${b}:${a}`;

function inCircumcircle(p: Point, a: Point, b: Point, c: Point) {
  const u = delta(a, p), v = delta(b, p), w = delta(c, p);
  const term = (s: Point, t: Point, r: Point) => (s.x * s.x + s.y * s.y) * cross(t, r);
  const x = term(u, v, w), y = term(v, w, u), z = term(w, u, v);
  return x + y + z > 16 * Number.EPSILON * (Math.abs(x) + Math.abs(y) + Math.abs(z));
}

/** Insert strictly interior sites into the Delaunay triangulation of the four fixed corners. */
function triangulate(points: readonly Point[]): Triangle[] | undefined {
  let triangles: Triangle[] = [[0, 1, 2], [0, 2, 3]];
  for (let i = 4; i < points.length; i++) {
    const rim = new Map<string, [number, number]>();
    const kept: Triangle[] = [];
    for (const t of triangles) {
      const [a, b, c] = t;
      if (!inCircumcircle(points[i], points[a], points[b], points[c])) {
        kept.push(t);
        continue;
      }
      for (const [j, k] of [[a, b], [b, c], [c, a]]) {
        const key = edgeKey(j, k);
        if (!rim.delete(key)) rim.set(key, [j, k]);
      }
    }
    if (rim.size < 3) return undefined;
    const successors = new Map(rim.values());
    const first = successors.keys().next().value!;
    let next = first;
    for (let count = 0; count < rim.size; count++) {
      const successor = successors.get(next);
      if (successor === undefined || (successor === first) !== (count === rim.size - 1)) return undefined;
      next = successor;
    }
    for (const [a, b] of rim.values()) {
      if (!(area(points[a], points[b], points[i]) > MIN_AREA)) return undefined;
      kept.push([a, b, i]);
    }
    triangles = kept;
  }
  // Euler's count for this disk (four boundary vertices). Fail closed on numerical degeneracy.
  return triangles.length === 2 * points.length - 6 ? triangles : undefined;
}

function crosses(a: Point, b: Point, c: Point, d: Point) {
  const opposite = (p: number, q: number) => (p > MIN_AREA && q < -MIN_AREA) || (p < -MIN_AREA && q > MIN_AREA);
  return opposite(area(a, b, c), area(a, b, d)) && opposite(area(c, d, a), area(c, d, b));
}

function triangulatePolygon(polygon: number[], points: readonly Point[], output: Triangle[]) {
  while (polygon.length > 3) {
    let ear = -1;
    for (let i = 0; i < polygon.length; i++) {
      const previous = (i + polygon.length - 1) % polygon.length, next = (i + 1) % polygon.length;
      const a = points[polygon[previous]], b = points[polygon[i]], c = points[polygon[next]];
      if (!(area(a, b, c) > MIN_AREA)) continue;
      if (polygon.some((index, j) => j !== previous && j !== i && j !== next &&
          area(a, b, points[index]) >= -MIN_AREA && area(b, c, points[index]) >= -MIN_AREA &&
          area(c, a, points[index]) >= -MIN_AREA)) continue;
      output.push([polygon[previous], polygon[i], polygon[next]]);
      ear = i;
      break;
    }
    if (ear < 0) return false;
    polygon.splice(ear, 1);
  }
  const [a, b, c] = polygon;
  if (polygon.length !== 3 || !(area(points[a], points[b], points[c]) > MIN_AREA)) return false;
  output.push([a, b, c]);
  return true;
}

/** Split the strip of intersected triangles along an exact structural span. */
function recoverEdges(initial: Triangle[], points: readonly Point[], edges: readonly Edge[]): Triangle[] | undefined {
  let triangles = initial;
  for (const [a, b] of edges) {
    if (triangles.some(t => t.includes(a) && t.includes(b))) continue;
    const rim = new Map<string, Edge>();
    const kept: Triangle[] = [];
    for (const t of triangles) {
      const sides: Edge[] = [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]];
      if (!sides.some(([i, j]) => crosses(points[a], points[b], points[i], points[j]))) {
        kept.push(t);
        continue;
      }
      for (const [i, j] of sides) {
        const key = edgeKey(i, j);
        if (!rim.delete(key)) rim.set(key, [i, j]);
      }
    }
    const successors = new Map(rim.values());
    const loop = [a];
    let next = successors.get(a);
    while (next !== undefined && next !== a && loop.length < rim.size) {
      loop.push(next);
      next = successors.get(next);
    }
    const split = loop.indexOf(b);
    if (next !== a || loop.length !== rim.size || split < 2 || split > loop.length - 2 ||
        !triangulatePolygon(loop.slice(0, split + 1), points, kept) ||
        !triangulatePolygon([...loop.slice(split), a], points, kept) ||
        kept.length !== triangles.length) return undefined;
    triangles = kept;
  }
  const actual = new Set(triangles.flatMap(([a, b, c]) => [edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)]));
  return edges.every(([a, b]) => actual.has(edgeKey(a, b))) ? triangles : undefined;
}

/** Resample by arc length so denser clicks do not increase the stiffness of a trace. */
function traceKnots(trace: readonly Point[]) {
  if (trace.length < 2) return trace;
  let length = 0;
  const distances = trace.map((p, i) => length += i ? distance(p, trace[i - 1]) : 0);
  if (length < PIN_SPACING) return trace.slice(0, 1);
  const count = Math.min(24, Math.ceil(length / .04));
  let i = 1;
  return Array.from({ length: count + 1 }, (_, step) => {
    if (step === 0) return trace[0];
    if (step === count) return trace[trace.length - 1];
    const at = length * step / count;
    while (distances[i] < at) i++;
    return mix(trace[i - 1], trace[i], (at - distances[i - 1]) / (distances[i] - distances[i - 1]));
  });
}

/** A Gaussian displacement field with exact point observations and soft differences along the trace. */
function displacement(pins: readonly Point[], targets: readonly Point[], corners: number, knots: readonly Point[],
                      right: number, bottom: number, radius: number, traceSlack: number) {
  const smooth = (d: number) => {
    const s = clamp(d / .17, 0, 1);
    return s * s * (3 - 2 * s);
  };
  const window = (p: Point) => smooth(Math.min(p.x, right - p.x)) * smooth(Math.min(p.y, bottom - p.y));
  const sites = [...pins, ...knots];
  const windows = sites.map(window);
  const observations = pins.map((_, i) => [{ site: i, weight: 1 }]);
  for (let i = 1; i < knots.length; i++) {
    const d = distance(knots[i], knots[i - 1]);
    if (d < PIN_SPACING) continue;
    const weight = Math.min(8, .12 / d);
    observations.push([{ site: pins.length + i, weight }, { site: pins.length + i - 1, weight: -weight }]);
  }
  const gaussian = (a: Point, b: Point) => {
    const dx = a.x - b.x, dy = a.y - b.y;
    return Math.exp(-(dx * dx + dy * dy) / (2 * radius * radius));
  };
  const covariance = sites.map((a, i) => sites.map((b, j) => windows[i] * windows[j] * gaussian(a, b)));
  const coefficients = observations.map((_, i) => i < pins.length ? delta(targets[i], pins[i]) : { x: 0, y: 0 });
  const n = observations.length;
  const lower: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      // Edge observations guide the smooth field; their mesh coordinates are imposed exactly below.
      let sum = i !== j || i < corners ? 0 : i < pins.length ? .002 : traceSlack;
      for (const a of observations[i]) for (const b of observations[j]) {
        sum += a.weight * b.weight * covariance[a.site][b.site];
      }
      for (let k = 0; k < j; k++) sum -= lower[i][k] * lower[j][k];
      if (i === j && !(sum > 1e-13)) return undefined;
      lower[i][j] = i === j ? Math.sqrt(sum) : sum / lower[j][j];
    }
  }
  // Solve the same small Cholesky system for both displacement components.
  for (const axis of ['x', 'y'] as const) {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < i; j++) coefficients[i][axis] -= lower[i][j] * coefficients[j][axis];
      coefficients[i][axis] /= lower[i][i];
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j < n; j++) coefficients[i][axis] -= lower[j][i] * coefficients[j][axis];
      coefficients[i][axis] /= lower[i][i];
    }
  }
  return (p: Point): Point => {
    const basis = sites.map((site, i) => windows[i] * gaussian(p, site));
    const w = window(p);
    let x = 0, y = 0;
    for (let i = 0; i < n; i++) {
      let value = 0;
      for (const { site, weight } of observations[i]) value += weight * basis[site];
      x += value * coefficients[i].x;
      y += value * coefficients[i].y;
    }
    return { x: p.x + w * x, y: p.y + w * y };
  };
}

/** Fixed simple rim + positive orientation everywhere on a triangulated disk implies global injectivity. */
function staysInjective(triangles: readonly Triangle[], rest: readonly Point[], end: readonly Point[]) {
  return triangles.every(([a, b, c]) => {
    const u = delta(rest[b], rest[a]), v = delta(rest[c], rest[a]);
    const du = delta(delta(end[b], end[a]), u), dv = delta(delta(end[c], end[a]), v);
    // Signed area of the linear vertex morph is quadratic. Test endpoints and its interior minimum.
    const constant = cross(u, v), linear = cross(du, v) + cross(u, dv), quadratic = cross(du, dv);
    const minimum = Math.max(MIN_AREA, constant * 1e-6);
    if (!(constant > minimum && area(end[a], end[b], end[c]) > minimum)) return false;
    const t = -linear / (2 * quadratic);
    return !(quadratic > 0 && t > 0 && t < 1) || constant + t * (linear + t * quadratic) > minimum;
  });
}

function locator(triangles: readonly Triangle[], vertices: readonly Point[], bounds: Bounds) {
  const size = Math.ceil(Math.sqrt(triangles.length / 2));
  const { left, top, right, bottom } = bounds;
  const scaleX = size / (right - left), scaleY = size / (bottom - top);
  const column = (x: number) => clamp(Math.floor((x - left) * scaleX), 0, size - 1);
  const row = (y: number) => clamp(Math.floor((y - top) * scaleY), 0, size - 1);
  const buckets: number[][] = Array.from({ length: size * size }, () => []);
  const pad = 1e-10 * Math.max(right - left, bottom - top);
  const prepared = triangles.map((triangle, i) => {
    const [a, b, c] = triangle.map(index => vertices[index]);
    const ab = delta(b, a), ac = delta(c, a);
    for (let r = row(Math.min(a.y, b.y, c.y) - pad); r <= row(Math.max(a.y, b.y, c.y) + pad); r++) {
      for (let k = column(Math.min(a.x, b.x, c.x) - pad); k <= column(Math.max(a.x, b.x, c.x) + pad); k++) {
        buckets[r * size + k].push(i);
      }
    }
    return { triangle, a, ab, ac, inverseArea: 1 / cross(ab, ac) };
  });
  return (x: number, y: number): Location | undefined => {
    if (!(x >= left && x <= right && y >= top && y <= bottom)) return undefined;
    let nearest: Location | undefined;
    let nearestMargin = -2e-10;
    for (const i of buckets[row(y) * size + column(x)]) {
      const { triangle, a, ab, ac, inverseArea } = prepared[i];
      const dx = x - a.x, dy = y - a.y;
      const u = (dx * ac.y - dy * ac.x) * inverseArea;
      const v = (ab.x * dy - ab.y * dx) * inverseArea;
      const w = 1 - u - v;
      const margin = Math.min(w, u, v);
      if (margin >= 0) return { triangle, u, v };
      if (margin > nearestMargin) {
        nearestMargin = margin;
        const sum = Math.max(0, u) + Math.max(0, v) + Math.max(0, w);
        nearest = { triangle, u: Math.max(0, u) / sum, v: Math.max(0, v) / sum };
      }
    }
    return nearest;
  };
}

function interpolate(points: readonly Point[], { triangle: [a, b, c], u, v }: Location): Point {
  const p = points[a], q = points[b], r = points[c];
  return { x: p.x + u * (q.x - p.x) + v * (r.x - p.x), y: p.y + u * (q.y - p.y) + v * (r.y - p.y) };
}

export function buildContinuousMesh(
  record: LandmarkRegistration, reference: ProjectionReference,
  image: { width: number; height: number }, registration: Registration,
): { mesh: ContinuousMesh; error?: never } | { mesh?: never; error: string } {
  const { width, height } = image, { frame } = reference;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    return { error: 'The source image needs positive integer dimensions.' };
  }
  if (!Number.isFinite(frame.width) || !Number.isFinite(frame.height) || frame.width <= 0 || frame.height <= 0 ||
      !finite(registration) || !Number.isFinite(registration.scale) || registration.scale <= 0) {
    return { error: 'The reference frame or uniform registration is invalid.' };
  }
  if (!record.targets.length || record.targets.length !== record.structural.length ||
      !record.targets.every(target => finite(target?.destination)) || !record.structural.every(finite)) {
    return { error: 'Each structural landmark needs a finite source point and canonical target.' };
  }
  const inImage = (p: Point) => finite(p) && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height;
  if (!record.material.every(entry => inImage(entry?.point))) {
    return { error: 'The material trace must stay within the original image.' };
  }

  const fit = artworkFit(frame, image, registration);
  const fitted = (p: Point): Point => ({ x: fit.left + fit.sourceScale * p.x, y: fit.top + fit.sourceScale * p.y });
  const restPins = record.structural.map(fitted);
  const targetPins = record.targets.map(({ destination }) => ({ ...destination }));
  const imageRight = fit.left + width * fit.sourceScale, imageBottom = fit.top + height * fit.sourceScale;
  if (!(imageRight > fit.left && imageBottom > fit.top) || !Number.isFinite(fit.sourceScale)) {
    return { error: 'Uniform registration has no usable image area.' };
  }
  let { left, top } = fit, right = imageRight, bottom = imageBottom;
  for (const p of [...restPins, ...targetPins]) {
    left = Math.min(left, p.x); top = Math.min(top, p.y);
    right = Math.max(right, p.x); bottom = Math.max(bottom, p.y);
  }
  const gutter = .32 * Math.max(right - left, bottom - top);
  left -= gutter; top -= gutter; right += gutter; bottom += gutter;
  const bounds = { left, top, right, bottom };
  const scale = Math.max(right - left, bottom - top);
  if (!(scale > 0) || !Number.isFinite(scale)) return { error: 'The landmarks exceed the usable registration range.' };
  const normalize = (p: Point): Point => ({ x: (p.x - left) / scale, y: (p.y - top) / scale });
  const denormalize = (p: Point): Point => ({ x: left + p.x * scale, y: top + p.y * scale });
  const cornerCount = restPins.length;
  const structural: Edge[] = [];
  const spans: Edge[] = [];
  const seen = new Set<string>();
  for (const [a, b] of record.edges) {
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= cornerCount || b >= cornerCount || a === b) {
      return { error: 'A structural edge must join two different registered landmarks.' };
    }
    const key = edgeKey(a, b);
    if (seen.has(key)) continue;
    seen.add(key);
    structural.push([a, b]);
    const size = Math.max(distance(restPins[a], restPins[b]), distance(targetPins[a], targetPins[b])) / scale;
    const segments = Math.max(2, Math.ceil(size / GRID_SPACING));
    let previous = a;
    for (let step = 1; step < segments; step++) {
      const i = restPins.length;
      restPins.push(mix(restPins[a], restPins[b], step / segments));
      targetPins.push(mix(targetPins[a], targetPins[b], step / segments));
      spans.push([previous + 4, i + 4]);
      previous = i;
    }
    spans.push([previous + 4, b + 4]);
  }
  const pins = restPins.map(normalize), targets = targetPins.map(normalize);
  if (structural.some(([a, b], i) => structural.slice(0, i).some(([c, d]) =>
    crosses(pins[a], pins[b], pins[c], pins[d]) || crosses(targets[a], targets[b], targets[c], targets[d])))) {
    return { error: 'Structural edges cross in the artwork or canonical reference.' };
  }
  if ([pins, targets].some(points => points.some((p, i) =>
    points.slice(0, i).some(q => distance(p, q) < PIN_SPACING)))) {
    return { error: 'Structural landmarks or canonical targets coincide or are too close.' };
  }

  // Off-image structural guides can move too, but sampling always clips back to the original PNG.
  const trace = record.material.map(({ point }) => normalize(fitted(point)));
  const knots = traceKnots(trace);
  const w = (right - left) / scale, h = (bottom - top) / scale;
  const rim: Point[] = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  const rest = [...rim, ...pins];
  const constraints = record.structural.map((_, i) => rim.length + i);
  const addSupport = (p: Point) => {
    if (!rest.every(q => distance(p, q) >= .31 * GRID_SPACING)) return;
    if (structural.some(([a, b]) => {
      const edge = delta(pins[b], pins[a]), v = delta(p, pins[a]);
      const along = v.x * edge.x + v.y * edge.y;
      return along > 0 && along < edge.x ** 2 + edge.y ** 2 && Math.abs(cross(edge, v)) < .18 * GRID_SPACING * Math.hypot(edge.x, edge.y);
    })) return;
    rest.push(p);
  };
  knots.forEach(addSupport);
  const cols = Math.ceil(w / GRID_SPACING), rows = Math.ceil(h / GRID_SPACING);
  for (let y = 1; y < rows; y++) for (let x = 1; x < cols; x++) {
    addSupport({ x: (x + (y % 2 ? .25 : -.25)) * w / cols, y: y * h / rows });
  }
  const initialTriangles = triangulate(rest);
  const triangles = initialTriangles && recoverEdges(initialTriangles, rest, spans);
  if (!triangles) return { error: 'The landmarks or structural edges are too close or poorly spaced to form a stable mesh.' };

  const locate = locator(triangles, rest, { left: 0, top: 0, right: w, bottom: h });
  const isLocated = (location: Location | undefined): location is Location => location !== undefined;
  const materialLocations = trace.map(p => locate(p.x, p.y));
  const knotLocations = knots.map(p => locate(p.x, p.y));
  if (!materialLocations.every(isLocated) || !knotLocations.every(isLocated)) {
    return { error: 'The material trace could not be located in the mesh.' };
  }
  const traceCost = (points: readonly Point[]) => {
    let cost = 0;
    let previous: Point | undefined;
    for (const [i, location] of knotLocations.entries()) {
      const d = delta(interpolate(points, location), knots[i]);
      if (previous) cost += distance(d, previous) ** 2 / Math.max(distance(knots[i], knots[i - 1]), PIN_SPACING);
      previous = d;
    }
    return cost;
  };

  const pinnedEnd = [...rim, ...targets];
  let end: Point[] | undefined;
  let bestCost = Infinity;
  // Compare soft fits only after rejecting folds; small improvements don't displace a broader fit.
  for (const radius of [.26, .19, .34, .13]) {
    for (const slack of knotLocations.length > 1 ? [.025, .08, .4, 2] : [.08]) {
      const warp = displacement(pins, targets, cornerCount, knots, w, h, radius, slack);
      if (!warp) continue;
      const candidate = rest.map((p, i) => pinnedEnd[i] ?? warp(p));
      if (!candidate.every(finite) || !staysInjective(triangles, rest, candidate)) continue;
      const cost = traceCost(candidate);
      if (cost < bestCost * .98) {
        end = candidate;
        bestCost = cost;
      }
    }
    if (bestCost < 1e-14) break;
  }
  if (!end) return { error: 'Could not fit these landmarks without folds or collapse across the strength slider.' };

  const corners = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
  const restPixels = [...corners, ...restPins, ...rest.slice(pinnedEnd.length).map(denormalize)];
  const corrected = [...corners, ...targetPins, ...end.slice(pinnedEnd.length).map(denormalize)];
  const unfit = (x: number, y: number): Point =>
    ({ x: (x - fit.left) / fit.sourceScale, y: (y - fit.top) / fit.sourceScale });
  const source = restPixels.map((p, i) =>
    i >= rim.length && i < rim.length + cornerCount ? { ...record.structural[i - rim.length] } : unfit(p.x, p.y));
  return { mesh: { triangles, constraints, rest: restPixels, corrected, source, materialLocations,
    artwork: { width, height }, fit, bounds } };
}

export function sampleContinuousMesh(mesh: ContinuousMesh, strength: number): ContinuousSample {
  const t = Number.isNaN(strength) ? 0 : clamp(strength, 0, 1);
  const vertices = t === 0 ? mesh.rest : t === 1 ? mesh.corrected : mesh.rest.map((p, i) => mix(p, mesh.corrected[i], t));
  const material = mesh.materialLocations.map(location => interpolate(vertices, location));
  const { width, height } = mesh.artwork;
  const { left, top, sourceScale } = mesh.fit;
  const locate = t === 0 ? undefined : locator(mesh.triangles, vertices, mesh.bounds);
  const eps = 1e-9 * Math.max(width, height);
  const clipped = (x: number, y: number): Point | undefined => {
    if (!(x >= -eps && x <= width + eps && y >= -eps && y <= height + eps)) return undefined;
    return { x: clamp(x, 0, width), y: clamp(y, 0, height) };
  };
  function mapSource(x: number, y: number): Point | undefined {
    if (!locate) return clipped((x - left) / sourceScale, (y - top) / sourceScale);
    const location = locate(x, y);
    if (!location) return undefined;
    const p = interpolate(mesh.source, location);
    // Shared-edge round-off should not lose a texel at the left/top PNG boundary.
    return clipped(p.x, p.y);
  }
  return { mapSource, vertices, material };
}
