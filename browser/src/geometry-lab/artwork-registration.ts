import { CAMERA_ELEVATION_DEGREES, CAMERA_YAW_DEGREES, ring, type Point, type Topology } from './geometry';
import { detectLandmarks, refineLandmarks, type LandmarkDetection } from './landmark-detection';
import { createLandmarkMesh, isValidLandmarkMapping, landmarkMapping, type LandmarkMesh } from './landmarks';
import { isolatedProjectionReference, type ProjectionImage } from './projection';

const referenceSchema = 'alt-terrain-reference/v1';
export const landmarkSchema = 'alt-terrain-landmarks/v1';
const pixelCoordinates = 'source-image-pixels-x-right-y-down';
type Mapping = ReturnType<typeof landmarkMapping>;
type Triangle = LandmarkMesh['triangles'][number];

export function makeReferenceGeometry(topology: Topology, depth: number) {
  if ((topology !== 'square' && topology !== 'hex') || !Number.isFinite(depth) || depth < 0 || depth > 16) {
    throw new RangeError('Expected canonical square or hex reference extrusion between 0 and 16 world units.');
  }
  const reference = isolatedProjectionReference(topology, depth);
  const footprint = ring(topology, { i: 0, j: 0 });
  const span = (axis: keyof Point) => Math.max(...footprint.map(p => p[axis])) - Math.min(...footprint.map(p => p[axis]));
  const unique = new Map(reference.scene.faces.flatMap(face => face.vertices.map(v => [`${v.x},${v.y},${v.z}`, v] as const)));
  const mesh = createLandmarkMesh(reference, reference.frame);
  return {
    schema: referenceSchema, topology, referenceExtrusion: depth,
    worldDimensions: { width: span('x'), depth: span('y') },
    camera: { projection: 'orthographic', yaw: CAMERA_YAW_DEGREES, elevation: CAMERA_ELEVATION_DEGREES },
    coordinateSystem: {
      world: 'tile-local-world-units-xyz-z-up',
      anchor: 'top-center-at-origin',
      reference: 'image-pixels-x-right-y-down',
    },
    frame: reference.frame,
    vertices: [...unique.values()],
    landmarks: mesh?.landmarks.map(({ id, vertex, destination }) => ({ id, vertex, destination })) ?? [],
  };
}

export type ReferenceGeometrySpec = ReturnType<typeof makeReferenceGeometry>;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function matches(expected: unknown, actual: unknown): boolean {
  if (typeof expected === 'number') return typeof actual === 'number' && Math.abs(actual - expected) < 1e-8;
  if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length &&
    expected.every((value, i) => matches(value, actual[i]));
  if (record(expected)) return record(actual) && Object.entries(expected).every(([key, value]) => matches(value, actual[key]));
  return expected === actual;
}

export function parseReferenceGeometry(input: unknown): ReferenceGeometrySpec {
  if (record(input) && input.schema === 'alt-terrain-registration/v1') input = input.reference;
  if (!record(input) || input.schema !== referenceSchema ||
      (input.topology !== 'square' && input.topology !== 'hex') || typeof input.referenceExtrusion !== 'number') {
    throw new Error('Expected an alt-terrain-reference/v1 geometry specification.');
  }
  const expected = makeReferenceGeometry(input.topology, input.referenceExtrusion);
  if (!matches(expected, input)) throw new Error('Reference geometry, camera or pixel frame does not match the canonical specification.');
  return expected;
}

function parseEstimates(input: unknown, image: ProjectionImage, mesh: LandmarkMesh): Point[] {
  if (!record(input) || (input.schema !== landmarkSchema && input.schema !== 'alt-terrain-registration/v1') ||
      input.coordinateSystem !== pixelCoordinates || !record(input.image) ||
      image.width !== input.image.width || image.height !== input.image.height || !record(input.landmarks)) {
    throw new Error('Landmark estimates must name the source pixel coordinate system and match the PNG dimensions.');
  }
  const points = input.landmarks;
  if (Object.keys(points).length !== mesh.landmarks.length) throw new Error('Expected exactly the seven canonical landmark IDs.');
  return mesh.landmarks.map(({ id }) => {
    const point = points[id];
    if (!record(point) || typeof point.x !== 'number' || typeof point.y !== 'number' ||
        !Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new Error(`Missing or invalid source landmark: ${id}.`);
    return { x: point.x, y: point.y };
  });
}

export function landmarkCorrespondence(mesh: LandmarkMesh, image: Pick<ProjectionImage, 'width' | 'height'>, points: readonly Point[]) {
  return {
    schema: landmarkSchema, coordinateSystem: pixelCoordinates,
    image: { width: image.width, height: image.height },
    landmarks: Object.fromEntries(mesh.landmarks.map(({ id }, index) => [id, { ...points[index] }])),
  };
}

const area = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const delta = (a: Point, b: Point) => ({ x: b.x - a.x, y: b.y - a.y });

function distortion(destination: readonly Point[], source: readonly Point[], [a, b, c]: Triangle, fit: number) {
  const u = delta(destination[a], destination[b]), v = delta(destination[a], destination[c]);
  const p = delta(source[a], source[b]), q = delta(source[a], source[c]);
  const det = u.x * v.y - u.y * v.x;
  const m = (p.x * v.y - q.x * u.y) * fit / det, n = (q.x * u.x - p.x * v.x) * fit / det;
  const r = (p.y * v.y - q.y * u.y) * fit / det, s = (q.y * u.x - p.y * v.x) * fit / det;
  const sum = m * m + n * n + r * r + s * s;
  const product = (m * s - n * r) ** 2;
  const largest = Math.sqrt((sum + Math.sqrt(Math.max(0, sum ** 2 - 4 * product))) / 2);
  return { maximumStretch: largest, minimumStretch: Math.sqrt(product) / largest,
    areaRatio: Math.abs(area(source[a], source[b], source[c]) / det) * fit ** 2 };
}

export function compileArtworkMapping(mesh: LandmarkMesh, points: readonly Point[]) {
  return isValidLandmarkMapping(mesh, points) ? landmarkMapping(mesh, points) : undefined;
}

function measure(image: ProjectionImage, mesh: LandmarkMesh, points: readonly Point[], mapping: Mapping, fit: number) {
  const destination = mesh.landmarks.map(landmark => landmark.destination);
  let total = 0, alphaCovered = 0, outsideImage = 0;
  // Sample an equal-area grid per triangle and weight by destination area.
  for (const [i, j, k] of mesh.triangles) {
    const [a, b, c] = [destination[i], destination[j], destination[k]];
    const divisions = 24;
    const weight = Math.abs(area(a, b, c)) / divisions ** 2;
    const sample = (u: number, v: number) => {
      const point = mapping(a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.y + (b.y - a.y) * u + (c.y - a.y) * v);
      total += weight;
      if (!point || point.x < 0 || point.y < 0 || point.x >= image.width || point.y >= image.height) outsideImage += weight;
      else alphaCovered += weight * image.rgba[(Math.floor(point.y) * image.width + Math.floor(point.x)) * 4 + 3] / 255;
    };
    for (let x = 0; x < divisions; x++) for (let y = 0; x + y < divisions; y++) {
      sample((x + 1 / 3) / divisions, (y + 1 / 3) / divisions);
      if (x + y < divisions - 1) sample((x + 2 / 3) / divisions, (y + 2 / 3) / divisions);
    }
  }
  return { alphaCoverage: alphaCovered / total, uncoveredRegion: (total - alphaCovered) / total,
    outsideImage: outsideImage / total,
    triangles: mesh.triangles.map(triangle => ({
      landmarks: triangle.map(i => mesh.landmarks[i].id), ...distortion(destination, points, triangle, fit),
    })) };
}

export function processArtwork(image: ProjectionImage, reference: ReferenceGeometrySpec,
  options: { estimates?: unknown; refine?: boolean } = {}) {
  const spec = parseReferenceGeometry(reference);
  if (!Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height) || image.width < 1 || image.height < 1 ||
      image.rgba.length !== image.width * image.height * 4) throw new Error('The RGBA buffer does not match the source dimensions.');
  if (record(options.estimates) && options.estimates.schema === 'alt-terrain-registration/v1' &&
      !matches(spec, parseReferenceGeometry(options.estimates.reference))) {
    throw new Error('The registration report was made for a different reference geometry.');
  }
  const stamp = isolatedProjectionReference(spec.topology, spec.referenceExtrusion);
  const mesh = createLandmarkMesh(stamp, image);
  let detection: LandmarkDetection;
  let refinement: 'applied' | 'retained-estimates' | 'not-applied' | undefined;
  if (!mesh) detection = { review: [], warnings: ['Automatic landmarks require a square reference with visible sides.'] };
  else if (options.estimates === undefined) detection = detectLandmarks(image, mesh);
  else {
    const estimates = parseEstimates(options.estimates, image, mesh);
    if (options.refine) {
      detection = refineLandmarks(image, mesh, estimates);
      refinement = detection.points ? 'applied' : 'not-applied';
      if (!detection.points && isValidLandmarkMapping(mesh, estimates)) {
        refinement = 'retained-estimates';
        detection = { ...detection, points: estimates, warnings: [...detection.warnings, 'Refinement was inconclusive; supplied estimates were kept.'] };
      }
    } else detection = { points: estimates, review: [], warnings: [] };
  }
  const { points, ...details } = detection;
  const mapping = mesh && points ? compileArtworkMapping(mesh, points) : undefined;
  const metrics = mesh && points && mapping ? measure(image, mesh, points, mapping,
    Math.min(spec.frame.width / image.width, spec.frame.height / image.height)) : undefined;
  const warnings = [...details.warnings];
  if (!mapping && points) warnings.push('Invalid landmark ordering, triangle orientation, or boundary. No mapping was applied.');
  if (metrics && metrics.uncoveredRegion > .05) warnings.push('Review uncovered or translucent artwork coverage.');
  if (metrics?.triangles.some(t => t.minimumStretch < .4 || t.maximumStretch > 2.5 || t.areaRatio < .3 || t.areaRatio > 3)) {
    warnings.push('Review substantial stretch, compression or area change in one or more faces.');
  }
  const metadata = {
    schema: 'alt-terrain-registration/v1', reference: spec, coordinateSystem: pixelCoordinates,
    image: { width: image.width, height: image.height },
    landmarks: mesh && points && mapping ? landmarkCorrespondence(mesh, image, points).landmarks : undefined,
    detection: { ...details, refinement,
      method: options.estimates === undefined ? 'automatic' : options.refine ? 'refined-estimates' : 'estimates' },
    validation: { valid: Boolean(mapping), sharedFaceContinuity: Boolean(mapping), metrics, warnings,
      requiresReview: details.review.length > 0 || warnings.length > 0 },
  };
  return { metadata, mapping, points: mapping ? points : undefined };
}
