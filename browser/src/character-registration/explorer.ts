import { project, SQUARE_SIDE } from '../geometry-lab/geometry';
import { movementTimeline, pathDisplacement, samplePathMovement, type MovementPath, type MovementPreset, type MovementTimeline } from '../components/tile-movement-performance';
import { createTileHop, type HopPreset } from '../components/tile-hop-performance';
import { createPosePerformance, posePresets } from '../components/pose-performance';
import { airborneStretch } from '../components/performance-ballistics';
import { reboundAmplitude } from '../components/performance-easing';
import { neutralProportions, placePerformanceSprite, sampleProportions, type Proportions } from '../components/performance-proportions';
import { createInteractivePreview } from '../pilot/interactive-preview';
import { createLabAccordionSection, createLabField, createLabFileInput, createLabToggle, createLabWorkspace } from '../pilot/lab-workspace';
import { fitTerrainView, measuredSlider } from '../pilot/terrain-lab-view';
import { action, choices, download, el, type PilotShell } from '../pilot/ui';
import { bindViewportNavigation, constrainCamera, initialViewportCamera, zoomCamera } from '../pilot/viewport-camera';
import { viewZoomButtons } from '../pilot/view-hud';
import { assemblePose, characterAsset, clampRegistration, defaultCharacter, exportCharacter, poseDraft, poseUnitScale,
  poseUrl, restoreMasterDraft, suggestRegistration,
  type Bounds, type CharacterDefinition, type Point, type PoseAsset, type Registration } from './definition';
import { backToFront, defaultLab, depthOffsetRange, effectiveDepthOffset, imageHeightRange,
  offsetFormationCenter, placeFormation, previewAddresses, slots,
  type Figurine, type GridSize, type LabMode, type LabSettings } from './formation';
import { defaultTable, effectiveTableDepth, tableAddresses, tableCharacterGround, tableDepthOffset, tableTileWidth,
  type Population, type TableSettings, type WorldContext } from './contexts';
import { createRegistrationGuides, updateAnchor, type Handle } from './guides';
import { loadCharacter, saveCharacter, type PoseViewSettings, type StoredCharacter } from './storage';
import { createGroundLighting, groundLightingBounds } from './shadows';
import { defaultLighting, mountLightingInspector, type LightingSettings, type LitSprite } from './lighting';
import { createCharacterOcclusion } from './occlusion';
import { defaultPerformancePreferences, mountPerformanceInspector, restorePerformancePreferences } from './performance-inspector';
import { performancePaths } from './performance-paths';
import { hopDirection, hopPresentation, resetHopPreferences } from './hop-inspector';
import type { BoardTerrain, CharacterWorld } from './world';
import { studyTitle } from '../pilot/title';
import '../pilot/viewport-camera.css';
import './lab.css';

const modes = [
  { value: 'registration', label: 'Registration', icon: 'M6.5 2.5h-4v4m11-4h4v4m0 7v4h-4m-7 0h-4v-4M7 10h6m-3-3v6' },
  { value: 'world', label: 'World', icon: 'M10 2.5 18 7l-8 4.5L2 7zM2 7v5.5l8 4.5 8-4.5V7m-8 4.5V17' },
  { value: 'lighting', label: 'Lighting', icon: 'M10 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-4v1.5m0 13V18M2 10h1.5m13 0H18M4.3 4.3l1 1m9.4 9.4 1 1m0-11.4-1 1m-9.4 9.4-1 1' },
  { value: 'performance', label: 'Performance', icon: 'M7 4.5v11l9-5.5zM2.5 7h2M1.5 10h3M2.5 13h2' },
] as const;
const registrationKeys = [['root', 'Root'], ['leftFoot', 'Left foot'], ['rightFoot', 'Right foot']] as const;
const limit = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const rounded = (value: number) => Math.round(value * 10) / 10;
const signedUnits = (value: number) => `${value > 0 ? '+' : ''}${Number(value.toFixed(2))}`;
const masterId = characterAsset.masterPose, localId = 'local-png';
const defaultPoseView: PoseViewSettings = { activePose: masterId, worldPoses: {}, masterReference: false, referenceOpacity: 0.35 };
const assets = new Map(characterAsset.poses.map(pose => [pose.id, pose]));
const FIT_SETTLE_MS = 140;
const LOOP_HOLD_MS = 300;

async function decodePng(blob: Blob): Promise<ImageBitmap> {
  const header = new Uint8Array(await blob.slice(0, 24).arrayBuffer());
  if (header.length !== 24 || ![137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => byte === header[i])) {
    throw new Error('Choose a PNG image. The current artwork was not changed.');
  }
  const view = new DataView(header.buffer);
  const width = view.getUint32(16), height = view.getUint32(20);
  if (!width || !height || width * height > 40_000_000) throw new Error('Choose a PNG no larger than 40 megapixels.');
  return createImageBitmap(blob);
}

function detect(image: ImageBitmap): Registration {
  const ratio = Math.min(1, 1200 / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * ratio)), height = Math.max(1, Math.round(image.height * ratio));
  const scratch = new OffscreenCanvas(width, height);
  const context = scratch.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not inspect the image alpha channel.');
  context.drawImage(image, 0, 0, width, height);
  const { root, leftFoot, rightFoot, head } = suggestRegistration(context.getImageData(0, 0, width, height));
  const sx = image.width / width, sy = image.height / height;
  const native = ({ x, y }: Point) => ({ x: rounded(x * sx), y: rounded(y * sy) });
  return { root: native(root), leftFoot: native(leftFoot), rightFoot: native(rightFoot),
    head: { ...native(head), width: rounded(head.width * sx), height: rounded(head.height * sy) } };
}

export function mountCharacterRegistration(shell: PilotShell) {
  const { signal } = shell;
  const parameters = new URLSearchParams(location.hash.split('?')[1]);
  const requestedMode = parameters.get('view');
  const requestedContext = parameters.get('context');
  const initialContext: WorldContext = requestedContext === 'table' ? 'table' : 'island';
  let settings = { ...defaultLab, ...defaultPoseView, lighting: defaultLighting, context: initialContext, table: defaultTable,
    performance: defaultPerformancePreferences };
  let mode: LabMode = modes.find(item => item.value === requestedMode)?.value ?? 'registration';
  let data: StoredCharacter = { definition: defaultCharacter };
  const bitmaps = new Map<string, ImageBitmap>();
  let bitmap: ImageBitmap | undefined, initialLocalRegistration = defaultCharacter.pose.registration;
  let registrationPivot = defaultCharacter.pose.registration.root;
  const worlds = new Map<string, CharacterWorld>();
  let pendingWorld: { key: string; abort: AbortController } | undefined;
  let resizeBoardTimer = 0;
  let world: CharacterWorld | undefined, importVersion = 0, busy = true;
  let camera = initialViewportCamera();
  let framedBounds: Bounds | undefined;
  let fitMotion: { k: number; origin: Point; start: number; duration: number } | undefined;
  let fitAnimation = 0;
  let movementFrame = 0;
  type Playback = { elapsed: number; reverse: boolean; playing: boolean; arrivalMs: number; durationMs: number;
    previous?: number; arrivalFrame?: number };
  let movement: (Playback & ({ kind: 'travel'; preset: MovementPreset; timeline: MovementTimeline } |
    { kind: 'hop'; hop: ReturnType<typeof createTileHop> } | { kind: 'pose'; pose: ReturnType<typeof createPosePerformance> })) | undefined;
  let parkedWorld: { board: CharacterWorld; bounds: Bounds | undefined; camera: typeof camera } | undefined;
  let fitTimer = 0;
  let performanceFitPending = false;
  let needsFit = false;
  const activeSliders = new Set<number>();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let drag: { pointerId: number; handle: Handle; offset: Point } | undefined;
  let restoringMode = false;
  const workspace = createLabWorkspace<LabMode>(shell, {
    title: studyTitle('character-registration'), modes, modeColumns: 2, fixedInspectorModes: ['performance'], initialMode: mode,
    onModeChange(next) {
      const previous = mode;
      if (next === 'performance' && (previous === 'world' || previous === 'lighting') && world) {
        parkedWorld = { board: world, bounds: framedBounds, camera };
      }
      if (previous === 'performance') stopMovement();
      mode = next;
      if (!restoringMode) {
        settings = { ...settings, mode };
        if (!busy) persist();
      }
      if (next === 'world' || next === 'lighting') {
        if (parkedWorld && matchesBoard(parkedWorld.board)) {
          ({ board: world, bounds: framedBounds, camera } = parkedWorld);
          parkedWorld = undefined;
          redraw();
        } else if (previous !== 'world' && previous !== 'lighting') fit();
      } else fit();
      if (mode !== 'registration') void openWorld();
    },
  });
  const { viewport, toolbar } = workspace;
  viewport.tabIndex = 0;
  const canvas = el('canvas', 'p-character-scene');
  canvas.setAttribute('role', 'img');
  const guides = createRegistrationGuides();
  const loading = el('p', 'p-loading');
  loading.setAttribute('role', 'status');
  viewport.append(canvas, guides.element, loading);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Character Lab requires Canvas 2D.');
  const context = ctx, groundLighting = createGroundLighting(), characterOcclusion = createCharacterOcclusion();
  const preview = createInteractivePreview(signal, paint, 100);
  const fields: (() => void)[] = [];
  let write = Promise.resolve();
  let pendingWrites = 0;
  const status = el('p', 'p-muted p-character-status');
  status.setAttribute('role', 'status');
  const worldStatus = el('p', 'p-muted p-character-status');
  worldStatus.setAttribute('role', 'status');
  const lightingStatus = el('p', 'p-muted p-character-status');
  lightingStatus.setAttribute('role', 'status');
  const performanceStatus = el('p', 'p-muted p-character-status');
  performanceStatus.setAttribute('role', 'status');
  const lightingContext = el('p', 'p-muted p-character-status');
  const describe = (message: string) => {
    status.textContent = worldStatus.textContent = lightingStatus.textContent = performanceStatus.textContent = message;
  };
  const message = (error: unknown) => error instanceof Error ? error.message : String(error);
  function persist() {
    const snapshot = { ...data, projectMaster: defaultCharacter, lab: settings };
    pendingWrites++;
    write = write.then(() => saveCharacter(snapshot)).catch(error => {
      if (!signal.aborted) describe(`Could not save changes: ${message(error)}`);
    }).finally(() => { pendingWrites--; });
  }
  function redraw() { fields.forEach(sync => sync()); preview.draw(); }
  function setLab(next: Partial<typeof settings>, save = true) {
    const refitIsland = !isTable() && (next.count !== undefined || next.spacing !== undefined || next.depthOffset !== undefined
      || next.neighbouringFormations !== undefined || next.mirrors !== undefined || next.worldPoses !== undefined || next.tiles !== undefined);
    settings = { ...settings, ...next };
    if (save && !busy) persist();
    if (refitIsland) requestWorldFit();
    redraw();
  }
  const isTable = () => settings.context === 'table';
  const performancePath = () => performancePaths[settings.performance.path];
  const isHop = () => mode === 'performance' && settings.performance.mode === 'hop';
  const isPose = () => mode === 'performance' && settings.performance.mode === 'pose';
  const isCross = () => isHop() && settings.performance.hop.scenario === 'cross';
  const boardSize = () => mode === 'performance' ? isHop() || isPose() ? 3 : performancePath().size : isTable() ? settings.table.grid : settings.grid;
  const boardWidth = () => mode === 'performance' ? defaultTable.tileWidth : isTable() ? settings.table.tileWidth : SQUARE_SIDE;
  const boardTerrain = (): BoardTerrain => isCross() ? 'cross' : isHop() ? 'step' : 'flat';
  const boardKey = (size = boardSize(), width = boardWidth(), terrain = boardTerrain()) => `${terrain}:${size}:${width}`;
  const matchesBoard = (board?: CharacterWorld) => board?.size === boardSize() && board.tileWidth === boardWidth() && board.terrain === boardTerrain();
  const currentBoard = () => matchesBoard(world);
  function setTable(patch: Partial<TableSettings>, save = true) {
    setLab({ table: { ...settings.table, ...patch } }, save);
    if (Object.keys(patch).some(key => key !== 'grid' && key !== 'tileWidth' && key !== 'guides' && key !== 'anchors')) {
      requestWorldFit();
    }
  }
  function setLighting(lighting: LightingSettings, interactive = false) {
    if (interactive) preview.interact();
    setLab({ lighting, shadows: lighting.contact.enabled || lighting.cast.enabled }, !interactive);
  }
  function definition(id: string): CharacterDefinition {
    if (id === masterId) return data.definition;
    if (id === localId && data.localDefinition) return {
      ...data.localDefinition, worldScale: data.definition.worldScale, mirrored: data.definition.mirrored,
      pose: { ...data.localDefinition.pose, pixelsPerUnit: data.definition.pose.pixelsPerUnit },
    };
    const pose = assets.get(id);
    return pose ? assemblePose(data.definition, data.definition.pose.pixelsPerUnit, pose, data.poseDrafts?.[id]) : data.definition;
  }
  const activeDefinition = () => definition(settings.activePose);
  function editPose(next: CharacterDefinition) {
    const id = settings.activePose;
    if (id === masterId) data = { ...data, definition: next };
    else if (id === localId) data = { ...data, localDefinition: next };
    else data = { ...data, poseDrafts: { ...data.poseDrafts, [id]: poseDraft(next) } };
  }
  function setRegistration(next: Registration, save = true) {
    const current = activeDefinition();
    const { pose } = current;
    editPose({ ...current, pose: {
      ...pose, registration: clampRegistration(next, pose.width, pose.height),
    } });
    if (save) persist();
    redraw();
  }
  function transform(next: Partial<Pick<StoredCharacter['definition'], 'worldScale' | 'offset' | 'mirrored'>>) {
    data = { ...data, definition: { ...data.definition, ...next } };
    persist();
    requestWorldFit();
    redraw();
  }
  function numberField(parent: HTMLElement, label: string, value: () => number, set: (value: number) => void,
      min: number, max: number, step: number, shortLabel?: string, quantize = false) {
    const control = el('input');
    control.type = 'number';
    control.min = String(min);
    control.max = String(max);
    control.step = String(step);
    if (shortLabel) control.setAttribute('aria-label', label);
    control.addEventListener('change', () => {
      if (Number.isFinite(control.valueAsNumber)) {
        const next = limit(control.valueAsNumber, min, max);
        set(quantize ? rounded(next) : next);
      }
      else control.value = String(value());
    }, { signal });
    const field = createLabField(shortLabel ?? label, control);
    control.title = label;
    fields.push(() => {
      control.disabled = busy || !bitmap;
      const next = String(value());
      if (control.value !== next) control.value = next;
    });
    parent.append(field);
  }
  function transformSection(registrationView: boolean) {
    const { element, body: panel } = createLabAccordionSection(registrationView ? 'Transform' : 'Character');
    numberField(panel, 'Image height at 1× (units)', () => {
      const { pose } = data.definition;
      return Math.round(pose.height / pose.pixelsPerUnit * 1000) / 1000;
    }, size => {
      const { pose } = data.definition;
      data = { ...data, definition: { ...data.definition, pose: { ...pose, pixelsPerUnit: pose.height / size } } };
      persist();
      requestWorldFit();
      redraw();
    }, imageHeightRange.min, imageHeightRange.max, imageHeightRange.step, undefined, true);
    numberField(panel, 'World scale (×)', () => data.definition.worldScale, worldScale => transform({ worldScale }), 0.1, 4, 0.01);
    const target = () => registrationView ? activeDefinition() : data.definition;
    for (const [axis, label] of [['x', 'Horizontal'], ['y', 'Vertical']] as const) {
      numberField(panel, `${label} offset (units)`, () => target().offset[axis], value => {
        const current = target();
        const offset = { ...current.offset, [axis]: value };
        if (registrationView) { editPose({ ...current, offset }); persist(); redraw(); }
        else transform({ offset });
      }, -4, 4, 0.01);
    }
    if (registrationView) {
      numberField(panel, 'Pose scale correction (×)', () => activeDefinition().pose.scaleCorrection ?? 1, scaleCorrection => {
        const current = activeDefinition();
        editPose({ ...current, pose: { ...current.pose, scaleCorrection } }); persist(); redraw();
      }, 0.1, 12, 0.01);
      const mirror = createLabToggle('Mirror horizontally', data.definition.mirrored, mirrored => transform({ mirrored }), signal);
      fields.push(() => { mirror.input.checked = data.definition.mirrored; mirror.input.disabled = busy || !bitmap; });
      panel.append(mirror.element);
    }
    return element;
  }

  function selectPose(id: string) {
    const image = bitmaps.get(id);
    if (!image || id === settings.activePose) return;
    bitmap = image;
    registrationPivot = definition(id).pose.registration.root;
    setLab({ activePose: id });
  }
  const { element: librarySection, body: library } = createLabAccordionSection('Poses', true);
  const poseList = el('div', 'p-character-poses');
  poseList.setAttribute('role', 'group');
  poseList.setAttribute('aria-label', 'Pose library');
  for (const pose of characterAsset.poses) {
    const button = action(pose.name, () => selectPose(pose.id), signal);
    const thumbnail = el('img');
    thumbnail.src = poseUrl(pose);
    thumbnail.alt = '';
    const mark = pose.id === masterId ? 'Master' : pose.candidate ? 'Candidate' : undefined;
    button.replaceChildren(thumbnail, el('span', '', pose.name));
    if (mark) button.append(el('span', 'p-character-pose-badge', mark));
    fields.push(() => {
      button.disabled = busy || !bitmaps.has(pose.id);
      button.setAttribute('aria-pressed', String(settings.activePose === pose.id));
    });
    poseList.append(button);
  }
  const localButton = action('Local PNG', () => selectPose(localId), signal);
  fields.push(() => {
    localButton.hidden = !bitmaps.has(localId);
    localButton.setAttribute('aria-pressed', String(settings.activePose === localId));
  });
  poseList.append(localButton);
  const referenceToggle = createLabToggle('Show master reference', settings.masterReference, masterReference => setLab({ masterReference }), signal);
  const opacity = measuredSlider('Reference opacity', 0.05, 0.95, 0.05, defaultPoseView.referenceOpacity,
    value => `${Math.round(value * 100)}%`, referenceOpacity => {
      preview.interact(); setLab({ referenceOpacity }, false);
    }, signal);
  const opacityInput = opacity.field.querySelector('input')!;
  opacityInput.addEventListener('change', persist, { signal });
  opacityInput.addEventListener('dblclick', persist, { signal });
  fields.push(() => {
    referenceToggle.input.checked = settings.masterReference;
    referenceToggle.input.disabled = busy || settings.activePose === masterId || !bitmaps.has(masterId);
    opacity.set(settings.referenceOpacity);
    opacityInput.disabled = referenceToggle.input.disabled || !settings.masterReference;
  });
  library.append(poseList, referenceToggle.element, opacity.field);
  const { element: sourceSection, body: source } = createLabAccordionSection('Source');
  const sourceInfo = el('p', 'p-muted p-character-status');
  const artworkInput = createLabFileInput('Replace PNG', 'image/png,.png');
  const restore = action('Use Young Farmer', () => { void replaceArtwork(); }, signal);
  const exportMetadata = action('Export character metadata', () => {
    download(`${characterAsset.id}.json`, `${JSON.stringify(exportCharacter(data.definition, data.poseDrafts ?? {}), null, 2)}\n`);
    describe('Manifest exported. Review and apply it to the project. Local PNGs are not included.');
  }, signal);
  artworkInput.input.addEventListener('change', () => {
    const file = artworkInput.input.files?.[0];
    artworkInput.input.value = '';
    if (file) void replaceArtwork(file);
  }, { signal });
  fields.push(() => {
    const { pose } = activeDefinition();
    const name = pose.id === masterId ? `${characterAsset.name} · Idle`
      : settings.activePose === localId ? pose.source : assets.get(pose.id)?.name;
    sourceInfo.textContent = bitmap ? `${name} · ${pose.width} × ${pose.height} px` : '';
    artworkInput.input.disabled = busy;
    restore.hidden = settings.activePose !== localId;
    restore.disabled = busy;
    exportMetadata.disabled = busy;
  });
  source.append(artworkInput.element, sourceInfo, restore, exportMetadata);
  const { element: registrationSection, body: registration } = createLabAccordionSection('Registration');
  const tools = el('div', 'p-lab-control-row');
  const suggest = action('Suggest anchors', () => {
    if (!bitmap) return;
    try {
      const next = detect(bitmap), current = currentRegistration();
      for (const foot of ['leftFoot', 'rightFoot'] as const) {
        if (current[foot].active !== undefined) next[foot].active = current[foot].active;
      }
      setRegistration(next);
      describe('Suggested from the silhouette. Check both boot contacts and the head bounds.');
    } catch (error) { describe(`Could not suggest anchors: ${message(error)}`); }
  }, signal);
  const originalRegistration = () => settings.activePose === localId ? initialLocalRegistration
    : assets.get(settings.activePose)?.registration ?? defaultCharacter.pose.registration;
  const reset = action('Reset anchors', () => { setRegistration(originalRegistration()); describe('Registration reset.'); }, signal);
  const resetPose = action('Reset pose registration', () => {
    const current = activeDefinition();
    const original = assets.get(settings.activePose);
    editPose({ ...current, pose: { ...current.pose, registration: originalRegistration(), scaleCorrection: original?.scaleCorrection ?? 1 },
      offset: original?.offset ?? { x: 0, y: 0 } });
    registrationPivot = activeDefinition().pose.registration.root;
    persist(); redraw();
    describe('Pose anchors, scale correction, and offsets reset.');
  }, signal);
  fields.push(() => { suggest.disabled = reset.disabled = busy || !bitmap; });
  tools.append(suggest, reset);
  const guidesToggle = createLabToggle('Show guides', true, registrationGuides => setLab({ registrationGuides }), signal);
  fields.push(() => { guidesToggle.input.checked = settings.registrationGuides; guidesToggle.input.disabled = busy; });
  fields.push(() => { resetPose.disabled = busy || !bitmap; });
  registration.append(tools, resetPose, guidesToggle.element);
  const coords = el('div', 'p-character-coordinates');
  const currentRegistration = () => activeDefinition().pose.registration;
  for (const [key, name] of registrationKeys) {
    coords.append(el('p', 'p-muted p-character-coordinate-heading', name));
    for (const axis of ['x', 'y'] as const) {
      numberField(coords, `${name} ${axis.toUpperCase()}`, () => currentRegistration()[key][axis],
        coordinate => setRegistration({ ...currentRegistration(), [key]: { ...currentRegistration()[key], [axis]: coordinate } }),
        0, 40_000_000, 0.1, axis.toUpperCase());
    }
    if (key === 'root') continue;
    const contact = createLabToggle(`${name} grounded`, true, active =>
      setRegistration({ ...currentRegistration(), [key]: { ...currentRegistration()[key], active } }), signal);
    contact.element.classList.add('p-character-contact');
    fields.push(() => { contact.input.checked = currentRegistration()[key].active !== false; contact.input.disabled = busy || !bitmap; });
    coords.append(contact.element);
  }
  coords.append(el('p', 'p-muted p-character-coordinate-heading', 'Head bounds'));
  for (const [key, label] of [['x', 'X'], ['y', 'Y'], ['width', 'W'], ['height', 'H']] as const) {
    numberField(coords, `Head ${key}`, () => currentRegistration().head[key],
      value => setRegistration({ ...currentRegistration(), head: { ...currentRegistration().head, [key]: value } }),
      key === 'width' || key === 'height' ? 1 : 0, 40_000_000, 0.1, label);
  }
  registration.append(coords);
  const contextPicker = choices<WorldContext>('World context', [
    { value: 'island', label: 'Island' }, { value: 'table', label: 'Table' },
  ], settings.context, context => {
    if (context === settings.context) return;
    clearTimeout(resizeBoardTimer);
    setLab({ context });
    void openWorld(true);
  }, signal);
  const { element: terrainSection, body: terrain } = createLabAccordionSection('Terrain', true);
  const grid = choices<GridSize>('Grid size', [{ value: 3, label: '3×3' }, { value: 6, label: '6×6' }], boardSize(),
    size => {
      if (size === boardSize()) return;
      clearTimeout(resizeBoardTimer);
      if (isTable()) setTable({ grid: size });
      else setLab({ grid: size });
      void openWorld(true);
    }, signal);
  const widthSlider = measuredSlider('Tile width', tableTileWidth.min, tableTileWidth.max, tableTileWidth.step,
    tableTileWidth.initial, value => `${value.toFixed(2)} u`, tileWidth => {
      if (tileWidth === settings.table.tileWidth) return;
      setTable({ tileWidth }, false);
      clearTimeout(resizeBoardTimer);
      if (pendingWorld?.key !== boardKey()) pendingWorld?.abort.abort();
      resizeBoardTimer = window.setTimeout(() => { void openWorld(); }, 120);
    }, signal);
  const widthInput = widthSlider.field.querySelector('input')!;
  trackFitSlider(widthInput);
  function commitWidth() {
    clearTimeout(resizeBoardTimer);
    persist();
    void openWorld();
  }
  widthInput.addEventListener('change', commitWidth, { signal });
  widthInput.addEventListener('dblclick', commitWidth, { signal });
  terrain.append(grid.element, widthSlider.field);
  const { element: formationSection, body: formation } = createLabAccordionSection('Formation', true);
  const count = choices<LabSettings['count']>('Characters per tile', [
    { value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' },
  ], settings.count, value => setLab({ count: value }), signal);
  formation.append(count.element);
  const spacing = measuredSlider('Formation spacing', 0, 1, 0.05, defaultLab.spacing,
    value => String(value), value => {
      preview.interact();
      setLab({ spacing: value }, false);
    }, signal);
  const spacingInput = spacing.field.querySelector('input')!;
  trackFitSlider(spacingInput);
  spacingInput.addEventListener('change', persist, { signal });
  spacingInput.addEventListener('dblclick', persist, { signal });
  formation.append(spacing.field);
  const depth = measuredSlider('Formation depth offset', depthOffsetRange.min, depthOffsetRange.max, depthOffsetRange.step,
    depthOffsetRange.initial, value => {
      const effective = effectiveDepthOffset(settings.count, settings.spacing, value);
      return Math.abs(value - effective) < 1e-9 ? `${signedUnits(value)} u`
        : `${signedUnits(value)} → ${signedUnits(effective)} u`;
    }, depthOffset => { preview.interact(); setLab({ depthOffset }, false); }, signal);
  const depthInput = depth.field.querySelector('input')!;
  trackFitSlider(depthInput);
  depthInput.addEventListener('change', persist, { signal });
  depthInput.addEventListener('dblclick', persist, { signal });
  formation.append(depth.field);
  slots.forEach(slot => {
    const mirror = createLabToggle(`Mirror character ${slot + 1}`, false, value => {
      setLab({ mirrors: { ...settings.mirrors, [slot]: value } });
    }, signal);
    fields.push(() => {
      mirror.element.hidden = slot >= settings.count;
      mirror.input.disabled = busy;
      mirror.input.checked = settings.mirrors[slot] ?? data.definition.mirrored;
    });
    formation.append(mirror.element);
    const select = el('select');
    const options = characterAsset.poses.map(({ id, name }) => new Option(name, id));
    const local = new Option('Local PNG', localId);
    select.append(...options, local);
    select.addEventListener('change', () => {
      setLab({ worldPoses: { ...settings.worldPoses, [slot]: select.value } });
    }, { signal });
    const field = createLabField(`Character ${slot + 1} pose`, select);
    fields.push(() => {
      field.hidden = slot >= settings.count;
      select.disabled = busy;
      for (const option of options) option.disabled = !bitmaps.has(option.value);
      local.hidden = local.disabled = !bitmaps.has(localId);
      select.value = worldPoseId(slot);
    });
    formation.append(field);
  });
  const { element: presentationSection, body: presentation } = createLabAccordionSection('Presentation');
  const shadowToggle = createLabToggle('Show shadows', true, enabled => setLighting({
    ...settings.lighting, contact: { ...settings.lighting.contact, enabled }, cast: { ...settings.lighting.cast, enabled },
  }), signal);
  const formationToggle = createLabToggle('Show formation guides', true, formationGuides => setLab({ formationGuides }), signal);
  const neighbours = createLabToggle('Show neighbouring formations', false,
    neighbouringFormations => setLab({ neighbouringFormations }), signal);
  const { element: tableCharacter, body: tableCharacterFields } = createLabAccordionSection('Character');
  numberField(tableCharacterFields, 'Image height at 1× (units)', () => settings.table.imageHeight,
    imageHeight => setTable({ imageHeight }), imageHeightRange.min, imageHeightRange.max, imageHeightRange.step, undefined, true);
  numberField(tableCharacterFields, 'World scale (×)', () => settings.table.worldScale,
    worldScale => setTable({ worldScale }), 0.1, 4, 0.01);
  for (const [axis, label] of [['x', 'Horizontal'], ['y', 'Vertical']] as const) {
    numberField(tableCharacterFields, `${label} offset (units)`, () => settings.table.offset[axis],
      value => setTable({ offset: { ...settings.table.offset, [axis]: value } }), -4, 4, 0.01);
  }
  const characterDepth = measuredSlider('Character depth offset', tableDepthOffset.min, tableDepthOffset.max,
    tableDepthOffset.step, tableDepthOffset.initial, value => {
      const effective = effectiveTableDepth(settings.table.tileWidth, value);
      return Math.abs(value - effective) < 1e-9 ? `${signedUnits(value)} u`
        : `${signedUnits(value)} → ${signedUnits(effective)} u`;
    }, depthOffset => { preview.interact(); setTable({ depthOffset }, false); }, signal);
  const characterDepthInput = characterDepth.field.querySelector('input')!;
  trackFitSlider(characterDepthInput);
  characterDepthInput.addEventListener('change', persist, { signal });
  characterDepthInput.addEventListener('dblclick', persist, { signal });
  tableCharacterFields.append(characterDepth.field);
  const tablePose = el('select');
  tablePose.append(...characterAsset.poses.map(({ id, name }) => new Option(name, id)), new Option('Local PNG', localId));
  tablePose.addEventListener('change', () => setTable({ pose: tablePose.value }), { signal });
  const tableMirror = createLabToggle('Mirror horizontally', false, mirrored => setTable({ mirrored }), signal);
  tableCharacterFields.append(createLabField('Pose', tablePose), tableMirror.element);

  const { element: populationSection, body: population } = createLabAccordionSection('Population', true);
  const populationPicker = choices<Population>('Population preset', [
    { value: 'single', label: 'Single' }, { value: 'adjacent', label: 'Adjacent' },
    { value: 'scattered', label: 'Scattered' }, { value: 'dense', label: 'Dense' },
  ], settings.table.population, value => setTable({ population: value }), signal);
  populationPicker.element.classList.add('p-character-population');
  const vary = createLabToggle('Vary poses and facing', true, value => setTable({ vary: value }), signal);
  population.append(populationPicker.element, vary.element);
  const { element: tablePresentation, body: tablePresentationFields } = createLabAccordionSection('Presentation');
  const tableShadows = createLabToggle('Show shadows', true, shadows => setTable({ shadows }), signal);
  const tableGuides = createLabToggle('Show spatial guides', true, guides => setTable({ guides }), signal);
  const tableAnchors = createLabToggle('Show ground anchors', false, anchors => setTable({ anchors }), signal);
  tablePresentationFields.append(tableShadows.element, tableGuides.element, tableAnchors.element);
  const islandCharacter = transformSection(false);
  fields.push(() => {
    const table = isTable();
    contextPicker.set(settings.context);
    grid.set(boardSize());
    count.set(settings.count);
    populationPicker.set(settings.table.population);
    for (const group of [contextPicker, grid, count, populationPicker]) {
      for (const button of group.element.querySelectorAll('button')) button.disabled = busy;
    }
    widthSlider.field.hidden = !table;
    widthInput.disabled = busy || !table;
    widthSlider.set(settings.table.tileWidth);
    characterDepth.set(settings.table.depthOffset);
    characterDepthInput.disabled = busy || !table;
    formationSection.hidden = presentationSection.hidden = islandCharacter.hidden = table;
    populationSection.hidden = tableCharacter.hidden = tablePresentation.hidden = !table;
    for (const option of tablePose.options) {
      option.disabled = !bitmaps.has(option.value);
      if (option.value === localId) option.hidden = option.disabled;
    }
    tablePose.value = bitmaps.has(settings.table.pose) ? settings.table.pose : masterId;
    tablePose.disabled = tableMirror.input.disabled = busy;
    tableMirror.input.checked = settings.table.mirrored;
    vary.input.checked = settings.table.vary;
    vary.input.disabled = busy || settings.table.population === 'single';
    tableShadows.input.checked = settings.table.shadows;
    tableGuides.input.checked = settings.table.guides;
    tableAnchors.input.checked = settings.table.anchors;
    spacing.set(settings.spacing);
    depth.set(settings.depthOffset);
    spacingInput.disabled = busy || settings.count === 1;
    depthInput.disabled = busy;
    shadowToggle.input.checked = settings.lighting.contact.enabled || settings.lighting.cast.enabled;
    formationToggle.input.checked = settings.formationGuides;
    neighbours.input.checked = settings.neighbouringFormations;
    shadowToggle.input.disabled = formationToggle.input.disabled = neighbours.input.disabled = busy;
  });
  presentation.append(shadowToggle.element, formationToggle.element, neighbours.element);
  workspace.inspector('registration').append(librarySection, sourceSection, registrationSection, transformSection(true), status);
  workspace.inspector('world').append(contextPicker.element, terrainSection, islandCharacter, formationSection,
    presentationSection, tableCharacter, populationSection, tablePresentation, worldStatus);
  const lightingPanel = workspace.inspector('lighting');
  lightingPanel.append(lightingContext);
  fields.push(() => {
    lightingContext.textContent = isTable()
      ? settings.table.shadows ? 'Table preview' : 'Table preview. Ground shadows are off in World.'
      : 'Island preview';
  });
  fields.push(mountLightingInspector(lightingPanel, () => settings.lighting, setLighting, persist, signal));
  workspace.inspector('lighting').append(lightingStatus);
  const performancePanel = workspace.inspector('performance');
  fields.push(mountPerformanceInspector(performancePanel, workspace.inspectorControls('performance'), () => settings.performance, {
    change(next, interactive = false) {
      const pathChanged = next.path !== settings.performance.path;
      const modeChanged = next.mode !== settings.performance.mode;
      const hopChanged = next.hop.presets !== settings.performance.hop.presets ||
        next.hop.scenario !== settings.performance.hop.scenario;
      const previousPose = settings.performance.pose;
      const poseChanged = next.pose.preset !== previousPose.preset || next.pose.presets !== previousPose.presets ||
        next.pose.source !== previousPose.source || next.pose.destination !== previousPose.destination || next.pose.attention !== previousPose.attention;
      const previous = settings.performance.preset;
      const travelDisplacementChanged = previous.pullbackDistance !== next.preset.pullbackDistance ||
        previous.slideDistance !== next.preset.slideDistance || (previous.anticipationMs > 0) !== (next.preset.anticipationMs > 0) ||
        (previous.settleMs > 0) !== (next.preset.settleMs > 0);
      const travelProportionsChanged = previous.proportions !== next.preset.proportions;
      const terrain = boardTerrain();
      if (pathChanged || modeChanged || hopChanged || poseChanged || next.reverse !== settings.performance.reverse ||
          next.preset !== settings.performance.preset || next.timing !== settings.performance.timing) stopMovement();
      setLab({ performance: next }, !interactive);
      if (pathChanged || modeChanged || terrain !== boardTerrain()) refreshPerformanceBoard();
      else if (isPose() ? poseChanged : isHop() ? hopChanged
        : travelDisplacementChanged || travelProportionsChanged || previous.reboundStrength !== next.preset.reboundStrength) {
        performanceFitPending = true;
        clearTimeout(fitTimer);
        fitTimer = window.setTimeout(() => {
          if (mode === 'performance' && !movement?.playing && currentBoard()) fit(frame());
        }, FIT_SETTLE_MS);
      }
    },
    commit: persist, play: playMovement, describeHop,
    reset() { stopMovement(); redraw(); },
    defaults() {
      if (isPose()) {
        stopMovement();
        const pose = settings.performance.pose;
        setLab({ performance: { ...settings.performance,
          pose: { ...pose, presets: { ...pose.presets, [pose.preset]: posePresets[pose.preset] } } } });
        if (currentBoard()) fit(frame());
        return;
      }
      if (isHop()) {
        stopMovement();
        setLab({ performance: { ...settings.performance, hop: resetHopPreferences(settings.performance.hop) } });
        if (currentBoard()) fit(frame());
        return;
      }
      const pathChanged = settings.performance.path !== defaultPerformancePreferences.path;
      const { pullbackDistance, slideDistance, anticipationMs, settleMs } = settings.performance.preset;
      const baseline = defaultPerformancePreferences.preset;
      const displacementChanged = pullbackDistance !== baseline.pullbackDistance || slideDistance !== baseline.slideDistance ||
        !anticipationMs || !settleMs;
      const proportionsChanged = settings.performance.preset.proportions !== baseline.proportions ||
        settings.performance.preset.reboundStrength !== baseline.reboundStrength;
      stopMovement();
      setLab({ performance: { ...defaultPerformancePreferences, hop: settings.performance.hop, pose: settings.performance.pose } });
      if (pathChanged) refreshPerformanceBoard();
      else if ((displacementChanged || proportionsChanged) && currentBoard()) fit(frame());
    },
    canPlay: () => !busy && currentBoard() && performanceArtworkReady(),
    playing: () => Boolean(movement?.playing),
  }, signal));
  performancePanel.append(performanceStatus);
  toolbar.prepend(...viewZoomButtons(() => zoom(0.8), () => zoom(1.25), () => fit(), signal));

  type WorldFigure = Figurine & { poseId: string; tilt?: number; blur?: number; travel?: Point; groundZ?: number; proportions?: Proportions };
  const variedPoses = ['walking', 'running', 'carrying', 'resting', 'alert'].filter(id => assets.has(id));
  function refreshPerformanceBoard() {
    if (currentBoard()) fit(frame());
    void openWorld();
  }
  function performanceRoute(board: CharacterWorld, reverse: boolean) {
    const preset = performancePath();
    if (!matchesBoard(board)) return undefined;
    const direction = hopDirection(settings.performance.hop.scenario, reverse);
    const addresses = isPose() ? [{ i: 0, j: 0 }]
      : isCross() ? [{ i: reverse ? 1 : -1, j: 0 }, { i: reverse ? -1 : 1, j: 0 }]
      : isHop() ? direction === 'ascend' ? [{ i: 0, j: 0 }, { i: 1, j: 0 }] : [{ i: 1, j: 0 }, { i: 0, j: 0 }]
        : reverse ? [...preset.tiles].reverse() : preset.tiles;
    const candidateTiles = addresses.map(address => board.tile(address));
    const tiles = candidateTiles.filter(tile => tile !== undefined);
    if (tiles.length !== addresses.length) {
      throw new Error('The performance path contains a tile outside its board.');
    }
    const anchors = tiles.map(tile => tableCharacterGround(tile.center, board.tileWidth, defaultTable.depthOffset));
    const projected = anchors.map(project);
    const directions = projected.slice(1).map((end, index) => ({
      x: end.x - projected[index].x, y: end.y - projected[index].y,
    }));
    const edge = (end: typeof anchors[number], index: number) => ({ end, projectedHorizontal: directions[index].x });
    const path: MovementPath | undefined = anchors.length > 1
      ? { start: anchors[0], edges: [edge(anchors[1], 0), ...anchors.slice(2).map((end, i) => edge(end, i + 1))] } : undefined;
    return { path, tiles, anchors, projected, directions, water: board.water, tileWidth: board.tileWidth };
  }
  function hopPreset(reverse = settings.performance.reverse) {
    const { scenario, presets } = settings.performance.hop;
    return presets[hopDirection(scenario, reverse)];
  }
  function performancePose() {
    const pose = isHop() ? hopPreset().pose : settings.performance.preset.travelPose;
    return pose === 'idle' ? masterId : pose;
  }
  function performanceArtworkReady() {
    const { source, destination } = settings.performance.pose;
    return isPose() ? bitmaps.has(source) && bitmaps.has(destination) : bitmaps.has(masterId) && bitmaps.has(performancePose());
  }
  function poseHeading(anchor: WorldFigure['root']) {
    const { attention } = settings.performance.pose;
    const heading = { x: attention === 'right' ? 1 : -1, y: 0 };
    const a = project(anchor), b = project({ ...anchor, x: anchor.x + heading.x });
    return { heading, projected: { x: b.x - a.x, y: b.y - a.y } };
  }
  function planPose(anchor: WorldFigure['root'], { heading, projected } = poseHeading(anchor)) {
    const { source, destination, preset, presets } = settings.performance.pose;
    return createPosePerformance(presets[preset], anchor, heading, projected.x, source, destination);
  }
  function planHop(route: NonNullable<ReturnType<typeof performanceRoute>>, preset: HopPreset) {
    const [source, target] = route.anchors;
    const progressAt = (x: number) => (x - source.x) / (target.x - source.x);
    if (route.water) {
      const { x, z } = route.water.center;
      const halfWidth = Math.sign(target.x - source.x) * route.tileWidth / 2;
      // The banks are level: there is no raised step requiring the boot-reach adjustment.
      return createTileHop(preset, source, target, route.directions[0].x,
        { entry: progressAt(x - halfWidth), exit: progressAt(x + halfWidth), z }, 0);
    }
    const edgeX = (route.tiles[0].center.x + route.tiles[1].center.x) / 2;
    // Measure visible boot reach from the registered pivot, including the requested airborne tilt.
    const pose = worldCharacter({ slot: 0, root: source, projected: project(source), mirrored: false,
      poseId: preset.pose === 'idle' ? masterId : preset.pose });
    const marks = pose.pose.registration;
    const tilt = Math.abs(preset.airborneTilt) * Math.PI / 180;
    const sideways = [marks.leftFoot, marks.rightFoot].reduce((reach, foot) => Math.max(reach,
      Math.abs(foot.x - marks.root.x) + Math.abs(foot.y - marks.root.y) * Math.sin(tilt)), 0) * poseUnitScale(pose);
    const footReach = Math.max(0.16, (sideways + Math.abs(pose.offset.x)) / Math.SQRT2 * 1.15 + 0.04);
    return createTileHop(preset, source, target, route.directions[0].x, progressAt(edgeX), footReach);
  }
  function describeHop() {
    const route = world && isHop() ? performanceRoute(world, settings.performance.reverse) : undefined;
    if (!route) return '';
    const hop = planHop(route, hopPreset());
    const direction = hopDirection(settings.performance.hop.scenario, settings.performance.reverse);
    const label = direction === 'cross' ? 'Crossing' : direction === 'ascend' ? 'Ascending' : 'Descending';
    const reference = direction === 'cross' ? 'land' : 'the high tile';
    const height = hop.adjusted ? `${label}. Clearance adjusted: ${hop.height.toFixed(2)} u above ${reference}, apex ${Math.round(hop.apex * 100)}%.`
      : settings.performance.reverse ? `${label} with Reverse enabled.` : '';
    return [height, hop.horizontalLimited ? 'Horizontal easing limited at the terrain edge to preserve vertical clearance.' : ''].filter(Boolean).join(' ');
  }
  function performanceFigure(board: CharacterWorld) {
    const reverse = movement?.reverse ?? settings.performance.reverse;
    const route = performanceRoute(board, reverse);
    if (!route) return undefined;
    const elapsed = movement?.arrivalFrame ?? movement?.elapsed ?? -1;
    if (isPose()) {
      const direction = poseHeading(route.anchors[0]);
      const timeline = movement?.kind === 'pose' ? movement.pose : planPose(route.anchors[0], direction);
      const sample = timeline.sample(elapsed, reverse);
      const figure: WorldFigure = {
        slot: 0, root: sample.root, projected: project(sample.root), mirrored: sample.mirrored, poseId: sample.pose,
        proportions: sample.proportions, tilt: reducedMotion.matches ? 0 : sample.tilt * Math.PI / 180,
        groundZ: sample.groundZ,
      };
      return { route, sample, figure, hop: undefined, attention: direction.projected };
    }
    if (!route.path) return undefined;
    const hop = isHop() ? movement?.kind === 'hop' ? movement.hop : planHop(route, hopPreset(reverse)) : undefined;
    const sample = hop ? { ...hop.sample(elapsed), segment: 0, segmentProgress: 0 }
      : samplePathMovement(movement?.kind === 'travel' ? movement.preset : settings.performance.preset,
        elapsed, route.path, movement?.kind === 'travel' ? movement.timeline : undefined);
    let direction = route.directions[sample.segment];
    if (hop && sample.stage === 'airborne') {
      const { airborneMs } = hopPreset(reverse);
      const takeoff = hop.landingMs - airborneMs;
      const flight = (elapsed - takeoff) / airborneMs;
      const previous = project(hop.point(Math.max(0, flight - 0.02))), next = project(hop.point(Math.min(1, flight + 0.02)));
      direction = { x: next.x - previous.x, y: next.y - previous.y };
    }
    const figure: WorldFigure = {
      slot: 0, root: sample.root, projected: project(sample.root), mirrored: sample.mirrored,
      poseId: sample.pose === 'idle' ? masterId : sample.pose,
      proportions: sample.proportions,
      tilt: reducedMotion.matches ? 0 : sample.tilt * Math.PI / 180,
      blur: reducedMotion.matches ? 0 : sample.blur, travel: direction,
      groundZ: 'groundZ' in sample ? sample.groundZ : undefined,
    };
    return { route, sample, figure, hop, attention: undefined };
  }
  function stopMovement() {
    cancelAnimationFrame(movementFrame);
    movementFrame = 0;
    movement = undefined;
    preview.finish();
  }
  function playMovement() {
    if (mode !== 'performance' || !world || !currentBoard() || busy || !performanceArtworkReady()) return;
    stopMovement();
    if (performanceFitPending || isHop() && fitMotion) fit();
    else clearTimeout(fitTimer);
    const { preset, timing, reverse } = settings.performance;
    const playback = { elapsed: 0, reverse, playing: true };
    if (isPose()) {
      const route = performanceRoute(world, reverse);
      if (!route) return;
      const timeline = planPose(route.anchors[0]);
      movement = { ...playback, kind: 'pose', pose: timeline, arrivalFrame: -1,
        arrivalMs: timeline.arrivalMs, durationMs: timeline.durationMs };
    } else if (isHop()) {
      const route = performanceRoute(world, reverse);
      if (!route) return;
      const hop = planHop(route, hopPreset(reverse));
      movement = { ...playback, kind: 'hop', hop, arrivalMs: hop.landingMs, durationMs: hop.durationMs };
    } else {
      const timeline = movementTimeline(preset, performancePath().tiles.length - 1, timing);
      movement = { ...playback, kind: 'travel', preset: { ...preset }, timeline,
        arrivalMs: timeline.arrivalMs, durationMs: timeline.durationMs };
    }
    redraw();
    movementFrame = requestAnimationFrame(advanceMovement);
  }
  function advanceMovement(now: number) {
    movementFrame = 0;
    if (mode !== 'performance' || !movement?.playing || signal.aborted || document.hidden) return;
    const previousElapsed = movement.elapsed;
    if (movement.previous !== undefined) movement.elapsed += (now - movement.previous) * settings.performance.speed;
    movement.previous = now;
    const { arrivalMs: arrival, durationMs: duration } = movement;
    // The first presented arrival sample uses the full tilt, even if the display tick crosses the boundary.
    if (movement.kind === 'pose') {
      movement.arrivalFrame = !movement.reverse && arrival < duration && previousElapsed < arrival && movement.elapsed >= arrival
        ? arrival : undefined;
    } else {
      const hasSettling = movement.kind === 'hop' ? hopPreset(movement.reverse).settleMs > 0 : arrival < duration;
      const landing = (movement.kind === 'hop' ? hopPreset(movement.reverse) : movement.preset).proportions.settle;
      const hasDeformation = landing.horizontal !== 1 || landing.vertical !== 1;
      movement.arrivalFrame = (!reducedMotion.matches || hasDeformation) && hasSettling && previousElapsed < arrival && movement.elapsed >= arrival
        ? arrival : undefined;
    }
    if (movement.elapsed >= duration && movement.arrivalFrame === undefined) {
      if (!settings.performance.loop) {
        movement.elapsed = duration;
        movement.playing = false;
        preview.finish();
        redraw();
        return;
      }
      if (movement.kind === 'pose') {
        if (movement.elapsed >= duration + LOOP_HOLD_MS) {
          movement.elapsed = 0;
          movement.arrivalFrame = -1;
        }
      } else movement.elapsed %= duration + LOOP_HOLD_MS;
    }
    preview.interact(true);
    preview.draw();
    movementFrame = requestAnimationFrame(advanceMovement);
  }
  document.addEventListener('visibilitychange', () => {
    if (!movement?.playing) return;
    if (document.hidden) {
      cancelAnimationFrame(movementFrame);
      movementFrame = 0;
      movement.previous = undefined;
    } else if (!movementFrame) movementFrame = requestAnimationFrame(advanceMovement);
  }, { signal });
  function worldCharacter(unit: WorldFigure) {
    const character = definition(unit.poseId);
    if (mode !== 'performance' && !isTable()) return character;
    const { imageHeight, worldScale, offset } = mode === 'performance' ? defaultTable : settings.table;
    return {
      ...character, worldScale, offset: { x: character.offset.x + offset.x, y: character.offset.y + offset.y },
      pose: { ...character.pose, pixelsPerUnit: data.definition.pose.height / imageHeight },
    };
  }

  function contentBounds(): Bounds {
    const board = world;
    if (mode !== 'registration' && board) {
      const { x, y, width, height } = board.bounds;
      const route = mode === 'performance' ? performanceRoute(board, false) : undefined;
      const posePlan = route && isPose() ? planPose(route.anchors[0]) : undefined;
      const hopPlans = isHop() && route ? [false, true].flatMap(reverse => {
        const journey = reverse ? performanceRoute(board, true) : route;
        return journey ? [planHop(journey, hopPreset(reverse))] : [];
      }) : [];
      const displacedRoots = posePlan ? Array.from({ length: 17 }, (_, index) =>
        posePlan.sample(posePlan.durationMs * index / 16).root).concat(posePlan.sample(posePlan.anticipationMs + posePlan.transitionMs / 2).root)
        : hopPlans.length ? hopPlans.flatMap(hop =>
        Array.from({ length: 17 }, (_, i) => hop.point(i / 16)).concat(hop.point(hop.apex))) : route ?
        [route, performanceRoute(board, true)].flatMap(journey => {
          if (!journey?.path) return [];
          const { takeoff, touchdown } = pathDisplacement(settings.performance.preset, journey.path);
          return [takeoff, touchdown];
        }) : [];
      const roots = route && [...route.anchors, ...displacedRoots];
      const pose = settings.performance.pose;
      const posePreset = pose.presets[pose.preset];
      const maxTilt = (posePlan || hopPlans.length ? 25 : 15) * Math.PI / 180;
      const presets = posePlan ? [posePreset] : hopPlans.length ? [hopPreset(false), hopPreset(true)] : [settings.performance.preset];
      const scales = presets.flatMap(preset => {
        const { anticipation, movement, settle } = preset.proportions;
        const airborne = 'airborneDeformation' in preset && preset.airborneDeformation === 'velocity'
          ? { horizontal: 1, vertical: 1 + Math.max(airborneStretch(preset.launchStretch), airborneStretch(preset.descentStretch)) }
          : 'popHeight' in preset && preset.popHeight > 0 && preset.deformation === 'velocity'
            ? { horizontal: 1, vertical: 1 + Math.max(airborneStretch(preset.launchStretch), airborneStretch(preset.descentStretch)) } : movement;
        return [anticipation, airborne, settle, sampleProportions(settle, -reboundAmplitude(preset.reboundStrength))];
      });
      // Frame a conservative envelope for both directions without changing the camera during playback.
      const proportions = scales.reduce((bounds, scale) => ({
        horizontal: Math.max(bounds.horizontal, scale.horizontal), vertical: Math.max(bounds.vertical, scale.vertical),
      }), neutralProportions);
      const figures = roots ? roots.flatMap(root =>
        (posePlan ? [...new Set([pose.source, pose.destination])] : [masterId, 'walking', 'running']).flatMap(poseId => [false, true].flatMap(mirrored =>
          [-1, 1].map(direction => ({
            slot: 0 as const, root, projected: project(root), mirrored, poseId, tilt: direction * maxTilt, proportions,
          }))))) : mode === 'performance' ? [] : formations(board).flatMap(group => group.figures);
      const { billboards, sprites } = worldBillboards(figures, { k: 1, origin: { x: 0, y: 0 } });
      const artBounds = billboards.flatMap(({ image, transform }) =>
        [0, image.width].flatMap(x => [0, image.height].map(y => transform.project({ x, y }))));
      const shadow = showWorldShadows()
        ? groundLightingBounds(sprites, board.receivers, settings.lighting) : undefined;
      const left = Math.min(x - width / 2, shadow?.left ?? Infinity, ...artBounds.map(point => point.x));
      const right = Math.max(x + width / 2, shadow?.right ?? -Infinity, ...artBounds.map(point => point.x));
      const top = Math.min(y - height / 2, shadow?.top ?? Infinity, ...artBounds.map(point => point.y));
      const bottom = Math.max(y + height / 2, shadow?.bottom ?? -Infinity, ...artBounds.map(point => point.y));
      return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
    }
    const poses = [...assets.keys(), ...(data.localDefinition ? [localId] : [])].map(definition);
    const corners = poses.flatMap(character => {
      const { pose } = character;
      const picture = placement({ k: 1, origin: { x: 0, y: 0 } }, character, undefined, pose.registration.root);
      return [picture.project({ x: 0, y: 0 }), picture.project({ x: pose.width, y: pose.height })];
    });
    const left = Math.min(...corners.map(point => point.x)), right = Math.max(...corners.map(point => point.x));
    const top = Math.min(...corners.map(point => point.y)), bottom = Math.max(...corners.map(point => point.y));
    return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
  }
  function worldPoseId(slot: 0 | 1 | 2) {
    const id = settings.worldPoses[slot];
    return id && bitmaps.has(id) ? id : masterId;
  }
  function instances(tile: NonNullable<ReturnType<CharacterWorld['tile']>>) {
    return placeFormation(tile.center, settings.count, settings.spacing, settings.mirrors,
      data.definition.mirrored, settings.depthOffset);
  }
  function formations(board: CharacterWorld) {
    const table = isTable();
    const addresses = table ? tableAddresses(board.size, settings.table.population)
      : previewAddresses(settings.tiles[board.size], settings.neighbouringFormations);
    return addresses.flatMap((address, index) => {
      const tile = board.tile(address);
      if (!tile) return [];
      if (!table) return [{ tile, figures: instances(tile).map(unit => ({ ...unit, poseId: worldPoseId(unit.slot) })) }];
      const { vary, pose, mirrored } = settings.table;
      const variant = vary && index > 0;
      const poseId = variant && index % 3 !== 0 && variedPoses.length ? variedPoses[(index - 1) % variedPoses.length] : pose;
      const root = tableCharacterGround(tile.center, board.tileWidth, settings.table.depthOffset);
      return [{ tile, figures: [{
        slot: 0 as const, root, projected: project(root),
        mirrored: variant && index % 2 === 1 ? !mirrored : mirrored,
        poseId: bitmaps.has(poseId) ? poseId : masterId,
      }] }];
    });
  }
  function frame() {
    const character = activeDefinition(), { pose } = character;
    const imageW = pose.width * poseUnitScale(character), imageH = pose.height * poseUnitScale(character);
    const content = framedBounds ?? contentBounds();
    const width = Math.max(1, viewport.clientWidth), height = Math.max(1, viewport.clientHeight);
    const clearance = workspace.fitClearance() + (mode === 'registration' ? 14 : 0);
    const fitted = fitTerrainView(content, width, height, clearance);
    // Keep a little extra air around the world scene and clear the floating toolbar.
    const baseScale = fitted.scale * (mode === 'registration' ? 1 : 0.96);
    let k = baseScale * camera.zoom;
    const origin = { x: width / 2 + camera.x - fitted.x * k, y: height / 2 + camera.y - fitted.y * k };
    if (fitMotion) {
      const progress = limit((performance.now() - fitMotion.start) / fitMotion.duration, 0, 1);
      const remaining = 1 - progress * progress * (3 - 2 * progress);
      k *= (fitMotion.k / k) ** remaining;
      origin.x += (fitMotion.origin.x - origin.x) * remaining;
      origin.y += (fitMotion.origin.y - origin.y) * remaining;
    }
    return { width, height, k, origin, scroll: { width, height,
      contentWidth: Math.max(content.width, imageW) * baseScale,
      contentHeight: Math.max(content.height, imageH) * baseScale } };
  }
  function cancelFitMotion() {
    cancelAnimationFrame(fitAnimation);
    fitAnimation = 0;
    fitMotion = undefined;
  }
  function fit(from?: { k: number; origin: Point }) {
    clearTimeout(fitTimer);
    performanceFitPending = false;
    needsFit = false;
    cancelFitMotion();
    framedBounds = contentBounds();
    camera = initialViewportCamera();
    if (from && !reducedMotion.matches) {
      const target = frame();
      const duration = Math.min(640, 320 + 120 * Math.abs(Math.log2(target.k / from.k)));
      if (Math.max(Math.abs(from.k - target.k), Math.hypot(from.origin.x - target.origin.x, from.origin.y - target.origin.y)) < 0.1) {
        preview.finish(); preview.draw();
        return;
      }
      fitMotion = { ...from, start: performance.now(), duration };
      const animate = () => {
        if (!fitMotion || document.hidden || performance.now() - fitMotion.start >= fitMotion.duration) {
          cancelFitMotion(); preview.finish(); preview.draw();
          return;
        }
        preview.interact(); preview.draw();
        fitAnimation = requestAnimationFrame(animate);
      };
      animate();
      return;
    }
    preview.finish();
    preview.draw();
  }
  function requestWorldFit() {
    if (busy || mode === 'registration' || mode === 'performance') return;
    needsFit = true;
    clearTimeout(fitTimer);
    if (activeSliders.size || !currentBoard()) return;
    fitTimer = window.setTimeout(() => {
      if (needsFit && !activeSliders.size && currentBoard() && mode !== 'registration') fit(frame());
    }, FIT_SETTLE_MS);
  }
  function trackFitSlider(input: HTMLInputElement) {
    input.addEventListener('pointerdown', event => {
      activeSliders.add(event.pointerId);
      clearTimeout(fitTimer);
      if (fitMotion) {
        const held = frame();
        cancelFitMotion();
        const target = frame();
        camera = { zoom: held.k / target.k * camera.zoom,
          x: held.origin.x - target.origin.x + (framedBounds?.x ?? 0) * (held.k - target.k) + camera.x,
          y: held.origin.y - target.origin.y + (framedBounds?.y ?? 0) * (held.k - target.k) + camera.y };
        needsFit = true;
        preview.draw();
      }
    }, { signal });
  }
  function releaseFitSlider(event: PointerEvent) {
    if (activeSliders.delete(event.pointerId) && needsFit) requestWorldFit();
  }
  window.addEventListener('pointerup', releaseFitSlider, { signal, capture: true });
  window.addEventListener('pointercancel', releaseFitSlider, { signal, capture: true });
  window.addEventListener('blur', () => {
    activeSliders.clear();
    if (needsFit) requestWorldFit();
  }, { signal });
  function zoom(factor: number, anchor: Point = { x: 0, y: 0 }) {
    clearTimeout(fitTimer);
    needsFit = false;
    cancelFitMotion();
    camera = zoomCamera(camera, camera.zoom * factor, anchor, frame().scroll);
    preview.interact(); preview.draw();
  }
  const resize = new ResizeObserver(() => { camera = constrainCamera(camera, frame().scroll); preview.draw(); });
  resize.observe(viewport);
  bindViewportNavigation(viewport, { signal, fit, zoom, pan(x, y) {
    if (camera.zoom > 1) cancelFitMotion();
    camera = constrainCamera({ ...camera, x: camera.x + x, y: camera.y + y }, frame().scroll);
    preview.interact(); preview.draw();
  } });

  function placement(frameInfo: { k: number; origin: Point }, character: CharacterDefinition,
      unit?: { projected: Point; mirrored: boolean; tilt?: number; proportions?: Proportions }, referencePivot?: Point) {
    const { k, origin } = frameInfo;
    const { mirrored, offset, pose } = character;
    const scale = poseUnitScale(character) * k;
    const pivot = unit ? pose.registration.root : referencePivot ?? registrationPivot;
    const root = unit?.projected ?? { x: 0, y: 0 };
    const anchor = { x: origin.x + (root.x + offset.x) * k, y: origin.y + (root.y - offset.y) * k };
    const tilt = unit?.tilt ?? 0;
    const transform = placePerformanceSprite(anchor, pivot, scale, unit?.mirrored ?? mirrored, tilt, unit?.proportions);
    return { ...transform, scale: transform.down, anchor, pivot, tilt };
  }

  function worldBillboards(figures: readonly WorldFigure[], frameInfo: { k: number; origin: Point }) {
    const billboards = figures.flatMap(unit => {
      const image = bitmaps.get(unit.poseId);
      if (!image) return [];
      const character = worldCharacter(unit);
      const transform = placement(frameInfo, character, unit);
      const { registration } = character.pose;
      const lightSprite: LitSprite = { image, root: unit.root, depth: unit.projected.depth,
        pivot: transform.pivot, scale: transform.scale, across: transform.across, anchor: transform.anchor,
        feet: [registration.leftFoot, registration.rightFoot], tilt: unit.tilt, groundZ: unit.groundZ };
      return [{ image, transform, lightSprite }];
    });
    return { billboards, sprites: billboards.map(({ lightSprite }) => lightSprite) };
  }

  function drawBillboard(image: ImageBitmap, p: ReturnType<typeof placement>) {
    const topLeft = p.project({ x: 0, y: 0 });
    context.save();
    context.translate(topLeft.x, topLeft.y);
    if (p.tilt) context.rotate(p.tilt);
    context.scale(p.across, p.scale);
    context.drawImage(image, 0, 0);
    context.restore();
  }

  function showWorldShadows() {
    return mode === 'performance' ? isPose() ? settings.performance.pose.shadows
      : isHop() ? hopPresentation(settings.performance.hop).shadows : settings.performance.shadows
      : !isTable() || settings.table.shadows;
  }

  function drawPerformanceGuides(run: NonNullable<ReturnType<typeof performanceFigure>>,
      screen: (p: Point) => Point, groundOnly = false) {
    context.save();
    const hopPrefs = run.hop && hopPresentation(settings.performance.hop);
    const prefs = run.attention ? settings.performance.pose : hopPrefs || settings.performance;
    if (groundOnly && prefs.anchor) {
      const { root, groundZ } = run.attention ? { root: run.route.anchors[0], groundZ: undefined } : run.figure;
      const { x, y } = screen(project({ ...root, z: groundZ ?? root.z }));
      context.beginPath();
      context.arc(x, y, 3.5, 0, 2 * Math.PI);
      context.fillStyle = '#f0c67a';
      context.fill();
      context.strokeStyle = '#17191c';
      context.stroke();
    } else if (!groundOnly && prefs.guides) {
      const last = run.route.tiles.length - 1;
      for (const [index, tile] of run.route.tiles.entries()) {
        const label = run.attention ? 'Pose anchor' : index === 0 ? 'Source' : index === last ? 'Destination' : undefined;
        const colour = index === 0 ? '#ead2a2' : index === last ? '#a7d6df' : '#ead2a276';
        context.beginPath();
        tile.outline.map(screen).forEach(({ x, y }, i) => { if (i) context.lineTo(x, y); else context.moveTo(x, y); });
        context.closePath();
        context.strokeStyle = '#17191cbb';
        context.lineWidth = label ? 3 : 1.5;
        context.stroke();
        context.strokeStyle = colour;
        context.lineWidth = 1;
        context.stroke();
        if (!label) continue;
        const front = tile.outline.reduce((a, b) => a.y > b.y ? a : b);
        const { x, y } = screen(front);
        context.fillStyle = colour;
        context.font = '600 11px system-ui, sans-serif';
        context.textAlign = 'center';
        context.lineWidth = 3;
        context.strokeStyle = '#17191c';
        context.strokeText(label, x, y + 13);
        context.fillText(label, x, y + 13);
      }
      if (run.hop && hopPrefs && hopPrefs.trajectory) {
        const hop = run.hop;
        const points = Array.from({ length: 39 }, (_, i) => i / 38).concat(hop.apex).sort((a, b) => a - b);
        context.beginPath();
        points.forEach((time, index) => {
          const { x, y } = screen(project(hop.point(time)));
          if (index) context.lineTo(x, y); else context.moveTo(x, y);
        });
        context.setLineDash([4, 4]);
        context.strokeStyle = '#17191cb0'; context.lineWidth = 3; context.stroke();
        context.strokeStyle = '#a7d6df'; context.lineWidth = 1.25; context.stroke();
      }
      if (run.attention) {
        const root = run.route.projected[0];
        const from = screen(root), to = screen({ x: root.x + run.attention.x * 0.6, y: root.y + run.attention.y * 0.6 });
        const angle = Math.atan2(to.y - from.y, to.x - from.x);
        context.beginPath();
        context.moveTo(from.x, from.y); context.lineTo(to.x, to.y);
        for (const sign of [-1, 1]) {
          context.moveTo(to.x, to.y);
          context.lineTo(to.x - 7 * Math.cos(angle + sign * 0.5), to.y - 7 * Math.sin(angle + sign * 0.5));
        }
        context.lineWidth = 3; context.strokeStyle = '#17191cbb'; context.stroke();
        context.lineWidth = 1.25; context.strokeStyle = '#a7d6df'; context.stroke();
      }
      if (last > 1) {
        const anchors = run.route.projected.map(screen);
        context.beginPath();
        anchors.forEach(({ x, y }, i) => { if (i) context.lineTo(x, y); else context.moveTo(x, y); });
        context.strokeStyle = '#17191ca0';
        context.lineWidth = 3;
        context.stroke();
        context.strokeStyle = '#d6e0d4c0';
        context.lineWidth = 1.25;
        context.stroke();
        context.fillStyle = '#d6e0d4';
        for (const { x, y } of anchors.slice(1, -1)) {
          context.beginPath();
          context.arc(x, y, 2, 0, 2 * Math.PI);
          context.fill();
        }
      }
    }
    context.restore();
  }

  function drawFormationGuides(tile: NonNullable<ReturnType<CharacterWorld['tile']>>,
      figures: ReturnType<typeof instances>, screen: (point: Point) => Point) {
    const line = (points: readonly Point[], color: string, close: boolean) => {
      context.beginPath();
      points.map(screen).forEach(({ x, y }, i) => { if (i) context.lineTo(x, y); else context.moveTo(x, y); });
      if (close) context.closePath();
      context.strokeStyle = '#17191cd9'; context.lineWidth = 3; context.stroke();
      context.strokeStyle = color; context.lineWidth = 1; context.stroke();
    };
    context.save();
    line(tile.outline, '#ead2a2', true);
    const center = project(tile.center);
    const c = screen(center);
    const adjusted = project(offsetFormationCenter(tile.center, effectiveDepthOffset(settings.count, settings.spacing, settings.depthOffset)));
    if (Math.hypot(adjusted.x - center.x, adjusted.y - center.y) > 1e-9) line([center, adjusted], '#ead2a2b3', false);
    context.beginPath();
    context.moveTo(c.x - 6, c.y); context.lineTo(c.x + 6, c.y);
    context.moveTo(c.x, c.y - 6); context.lineTo(c.x, c.y + 6);
    context.strokeStyle = '#ead2a2'; context.lineWidth = 1; context.stroke();
    if (figures.length > 1) {
      context.setLineDash([3, 3]);
      line(figures.map(unit => unit.projected), '#a7d6df', figures.length === 3);
      context.setLineDash([]);
    }
    for (const { projected } of figures) {
      const { x, y } = screen(projected);
      context.beginPath(); context.arc(x, y, 3, 0, Math.PI * 2);
      context.fillStyle = '#a7d6df'; context.fill();
      context.strokeStyle = '#17191c'; context.stroke();
    }
    const placed = screen(adjusted);
    context.beginPath(); context.arc(placed.x, placed.y, 5, 0, Math.PI * 2);
    context.strokeStyle = '#17191cd9'; context.lineWidth = 3; context.stroke();
    context.strokeStyle = '#a7d6df'; context.lineWidth = 1; context.stroke();
    context.restore();
  }

  function paint(draft: boolean) {
    const f = frame();
    const maximum = draft ? mode === 'performance' ? 850_000 : 420_000 : 3_000_000;
    const density = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(maximum / (f.width * f.height)));
    const width = Math.max(1, Math.round(f.width * density)), height = Math.max(1, Math.round(f.height * density));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const dx = width / f.width, dy = height / f.height;
    context.setTransform(dx, 0, 0, dy, 0, 0);
    context.clearRect(0, 0, f.width, f.height);
    context.imageSmoothingEnabled = true;
    const isWorld = mode !== 'registration';
    const isPerformance = mode === 'performance';
    const run = world && isPerformance ? performanceFigure(world) : undefined;
    const occupied = isWorld && world && !isPerformance ? formations(world) : [];
    const figures = run ? [run.figure] : occupied.flatMap(group => group.figures).sort(backToFront);
    const figurines = isTable() || isPerformance ? figures.length : settings.count;
    canvas.setAttribute('aria-label', isPose() ? 'Registered figurine performing a stationary pose change'
      : isCross() ? 'Registered figurine hopping across a water tile between two level grass tiles'
      : isWorld ? `${figurines} registered ${figurines === 1 ? 'figurine' : 'figurines'} on a ${world?.size ?? boardSize()} by ${world?.size ?? boardSize()} square grass board`
        : 'Source figurine with registration guides');
    const showGuides = !isWorld && settings.registrationGuides && Boolean(bitmap);
    guides.element.toggleAttribute('data-hidden', !showGuides);
    loading.hidden = !busy && (!isWorld || pendingWorld?.key !== boardKey());
    loading.textContent = busy ? 'Loading artwork…' : isCross() ? 'Preparing water crossing…' : 'Preparing grass…';
    if (isWorld && world) {
      context.save();
      context.translate(f.origin.x, f.origin.y);
      context.scale(f.k, f.k);
      world.draw(context);
      context.restore();
    }
    if (!isWorld) {
      if (!bitmap) return;
      const character = activeDefinition(), { pose } = character;
      const p = placement(f, character);
      drawBillboard(bitmap, p);
      const master = bitmaps.get(masterId);
      if (master && settings.activePose !== masterId && settings.masterReference) {
        // Keep the active art still during root edits; align the master to the edited root.
        const at = p.project(pose.registration.root);
        const origin = { x: at.x - character.offset.x * f.k, y: at.y + character.offset.y * f.k };
        context.save();
        context.globalAlpha = settings.referenceOpacity;
        drawBillboard(master, placement({ k: f.k, origin }, data.definition, undefined, data.definition.pose.registration.root));
        context.restore();
      }
      if (showGuides) guides.draw(pose.registration, pose.width, pose.height, p.project);
      return;
    }
    if (!world) return;
    const { billboards, sprites } = worldBillboards(figures, f);
    const screen = (point: Point) => ({ x: f.origin.x + point.x * f.k, y: f.origin.y + point.y * f.k });
    const lighting = settings.lighting;
    if (lighting.enabled && showWorldShadows() && (lighting.contact.enabled || lighting.cast.enabled)) {
      groundLighting(context, sprites, world.receivers, screen, f.k, lighting, draft);
    }
    if (run) drawPerformanceGuides(run, screen);
    for (const { image, transform, lightSprite } of billboards) {
      if (run?.figure.blur && run.figure.travel) {
        const { x, y } = run.figure.travel, distance = Math.hypot(x, y);
        const limit = run.route.directions.length > 1 ? distance * f.k * run.sample.segmentProgress : Infinity;
        const reach = Math.min(0.22 * f.k * run.figure.blur, limit);
        if (distance > 0 && reach > 0) {
          for (let tap = 3; tap > 0; tap--) {
            const step = reach * tap / (3 * distance);
            context.save();
            context.globalAlpha = run.figure.blur * (4 - tap) * 0.21;
            context.translate(-x * step, -y * step);
            drawBillboard(image, transform);
            context.restore();
          }
        }
      }
      if (!lighting.enabled || !lighting.occlusion.enabled || !characterOcclusion(context, lightSprite, sprites, f.k, lighting, draft)) {
        drawBillboard(image, transform);
      }
    }
    if (run) drawPerformanceGuides(run, screen, true);
    else if (isTable()) {
      context.save();
      if (settings.table.guides) {
        context.strokeStyle = '#ead2a2a3';
        for (const { tile } of occupied) {
          context.beginPath();
          tile.outline.map(screen).forEach(({ x, y }, i) => { if (i) context.lineTo(x, y); else context.moveTo(x, y); });
          context.closePath();
          context.stroke();
        }
      }
      if (settings.table.anchors) {
        for (const { lightSprite: { root, feet }, transform } of billboards) {
          const marks = [{ point: screen(project(root)), fill: '#f0c67a' }, ...feet.filter(foot => foot.active !== false)
            .map(foot => ({ point: transform.project(foot), fill: '#d7ecb0' }))];
          for (const { point, fill } of marks) {
            context.beginPath(); context.arc(point.x, point.y, 3, 0, Math.PI * 2);
            context.fillStyle = fill; context.fill();
            context.strokeStyle = '#17191c'; context.stroke();
          }
        }
      }
      context.restore();
    } else {
      const selected = occupied[0];
      if (settings.formationGuides && selected) drawFormationGuides(selected.tile, selected.figures, screen);
    }
  }

  const pointer = ({ clientX, clientY }: PointerEvent) => {
    const rect = viewport.getBoundingClientRect();
    return placement(frame(), activeDefinition()).unproject({ x: clientX - rect.left, y: clientY - rect.top });
  };
  guides.element.addEventListener('pointerdown', event => {
    const handle = (event.target instanceof SVGElement ? event.target.dataset.handle : undefined) as Handle | undefined;
    if (!handle || event.button !== 0 || !event.isPrimary || busy) return;
    const { head, root, leftFoot, rightFoot } = currentRegistration();
    const point = pointer(event);
    const anchors = { root, leftFoot, rightFoot, nw: { x: head.x, y: head.y }, ne: { x: head.x + head.width, y: head.y },
      sw: { x: head.x, y: head.y + head.height }, se: { x: head.x + head.width, y: head.y + head.height } };
    const at = anchors[handle];
    drag = { handle, pointerId: event.pointerId, offset: { x: at.x - point.x, y: at.y - point.y } };
    viewport.setPointerCapture(event.pointerId);
    event.stopPropagation();
    event.preventDefault();
    preview.interact(true);
  }, { signal });
  function dragAnchor(event: PointerEvent) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const at = pointer(event);
    setRegistration(updateAnchor(currentRegistration(), drag.handle,
      { x: rounded(at.x + drag.offset.x), y: rounded(at.y + drag.offset.y) }), false);
  }
  viewport.addEventListener('pointermove', dragAnchor, { signal });
  viewport.addEventListener('pointerup', event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragAnchor(event);
    finishDrag(event);
  }, { signal });
  viewport.addEventListener('lostpointercapture', finishDrag, { signal });
  viewport.addEventListener('pointercancel', finishDrag, { signal });
  function finishDrag(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag = undefined;
    persist();
    preview.release();
  }

  let worldClick: { pointerId: number; x: number; y: number; moved: boolean } | undefined;
  viewport.addEventListener('pointerdown', event => {
    if (!isTable() && (mode === 'world' || mode === 'lighting') && event.isPrimary && event.button === 0) {
      worldClick = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    }
  }, { signal });
  viewport.addEventListener('pointermove', event => {
    if (worldClick?.pointerId === event.pointerId &&
        Math.hypot(event.clientX - worldClick.x, event.clientY - worldClick.y) > 5) worldClick.moved = true;
  }, { signal });
  viewport.addEventListener('pointerup', event => {
    if (worldClick?.pointerId !== event.pointerId) return;
    const click = worldClick;
    worldClick = undefined;
    if (click.moved || isTable() || mode === 'registration' || mode === 'performance' || !world || !currentBoard() ||
        Math.hypot(event.clientX - click.x, event.clientY - click.y) > 5) return;
    const { left, top } = viewport.getBoundingClientRect();
    const { origin, k } = frame();
    relocate(world.pick({ x: (event.clientX - left - origin.x) / k, y: (event.clientY - top - origin.y) / k }));
  }, { signal });
  viewport.addEventListener('pointercancel', () => { worldClick = undefined; }, { signal });
  viewport.addEventListener('keydown', event => {
    if (event.target !== viewport || isTable() || mode === 'registration' || mode === 'performance' || !world || !currentBoard() ||
        event.altKey || event.ctrlKey || event.metaKey) return;
    const { i, j } = settings.tiles[world.size];
    const adjacent = { ArrowLeft: { i: i - 1, j }, ArrowRight: { i: i + 1, j },
      ArrowUp: { i, j: j - 1 }, ArrowDown: { i, j: j + 1 } }[event.key];
    if (!adjacent) return;
    event.preventDefault();
    relocate(world.tile(adjacent));
  }, { signal });
  function relocate(tile: ReturnType<CharacterWorld['tile']>) {
    if (!tile || !world) return;
    const current = settings.tiles[world.size];
    if (tile.address.i === current.i && tile.address.j === current.j) return;
    setLab({ tiles: { ...settings.tiles, [world.size]: tile.address } });
  }

  async function openWorld(animate = false) {
    if (busy || mode === 'registration' || signal.aborted) return;
    const size = boardSize(), width = boardWidth(), terrain = boardTerrain(), key = boardKey(size, width, terrain);
    if (pendingWorld?.key === key && !pendingWorld.abort.signal.aborted) return;
    pendingWorld?.abort.abort();
    pendingWorld = undefined;
    if (currentBoard()) { if (animate) requestWorldFit(); else preview.draw(); return; }
    let prepared = worlds.get(key);
    if (!prepared) {
      const abort = new AbortController();
      const work = { key, abort };
      pendingWorld = work;
      preview.draw();
      try {
        const { prepareWorld } = await import('./world');
        prepared = await prepareWorld(size, AbortSignal.any([signal, abort.signal]), width, terrain);
        worlds.set(key, prepared);
        const extra = [...worlds.keys()].filter(entry => !entry.endsWith(`:${SQUARE_SIDE}`));
        if (extra.length > 3) worlds.delete(extra[0]);
      } catch (error) {
        if (!signal.aborted && !abort.signal.aborted) describe(`Could not load the ${terrain === 'cross' ? 'water crossing' : 'grass'} preview: ${message(error)} Switch views to retry.`);
      } finally {
        if (pendingWorld === work) pendingWorld = undefined;
      }
    }
    if (signal.aborted || settings.mode === 'registration' || boardKey() !== key) return;
    if (prepared && world !== prepared) {
      const previous = world && mode !== 'performance' ? frame() : undefined;
      world = prepared;
      describe('');
      if (activeSliders.size) { requestWorldFit(); preview.draw(); }
      else fit(previous);
      if (mode === 'performance') redraw();
    } else preview.draw();
  }
  async function loadPose(pose: PoseAsset) {
    const response = await fetch(poseUrl(pose), { signal });
    if (!response.ok) throw new Error(`Could not load ${pose.name}.`);
    const image = await decodePng(await response.blob());
    if (signal.aborted || image.width !== pose.width || image.height !== pose.height) {
      image.close();
      signal.throwIfAborted();
      throw new Error(`The dimensions of ${pose.name} do not match its manifest.`);
    }
    bitmaps.set(pose.id, image);
  }
  async function replaceArtwork(file?: File) {
    if (!file) {
      selectPose(masterId);
      return;
    }
    const version = ++importVersion;
    busy = true;
    describe('');
    redraw();
    let image: ImageBitmap | undefined;
    try {
      image = await decodePng(file);
      if (signal.aborted || version !== importVersion) return;
      const registration = detect(image);
      const { width, height } = image;
      bitmaps.get(localId)?.close();
      bitmaps.set(localId, image);
      bitmap = image;
      image = undefined;
      initialLocalRegistration = registration;
      registrationPivot = registration.root;
      settings = { ...settings, activePose: localId };
      data = { ...data,
        localDefinition: { ...defaultCharacter, pose: { ...defaultCharacter.pose, id: localId, source: file.name, width, height, registration,
          scaleCorrection: imageHeightRange.initial * data.definition.pose.pixelsPerUnit / height } },
        artwork: file,
      };
      describe('Local preview only. Check the suggested anchors; use the preparation skill to add the pose to the project.');
      persist();
      fit();
    } catch (error) {
      if (!signal.aborted && version === importVersion) describe(`Could not open PNG: ${message(error)}`);
    } finally {
      image?.close();
      if (!signal.aborted && version === importVersion) { busy = false; redraw(); }
    }
  }
  async function start() {
    redraw();
    try {
      let saved: StoredCharacter | undefined;
      try { saved = await loadCharacter(); }
      catch (error) { if (!signal.aborted) describe(`Could not read saved registration: ${message(error)}`); }
      if (signal.aborted) return;
      const results = await Promise.allSettled(characterAsset.poses.map(loadPose));
      if (signal.aborted) return;
      const unavailable = characterAsset.poses.filter((_, i) => results[i].status === 'rejected');
      if (unavailable.length) describe(`Could not load manifest artwork: ${unavailable.map(pose => pose.name).join(', ')}.`);
      let legacyPng = false;
      if (saved) {
        data = saved;
        legacyPng = Boolean(saved.artwork && !saved.localDefinition);
        if (legacyPng) {
          data = { ...saved, definition: defaultCharacter, localDefinition: {
            ...saved.definition, pose: { ...saved.definition.pose, id: localId,
              scaleCorrection: defaultCharacter.pose.pixelsPerUnit / saved.definition.pose.pixelsPerUnit },
          } };
        } else if (saved.definition.pose.source !== defaultCharacter.pose.source ||
            saved.definition.pose.width !== defaultCharacter.pose.width || saved.definition.pose.height !== defaultCharacter.pose.height) {
          data = { ...saved, definition: defaultCharacter };
          describe('Saved master dimensions did not match the project PNG. Using project registration.');
        } else if (saved.projectMaster) {
          data = { ...saved, definition: restoreMasterDraft(saved.definition, saved.projectMaster) };
        } else if (!saved.lab && !saved.artwork && saved.definition.pose.pixelsPerUnit === 1474) {
          data = { ...saved, definition: { ...saved.definition, pose: {
            ...saved.definition.pose, pixelsPerUnit: defaultCharacter.pose.pixelsPerUnit,
          } } };
        }
      }
      if (data.artwork && data.localDefinition) {
        try {
          const image = await decodePng(data.artwork);
          if (signal.aborted) { image.close(); return; }
          if (image.width !== data.localDefinition.pose.width || image.height !== data.localDefinition.pose.height) {
            image.close();
            throw new Error('Saved dimensions did not match the local PNG.');
          }
          initialLocalRegistration = detect(image);
          bitmaps.set(localId, image);
        } catch (error) {
          if (!signal.aborted) describe(`Could not reopen the local PNG: ${message(error)}`);
        }
      }
      if (saved?.lab) {
        const next = modes.find(item => item.value === requestedMode)?.value ?? saved.lab.mode;
        const lighting = saved.lab.lighting ?? (saved.lab.shadows ? defaultLighting : {
          ...defaultLighting, contact: { ...defaultLighting.contact, enabled: false }, cast: { ...defaultLighting.cast, enabled: false },
        });
        const context = requestedContext === 'table' || requestedContext === 'island' ? requestedContext : saved.lab.context ?? 'island';
        settings = { ...defaultLab, ...defaultPoseView, ...saved.lab, lighting, context,
          table: { ...defaultTable, pose: masterId, ...saved.lab.table },
          performance: restorePerformancePreferences(saved.lab.performance), mode: next };
        restoringMode = true;
        workspace.setMode(next);
        restoringMode = false;
      } else settings = { ...settings, mode };
      if (legacyPng && bitmaps.has(localId)) settings = { ...settings, activePose: localId, worldPoses: { 0: localId } };
      if (!bitmaps.has(settings.activePose)) settings = { ...settings, activePose: masterId };
      bitmap = bitmaps.get(settings.activePose);
      registrationPivot = activeDefinition().pose.registration.root;
      fit();
    } catch (error) {
      if (!signal.aborted) describe(`Could not open saved artwork: ${message(error)} Replace the PNG or use Young Farmer.`);
    } finally {
      if (!signal.aborted) {
        busy = false;
        redraw();
        if (mode !== 'registration') void openWorld();
      }
    }
  }
  signal.addEventListener('abort', () => {
    resize.disconnect(); cancelFitMotion(); stopMovement();
    clearTimeout(resizeBoardTimer);
    clearTimeout(fitTimer);
    pendingWorld?.abort.abort();
    bitmaps.forEach(image => image.close());
    bitmaps.clear();
  }, { once: true });
  void start();
  return {
    destroy() {},
    snapshot() {
      const run = world && mode === 'performance' ? performanceFigure(world) : undefined;
      const occupied = world && mode !== 'performance' ? formations(world) : [];
      const bounds = contentBounds(), { origin, k, width, height } = frame();
      return { mode, definition: activeDefinition(), loaded: Boolean(bitmap), worldReady: currentBoard(),
        worldRoot: run?.attention ? run.route.anchors[0] : run?.sample.root ?? occupied[0]?.tile.center,
        figureOrder: run ? [run.figure] : occupied.flatMap(group => group.figures).sort(backToFront),
        performance: run && { ...run.sample, playing: Boolean(movement?.playing), elapsed: movement?.elapsed ?? 0,
          source: run.route.anchors[0], destination: run.route.anchors[run.route.anchors.length - 1],
          waypoints: run.route.anchors, direction: run.attention ?? run.figure.travel,
          hop: run.hop && { adjusted: run.hop.adjusted, apex: run.hop.apex, height: run.hop.height } },
        tileWidth: world?.tileWidth,
        occupiedTiles: (run?.attention ? run.route.tiles : occupied.map(({ tile }) => tile)).map(tile => tile.address),
        effectiveDepthOffset: isTable() ? effectiveTableDepth(world?.tileWidth ?? boardWidth(), settings.table.depthOffset)
          : effectiveDepthOffset(settings.count, settings.spacing, settings.depthOffset),
        framing: { pending: needsFit || Boolean(fitMotion), scale: k, origin, width, height,
          left: origin.x + (bounds.x - bounds.width / 2) * k, top: origin.y + (bounds.y - bounds.height / 2) * k,
          right: origin.x + (bounds.x + bounds.width / 2) * k, bottom: origin.y + (bounds.y + bounds.height / 2) * k,
          toolbarTop: height - workspace.fitClearance() },
        settings, zoom: camera.zoom, saving: pendingWrites > 0 };
    },
    worldToScreen(point: Point) {
      const { origin, k } = frame();
      const { left, top } = viewport.getBoundingClientRect();
      const projected = project({ ...point, z: 0 });
      return { x: left + origin.x + projected.x * k, y: top + origin.y + projected.y * k };
    },
  };
}
