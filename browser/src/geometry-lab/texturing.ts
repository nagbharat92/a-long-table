import { createLabToggle } from '../pilot/lab-workspace';
import { action, choices, download, el, section, slider } from '../pilot/ui';
import { compileArtworkMapping, makeReferenceGeometry } from './artwork-registration';
import { artworkPixels, detectArtwork, meshAvailability, newArtworkStudy, reviewArtwork, seedDetectedArtwork,
  validatePreparedArtwork, type Display, type LibraryArtwork } from './artwork-study';
import { ARTWORK_DEPTH } from './modular-terrain';
import { createMeshControls, type MeshView } from './mesh-controls';
import { addressId, type Point, type Scene } from './geometry';
import { isValidLandmarkMapping } from './landmarks';
import { meshEdges, type LandmarkEditorOptions } from './landmark-editor';
import { createLandmarkRegistration } from './landmark-registration';
import {
  createArtworkProjection, defaultRegistration, exportProjectionReference, isolatedProjectionReference,
  type ProjectionReference, type Registration,
} from './projection';
import { DEFAULT_TEXTURE_COVERAGE, MAX_PADDING_DISTANCE, type TextureCoverage } from './texture-coverage';

type Terrain = Scene & { foundationBottom: number };
type Target = { terrain: Terrain; cellId: string };
export type LandmarkSession = Pick<LandmarkEditorOptions, 'landmarks' | 'edges' | 'points' | 'move' | 'annotation'> & {
  image: ImageData;
  reference: ProjectionReference;
  destinations: readonly Point[];
  projection?: () => ReturnType<typeof createArtworkProjection>;
  finish?: () => void;
  trigger: HTMLButtonElement;
};

export function createTexturingInspector(
  signal: AbortSignal, target: () => Target | undefined, redraw: () => void,
  editor: { open(session: LandmarkSession): void; close(): void },
  saveArtwork: (entry: LibraryArtwork, validate?: boolean) => void, mesh: MeshView, redrawMesh: () => void,
) {
  const empty = newArtworkStudy();
  let libraryEntry: LibraryArtwork | undefined;
  const active = () => libraryEntry?.study ?? empty;
  function save(validate = false) { if (libraryEntry) saveArtwork(libraryEntry, validate); }
  function meshChanged(validate = false) { save(validate); redrawMesh(); }
  const meshControls = createMeshControls(signal, ({ method, strength, wire, constraints }) => {
    const { deformation } = active();
    if (method !== undefined) deformation.method = method;
    if (strength !== undefined) deformation.strength = strength;
    if (wire !== undefined) mesh.wire = wire;
    if (constraints !== undefined) mesh.constraints = constraints;
    if (method !== undefined) meshChanged(true);
    else redrawMesh();
  });
  meshControls.strengthInput.addEventListener('change', () => save(), { signal });
  meshControls.strengthInput.addEventListener('dblclick', () => save(), { signal });
  const source = section('Selected artwork');
  const preview = el('img', 'geometry-source-preview');
  preview.alt = 'Original artwork preview';
  preview.hidden = true;
  const notice = el('p', 'p-muted');
  notice.hidden = true;
  notice.setAttribute('role', 'status');
  source.append(preview, notice);

  const display = section('Display');
  const styles = choices<Display>('Display', [
    { value: 'clay', label: 'Clay' }, { value: 'registered', label: 'Registered' }, { value: 'corrected', label: 'Corrected' },
  ], empty.style, next => { active().style = next; meshChanged(); }, signal);
  display.append(styles.element);

  const registration = section('Registration');
  function adjustment(key: keyof Registration, label: string, min: number, max: number) {
    const change = (value: number) => {
      active().values = { ...active().values, [key]: value / 100 };
      set();
      refreshMesh();
      redraw();
    };
    const field = slider(label, min, max, 1, defaultRegistration[key] * 100, change, signal, { resetTo: defaultRegistration[key] * 100 });
    const input = field.querySelector('input')!;
    const output = field.querySelector('output')!;
    input.addEventListener('change', () => save(true), { signal });
    input.addEventListener('dblclick', () => save(true), { signal });
    function set() {
      const percent = String(Math.round(active().values[key] * 100));
      input.value = percent;
      output.value = `${percent}%`;
      input.setAttribute('aria-valuetext', output.value);
    }
    return { field, input, set };
  }
  const controls = [
    adjustment('x', 'Horizontal offset', -100, 100),
    adjustment('y', 'Vertical offset', -100, 100),
    adjustment('scale', 'Uniform scale', 25, 400),
  ];
  const reset = action('Reset registration', () => {
    active().values = { ...defaultRegistration };
    save(true);
    refresh();
    redraw();
  }, signal);
  registration.append(...controls.map(control => control.field), reset);

  const landmarkSection = section('Landmark Correction');
  const landmarkHint = el('p', 'p-muted');
  landmarkHint.id = 'geometry-landmark-help';
  const detectionStatus = el('p', 'p-muted');
  detectionStatus.setAttribute('role', 'status');
  detectionStatus.hidden = true;
  const autoLandmarks = action('Auto-detect landmarks', detect, signal);
  const editLandmarks = action('Edit landmarks', () => {
    const correction = currentCorrection();
    const study = active();
    const image = study.image;
    if (!correction || !image) return;
    study.style = 'corrected';
    styles.set(study.style);
    const pixels = artworkPixels(image);
    let edited = false;
    editor.open({
      image, landmarks: correction.mesh.landmarks, edges: meshEdges(correction.mesh.triangles),
      destinations: correction.mesh.landmarks.map(({ destination }) => destination),
      reference: correction.reference, trigger: editLandmarks,
      points: () => correction.points,
      move(index, point) {
        const proposed = correction.points.map((current, i) => i === index ? point : current);
        if (!isValidLandmarkMapping(correction.mesh, proposed)) return false;
        correction.points = proposed;
        correction.manual = true;
        edited = true;
        redraw();
        return true;
      },
      projection: () => createArtworkProjection(correction.reference, pixels, defaultRegistration, correction.reference.scene,
        '0,0', compileArtworkMapping(correction.mesh, correction.points), study.coverage,
        study.landmarkRegistration?.material.map(({ point }) => point)),
      finish() {
        if (!edited) return;
        reviewArtwork(study);
        updateDetectionStatus();
        meshChanged(true);
      },
    });
  }, signal);
  editLandmarks.setAttribute('aria-describedby', landmarkHint.id);
  const resetLandmarks = action('Reset landmarks', () => {
    const correction = currentCorrection();
    if (!correction) return;
    correction.points = correction.mesh.initial;
    correction.manual = false;
    active().quality = active().diagnostic = undefined;
    detectionStatus.hidden = true;
    save(true);
    redraw();
  }, signal);
  const landmarkActions = el('div', 'p-lab-control-row');
  landmarkActions.append(autoLandmarks, editLandmarks, resetLandmarks);
  landmarkSection.append(landmarkActions, landmarkHint, detectionStatus);

  const registrationDisclosure = el('details', 'geometry-debug');
  registrationDisclosure.append(el('summary', '', 'Landmark registration'));
  const markup = el('div', 'p-section geometry-landmark-registration-controls');
  const registrationHelp = el('p', 'p-muted');
  registrationHelp.id = 'geometry-landmark-registration-help';
  const legend = el('ul', 'p-muted geometry-landmark-registration-legend');
  for (const [key, text] of [
    ['target', 'Cyan: locked geometry targets'],
    ['source', 'Amber: painted top and bottom corners'],
    ['material', 'Lilac: hand-traced material transition'],
  ]) {
    const item = el('li', '', text);
    item.dataset.key = key;
    legend.append(item);
  }
  const showLandmarks = createLabToggle('Show registration landmarks', true, redraw, signal);
  const openRegistration = action('Register artwork landmarks', () => {
    const study = active();
    const { image, binding, correction } = study;
    if (!image || !binding) return;
    const seed = correction?.manual || study.quality?.validation.valid ? correction : undefined;
    const record = study.landmarkRegistration ??= createLandmarkRegistration(binding.reference, image, study.values, seed);
    const isInImage = (p: Point) => p.x >= 0 && p.y >= 0 && p.x <= image.width && p.y <= image.height;
    resetRegistrationLandmarks.disabled = false;
    editor.open({
      image, reference: binding.reference, landmarks: record.targets, edges: record.edges,
      destinations: record.targets.map(({ destination }) => destination), trigger: openRegistration,
      points: () => record.structural,
      move(index, point) {
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
        if (index < record.targets.length) {
          const xLimit = Math.max(image.width, Math.abs(record.initial[index].x));
          const yLimit = Math.max(image.height, Math.abs(record.initial[index].y));
          if (point.x < -xLimit || point.x > 2 * xLimit || point.y < -yLimit || point.y > 2 * yLimit) return false;
          record.structural = record.structural.map((p, i) => i === index ? point : p);
        } else {
          if (!isInImage(point)) return false;
          record.material = record.material.map((entry, i) => i === index - record.targets.length ? { ...entry, point } : entry);
        }
        return true;
      },
      annotation: {
        material: () => record.material,
        addMaterial(point) {
          if (!isInImage(point)) return;
          record.material = [...record.material, { id: `transition-${record.nextMaterialId++}`, point }];
        },
        removeMaterial(id) { record.material = record.material.filter(entry => entry.id !== id); },
        visible: () => showLandmarks.input.checked,
      },
      finish: () => meshChanged(true),
    });
  }, signal);
  openRegistration.setAttribute('aria-describedby', registrationHelp.id);
  const resetRegistrationLandmarks = action('Reset registration landmarks', () => {
    const record = active().landmarkRegistration;
    if (!record) return;
    record.structural = record.initial.map(point => ({ ...point }));
    record.material = [];
    meshChanged(true);
  }, signal);
  const annotationActions = el('div', 'p-lab-control-row');
  annotationActions.append(openRegistration, resetRegistrationLandmarks);
  markup.append(registrationHelp, annotationActions, showLandmarks.element, legend);
  registrationDisclosure.append(markup);

  const coverageSection = section('Texture coverage');
  const coverageHelp = el('p', 'p-muted');
  coverageHelp.id = 'geometry-texture-coverage-help';
  const padding = createLabToggle('Edge padding', true, enabled => setCoverage({ enabled }), signal);
  const filled = createLabToggle('Show filled regions', false, showFilled => setCoverage({ showFilled }), signal);
  const distance = slider('Padding distance', 0, MAX_PADDING_DISTANCE, 1, DEFAULT_TEXTURE_COVERAGE.distance,
    value => setCoverage({ distance: value }), signal, { resetTo: DEFAULT_TEXTURE_COVERAGE.distance });
  const distanceInput = distance.querySelector('input')!;
  const distanceOutput = distance.querySelector('output')!;
  distanceInput.addEventListener('change', () => save(true), { signal });
  distanceInput.addEventListener('dblclick', () => save(true), { signal });
  distanceInput.setAttribute('aria-describedby', coverageHelp.id);
  coverageSection.append(padding.element, distance, filled.element, coverageHelp);

  function setCoverage(change: Partial<TextureCoverage>) {
    const study = active();
    study.coverage = { ...study.coverage, ...change };
    if (change.distance === undefined) save(change.enabled !== undefined);
    refreshCoverage();
    redraw();
  }

  function refreshCoverage() {
    const { image, coverage, binding } = active();
    const available = !!(image && binding);
    padding.input.disabled = !available;
    distanceInput.disabled = !available || !coverage.enabled;
    filled.input.disabled = distanceInput.disabled || coverage.distance === 0;
    padding.input.checked = coverage.enabled;
    filled.input.checked = coverage.showFilled;
    distanceInput.value = String(coverage.distance);
    distanceInput.setAttribute('aria-valuetext', `${coverage.distance} reference pixels`);
    distanceOutput.value = `${coverage.distance} px`;
    coverageHelp.textContent = !image ? 'Import a PNG to adjust coverage.'
      : !binding ? 'Capture or load the artwork reference first.'
        : 'Distance is measured in reference pixels (1,024 px on the long side), not screen pixels. Mint marks filled holes and backed thin edges.';
  }

  const reference = section('Reference');
  const referenceHint = el('p', 'p-muted');
  const exportButton = action('Export canonical geometry reference', () => { void saveReference(); }, signal);
  reference.append(exportButton, referenceHint);
  let exportId = 0, exporting = false;

  function currentCorrection() {
    return active().correction;
  }

  function detect() {
    const correction = currentCorrection();
    const study = active();
    if (!correction) return;
    if (correction.manual && !window.confirm('Replace the manually edited landmarks with automatic detection if it succeeds?')) return;
    const registrationBefore = study.landmarkRegistration;
    const result = detectArtwork(study);
    if (!result) return;
    if (!result.points) {
      save(true);
      detectionStatus.hidden = false;
      detectionStatus.textContent = `${result.metadata.validation.warnings[0] ?? 'No valid automatic landmarks.'} Previous landmarks kept.`;
      return;
    }
    editor.close();
    if (!registrationBefore && !result.metadata.validation.requiresReview) {
      seedDetectedArtwork(study);
      if (validatePreparedArtwork(study).status === 'ready') study.deformation.method = 'mesh';
      save(false);
    } else save(true);
    updateDetectionStatus();
    styles.set(study.style);
    if (registrationBefore) {
      detectionStatus.textContent = registrationBefore === study.landmarkRegistration
        ? 'Projection landmarks updated. Existing structural notes are unchanged.'
        : 'Projection landmarks and the automatic structural front point updated.';
    }
    redraw();
  }

  function updateDetectionStatus() {
    const { quality, correction } = active();
    detectionStatus.hidden = !quality;
    if (!quality) return;
    const review = quality.detection.review;
    const labels = correction?.mesh.landmarks.filter(landmark => review.includes(landmark.id)).map(landmark => landmark.label.toLowerCase()) ?? [];
    const status = labels.length ? `Review: ${labels.join(', ')}.`
      : !quality.validation.valid ? quality.validation.warnings[0] ?? 'Registration failed.'
        : quality.validation.requiresReview ? 'Review coverage and stretching.'
          : correction?.manual ? 'Manual correction saved.' : 'Detected. Inspect the result before use.';
    const { contourSupport, materialSupport, cubeFront } = quality.detection.evidence ?? {};
    const coverage = quality.validation.metrics?.alphaCoverage;
    const percent = (fraction: number) => `${(fraction * 100).toFixed(1)}%`;
    detectionStatus.textContent = [status,
      contourSupport && `Weakest outline edge: ${percent(Math.min(...contourSupport))} support.`,
      materialSupport && `Weakest top edge: ${percent(Math.min(...materialSupport))} support.`,
      cubeFront?.scoreMargin !== undefined && `Front-edge score lead: ${percent(cubeFront.scoreMargin)}.`,
      coverage !== undefined && `Canonical alpha coverage before padding: ${percent(coverage)}.`,
    ].filter(Boolean).join(' ');
  }

  function refresh() {
    const selected = target();
    const hasTarget = selected !== undefined;
    const study = active();
    const { binding } = study;
    refreshMesh();
    refreshCoverage();
    const canRegister = Boolean(study.image && binding);
    openRegistration.disabled = !canRegister || !binding;
    resetRegistrationLandmarks.disabled = !study.landmarkRegistration;
    showLandmarks.input.disabled = openRegistration.disabled;
    registrationHelp.textContent = !canRegister ? 'Import compatible terrain artwork.'
        : 'Mark the painted corners and trace the grass-to-soil edge. These notes do not change the texture.';
    controls.forEach(control => { control.input.disabled = !canRegister; control.set(); });
    reset.disabled = !canRegister;
    const correction = currentCorrection();
    autoLandmarks.disabled = !correction;
    editLandmarks.disabled = !correction;
    resetLandmarks.disabled = !correction;
    styles.element.querySelectorAll('button')[2].disabled = !study.correction;
    styles.set(study.style);
    landmarkHint.hidden = Boolean(correction);
    landmarkHint.textContent = !canRegister ? 'Import compatible terrain artwork.' : !hasTarget
      ? 'Select the tile top first.'
        : 'Landmarks need a single square tile and a square reference with visible sides.';
    exportButton.disabled = !hasTarget || exporting;
    referenceHint.textContent = exporting ? 'Rendering reference…'
      : hasTarget ? '' : 'Select a tile to export its reference.';
    referenceHint.hidden = !referenceHint.textContent;
  }

  function refreshMesh() {
    const study = active();
    const error = meshAvailability(study);
    const selected = target();
    const message = error ?? (study.deformation.method === 'mesh' ? (study.style === 'clay' ? 'Choose Registered or Corrected to show the artwork.'
      : selected && selected.terrain.topology !== study.binding?.spec.topology ? 'Select terrain matching the artwork shape.'
        : undefined) : undefined)
      ?? '0% uses uniform placement. At 100%, structural landmarks reach their targets.';
    meshControls.update({ ...mesh, ...study.deformation }, !error, message);
  }

  async function saveReference() {
    const selected = target();
    if (!selected || exporting) return;
    const request = ++exportId;
    exporting = true;
    refresh();
    try {
      const stamp = isolatedProjectionReference(selected.terrain.topology, ARTWORK_DEPTH);
      const spec = makeReferenceGeometry(selected.terrain.topology, ARTWORK_DEPTH);
      const blob = await exportProjectionReference(stamp, JSON.stringify(spec));
      if (signal.aborted || request !== exportId) return;
      const cell = selected.terrain.cells.find(candidate => addressId(candidate.address) === selected.cellId);
      if (cell) download(`terrain-${selected.terrain.topology}-${cell.address.i}-${cell.address.j}-reference.png`, blob);
    } catch (error) {
      if (!signal.aborted) {
        notice.hidden = false;
        notice.textContent = error instanceof Error ? error.message : 'Could not export the reference.';
      }
    } finally {
      if (!signal.aborted) { exporting = false; refresh(); }
    }
  }

  function openArtwork(entry?: LibraryArtwork) {
    if (entry !== libraryEntry) {
      editor.close();
      libraryEntry = entry;
      updateDetectionStatus();
    }
    const url = entry?.url;
    if (url && active().image) preview.src = url;
    else preview.removeAttribute('src');
    preview.hidden = !(url && active().image);
    const report = entry?.study.preparation;
    const status = !entry ? 'Import or select an artwork.' : entry.error ? `Needs review: ${entry.error}`
      : report?.status === 'ready' ? 'Ready to place' : report ? `Needs review: ${report.detail ?? 'Check Advanced corrections.'}` : 'Preparing…';
    const text = entry ? `${entry.name} · ${status}` : status;
    if (notice.textContent !== text) notice.textContent = text;
    notice.hidden = false;
    updateDetectionStatus();
    refresh();
  }

  const advanced = el('details', 'geometry-debug');
  advanced.append(el('summary', '', 'Advanced corrections'), display, registration, landmarkSection, registrationDisclosure,
    meshControls.element, coverageSection, reference);
  openArtwork();
  return {
    sections: [source, advanced],
    advanced,
    refresh,
    openArtwork,
    snapshot: () => {
      const { style, values, image, binding, landmarkRegistration } = active();
      return { style, registration: { ...values }, source: image && { width: image.width, height: image.height },
        reference: binding?.spec, landmarks: currentCorrection()?.points, artworkId: libraryEntry?.id,
        landmarkRegistration, coverage: active().coverage, deformation: { ...active().deformation } };
    },
  };
}
