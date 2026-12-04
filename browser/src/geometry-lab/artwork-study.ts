import { compileArtworkMapping, landmarkCorrespondence, processArtwork, type ReferenceGeometrySpec } from './artwork-registration';
import { addressId, type Point, type Scene } from './geometry';
import { createLandmarkMesh, type LandmarkMesh } from './landmarks';
import { createLandmarkRegistration, type LandmarkRegistration } from './landmark-registration';
import { buildContinuousMesh, sampleContinuousMesh } from './continuous-mesh';
import type { MeshDeformation, MeshSettings, MeshView } from './mesh-controls';
import { DEFAULT_TEXTURE_COVERAGE, MAX_PADDING_DISTANCE, type TextureCoverage } from './texture-coverage';
import { createArtworkProjection, defaultRegistration, isolatedProjectionReference, type ArtworkProjection, type ProjectionReference, type Registration } from './projection';
import { rasterize } from './reference';

type Binding = { spec: ReferenceGeometrySpec; reference: ProjectionReference };
type Correction = { reference: ProjectionReference; mesh: LandmarkMesh; points: readonly Point[]; manual: boolean };
type Quality = ReturnType<typeof processArtwork>['metadata'];
type Preparation = { status: 'ready' | 'review'; detail?: string };
export type Display = 'clay' | 'registered' | 'corrected';
export type ArtworkStudy = {
  image?: ImageData;
  binding?: Binding;
  correction?: Correction;
  landmarkRegistration?: LandmarkRegistration;
  quality?: Quality;
  preparation?: Preparation;
  diagnostic?: string;
  values: Registration;
  coverage: TextureCoverage;
  deformation: MeshDeformation;
  style: Display;
};
export type LibraryArtwork = {
  id: string;
  name: string;
  url: string;
  study: ArtworkStudy;
  error?: string;
};

export function newArtworkStudy(): ArtworkStudy {
  return { values: { ...defaultRegistration }, coverage: DEFAULT_TEXTURE_COVERAGE, style: 'clay',
    deformation: { method: 'existing', strength: 1 } };
}

export function bindArtwork(study: ArtworkStudy, spec: ReferenceGeometrySpec) {
  const reference = isolatedProjectionReference(spec.topology, spec.referenceExtrusion);
  study.binding = { spec, reference };
  study.landmarkRegistration = undefined;
  const mesh = study.image && createLandmarkMesh(reference, study.image);
  study.correction = mesh && { reference, mesh, points: mesh.initial, manual: false };
  study.quality = study.diagnostic = undefined;
  study.preparation = undefined;
}

export function artworkPixels(image: ImageData) {
  return { width: image.width, height: image.height, rgba: image.data };
}

export function detectArtwork(study: ArtworkStudy) {
  if (!study.image || !study.binding) return;
  const result = processArtwork(artworkPixels(study.image), study.binding.spec);
  if (result.points && study.correction) {
    const record = study.landmarkRegistration;
    if (record && !result.metadata.validation.requiresReview &&
      record.structural.every((point, i) => point.x === record.initial[i]?.x && point.y === record.initial[i]?.y)) {
      const { mesh } = study.correction;
      const front = mesh.landmarks.findIndex(({ id }) => id === 'top-front');
      const vertex = mesh.landmarks[front]?.vertex;
      const index = record.targets.findIndex(target => vertex &&
        target.vertex.x === vertex.x && target.vertex.y === vertex.y && target.vertex.z === vertex.z);
      const point = result.points[front];
      if (point && index >= 0 && (point.x !== record.structural[index].x || point.y !== record.structural[index].y)) {
        const replacement = { ...record,
          initial: record.initial.map((p, i) => i === index ? { ...point } : p),
          structural: record.structural.map((p, i) => i === index ? { ...point } : p),
        };
        // A re-detection must not invalidate an already usable mesh or discard the material trace.
        if (buildContinuousMesh(replacement, study.binding.reference, study.image, study.values).mesh) {
          study.landmarkRegistration = replacement;
        }
      }
    }
    study.correction.points = result.points;
    study.correction.manual = false;
    study.quality = result.metadata;
    study.style = 'corrected';
  } else if (!study.quality?.validation.valid) study.quality = result.metadata;
  study.diagnostic = result.metadata.validation.warnings[0];
  return result;
}

export function reviewArtwork(study: ArtworkStudy) {
  const { image, correction, binding } = study;
  if (!image || !correction || !binding) return;
  study.quality = processArtwork(artworkPixels(image), binding.spec, {
    estimates: landmarkCorrespondence(correction.mesh, image, correction.points),
  }).metadata;
  study.diagnostic = study.quality.validation.warnings[0];
}

export function seedDetectedArtwork(study: ArtworkStudy) {
  const { image, binding, correction } = study;
  if (!image || !binding || !correction || study.landmarkRegistration || !study.quality?.validation.valid) return;
  study.landmarkRegistration = createLandmarkRegistration(binding.reference, image, study.values, correction);
}

/** Prepare a decoded image against its authored reference, leaving uncertain warps inactive. */
export function prepareArtwork(study: ArtworkStudy, spec: ReferenceGeometrySpec): void {
  const image = study.image!;
  bindArtwork(study, spec);
  study.values = { ...defaultRegistration };
  study.coverage = { ...DEFAULT_TEXTURE_COVERAGE, distance: MAX_PADDING_DISTANCE };
  study.deformation = { method: 'existing', strength: 1 };
  study.style = 'registered';

  if (spec.topology === 'hex') {
    study.landmarkRegistration = createLandmarkRegistration(study.binding!.reference, image, study.values);
    validatePreparedArtwork(study);
    return;
  }
  detectArtwork(study);
  seedDetectedArtwork(study);
  if (validatePreparedArtwork(study).status === 'ready') study.deformation.method = 'mesh';
  else study.style = 'registered';
}

/** Recheck the full-strength candidate without redetecting, replacing diagnostics, or switching the view. */
export function validatePreparedArtwork(study: ArtworkStudy): Preparation {
  const { image, binding, correction, landmarkRegistration: record, quality } = study;
  function review(detail: string) {
    return study.preparation = { status: 'review', detail };
  }
  if (!image || !binding) return review('Import artwork and assign its reference first.');
  if (binding.spec.topology === 'hex') {
    const { reference } = binding;
    const id = addressId(reference.scene.cells[0].address);
    const projection = createArtworkProjection(reference, artworkPixels(image), study.values, reference.scene, id, undefined, study.coverage);
    return projection && hasArtworkCoverage(reference, projection) ? study.preparation = { status: 'ready' }
      : review('The PNG does not cover the regular hex reference. Check its alignment in Texturing.');
  }
  if (!correction) return review('Automatic preparation requires a square reference with visible sides.');
  if (!record) return review(quality?.validation.warnings[0] ?? 'Register the structural landmarks first.');

  const points = correction.mesh.landmarks.map(({ vertex }) => record.structural[record.targets.findIndex(target =>
    target.vertex.x === vertex.x && target.vertex.y === vertex.y && target.vertex.z === vertex.z)]);
  if (points.some(point => !point)) return review('The structural landmarks do not match the artwork reference.');
  const samePoint = (a: Point, b: Point | undefined) => a.x === b?.x && a.y === b.y;
  // An unchanged automatic seed retains its detector warnings. Edited structural points are
  // checked as supplied estimates, without replacing the separate coarse correction report.
  const useQuality = quality && (quality.validation.valid
    ? points.every((point, i) => samePoint(point, quality.landmarks?.[correction.mesh.landmarks[i].id]))
    : record.structural.every((point, i) => samePoint(point, record.initial[i])));
  const report = useQuality ? quality : processArtwork(artworkPixels(image), binding.spec, {
    estimates: landmarkCorrespondence(correction.mesh, image, points),
  }).metadata;
  if (!report.validation.valid || report.validation.requiresReview) {
    return review(report.validation.warnings[0] ?? 'Review the structural landmarks.');
  }

  const cached = meshCache(study);
  if (!cached?.result.mesh) return review(cached?.result.error ?? 'The continuous mesh is unavailable.');
  if (!hasPreparedCoverage(study, binding.reference)) {
    return review('Review uncovered or translucent artwork coverage after edge padding.');
  }
  return study.preparation = { status: 'ready' };
}

type SampleCache = {
  binding: Binding;
  values: Registration;
  points?: readonly Point[];
  coverage: TextureCoverage;
  material?: LandmarkRegistration['material'];
  result?: ArtworkProjection;
};
const caches = new WeakMap<ArtworkStudy, { scene: Scene; cells: Map<string, SampleCache> }>();
type MeshCache = {
  binding: Binding; image: ImageData;
  record: LandmarkRegistration; points: LandmarkRegistration['structural']; material: LandmarkRegistration['material'];
  values: Registration; result: ReturnType<typeof buildContinuousMesh>;
  strength?: number; sample?: ReturnType<typeof sampleContinuousMesh>;
  coverage?: TextureCoverage;
  edges?: readonly (readonly [number, number])[];
  scene?: Scene; projections: Map<string, ArtworkProjection>;
};
const meshCaches = new WeakMap<ArtworkStudy, MeshCache>();

function meshCache(study: ArtworkStudy): MeshCache | undefined {
  const { landmarkRegistration: record, binding, image, values } = study;
  if (!record || !binding || !image) return undefined;
  const cached = meshCaches.get(study);
  if (cached?.binding === binding && cached.image === image && cached.record === record && cached.points === record.structural &&
      cached.material === record.material && cached.values === values) return cached;
  const next = { binding, image, record, points: record.structural, material: record.material, values,
    result: buildContinuousMesh(record, binding.reference, image, values), projections: new Map<string, ArtworkProjection>() };
  meshCaches.set(study, next);
  return next;
}

export function meshAvailability(study: ArtworkStudy) {
  if (!study.image) return 'Import an artwork first.';
  if (!study.binding) return 'Capture or load the artwork reference first.';
  if (!study.landmarkRegistration) return 'Open Landmark registration to use the artwork’s structural landmarks.';
  return meshCache(study)?.result.error;
}

function meshProjection(study: ArtworkStudy, scene: Scene, cellId: string, settings: MeshSettings) {
  const cached = meshCache(study);
  const mesh = cached?.result.mesh;
  if (!mesh || !cached || !study.binding || !study.image) return undefined;
  if (cached.strength !== settings.strength || !cached.sample) {
    cached.sample = sampleContinuousMesh(mesh, settings.strength);
    cached.strength = settings.strength;
    cached.projections.clear();
  }
  if (cached.scene !== scene || cached.coverage !== study.coverage) {
    cached.scene = scene;
    cached.coverage = study.coverage;
    cached.projections.clear();
  }
  let projection = cached.projections.get(cellId);
  if (!projection) {
    projection = createArtworkProjection(study.binding.reference, artworkPixels(study.image), study.values, scene, cellId,
      settings.strength === 0 ? undefined : cached.sample.mapSource, study.coverage, cached.material.map(({ point }) => point),
      true);
    if (!projection) return undefined;
    cached.projections.set(cellId, projection);
  }
  // The mesh guides live in the reference image plane, not in the viewing camera's plane.
  if (!settings.canonicalView || (!settings.wire && !settings.constraints)) return projection;
  if (settings.wire && !cached.edges) {
    const edges = new Map<string, readonly [number, number]>();
    for (const [a, b, c] of mesh.triangles) for (const [i, j] of [[a, b], [b, c], [c, a]]) {
      edges.set(`${Math.min(i, j)}:${Math.max(i, j)}`, [i, j]);
    }
    cached.edges = [...edges.values()];
  }
  return { ...projection, meshOverlay: { frame: study.binding.reference.frame, vertices: cached.sample.vertices,
    edges: settings.wire ? cached.edges ?? [] : [], pins: settings.constraints ? mesh.constraints : [],
    material: settings.constraints ? cached.sample.material : [] } };
}

function hasPreparedCoverage(study: ArtworkStudy, reference: ProjectionReference) {
  const { scene } = reference;
  const cellId = addressId(scene.cells[0].address);
  const projection = meshProjection(study, scene, cellId, {
    method: 'mesh', strength: 1, canonicalView: true, wire: false, constraints: false,
  });
  return Boolean(projection && hasArtworkCoverage(reference, projection));
}

function hasArtworkCoverage({ scene, frame }: ProjectionReference, projection: ArtworkProjection) {
  let total = 0, covered = 0;
  const { sample, samplePadding, rgba } = projection;
  // Count the renderer's visible samples with its actual, same-face padding and partial backing.
  rasterize(scene, frame, 'oblique', undefined, {
    ...projection, showPadding: false,
    sample(...args) {
      const source = sample(...args);
      total++;
      if (source >= 0) covered += rgba[source + 3] / 255;
      return source;
    },
    samplePadding: samplePadding && ((face, x, y, z, foreground) => {
      const donor = samplePadding(face, x, y, z, foreground);
      if (donor >= 0) {
        const alpha = foreground === undefined ? 0 : rgba[foreground + 3] / 255;
        covered += (1 - alpha) * rgba[donor + 3] / 255;
      }
      return donor;
    }),
  }, { opacity: 0, artwork: true });
  // Same maximum uncovered fraction as processArtwork, now measured on the padded mesh.
  return total > 0 && (total - covered) / total <= .05;
}

export function artworkProjection(study: ArtworkStudy, scene: Scene, cellId: string, style = study.style, view?: MeshView) {
  const { image, binding, correction } = study;
  if (!image || !binding || binding.spec.topology !== scene.topology || style === 'clay') return undefined;
  if (view && study.deformation.method === 'mesh') {
    const projection = meshProjection(study, scene, cellId, { ...view, ...study.deformation });
    if (projection) return projection;
  }
  const points = style === 'corrected' ? correction?.points : undefined;
  if (style === 'corrected' && !points) return undefined;
  const values = points ? defaultRegistration : study.values;
  const material = study.landmarkRegistration?.material;
  let cache = caches.get(study);
  if (cache?.scene !== scene) {
    cache = { scene, cells: new Map() };
    caches.set(study, cache);
  }
  const previous = cache.cells.get(cellId);
  if (previous?.binding === binding && previous.values === values && previous.points === points &&
      previous.coverage === study.coverage && previous.material === material) return previous.result;
  const mapping = correction && points ? compileArtworkMapping(correction.mesh, points) : undefined;
  const result = points && !mapping ? undefined
    : createArtworkProjection(binding.reference, artworkPixels(image), values, scene, cellId, mapping, study.coverage,
      material?.map(({ point }) => point), true);
  cache.cells.set(cellId, { binding, values, points, coverage: study.coverage, material, result });
  return result;
}
