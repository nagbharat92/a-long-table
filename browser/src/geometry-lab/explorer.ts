import { createLabField, createLabToggle, createLabToolbarPopover, createLabWorkspace } from '../pilot/lab-workspace';
import { action, choices, el, section, slider, type PilotShell } from '../pilot/ui';
import { viewZoomButtons } from '../pilot/view-hud';
import { createInteractivePreview } from '../pilot/interactive-preview';
import { bindViewportNavigation, constrainCamera, initialViewportCamera, zoomCamera } from '../pilot/viewport-camera';
import '../pilot/viewport-camera.css';
import {
  addressId, anchor, arrangementElevations, arrangements, arrangementWater, buildElevatedArrangement, buildFlatArrangement, buildPrimitive,
  CAMERA_ELEVATION_DEGREES, CAMERA_YAW_DEGREES, ELEVATION_STEP, MAX_LAB_ELEVATION_LEVEL, MIN_LAB_ELEVATION_LEVEL,
  center, orthographicProjection, SEA_LEVEL, signedArea, TOLERANCE, type Arrangement, type Point, type Topology, type Vertex,
} from './geometry';
import { drawElevation, pickTop } from './elevation-view';
import { BEVEL_SEGMENTS, BEVEL_WIDTH, BLOCK_BEVEL, BLOCK_HEIGHT, buildModularTerrain } from './modular-terrain';
import { projectBlockArtwork } from './block-artwork';
import { createArtworkComposition } from './composition';
import { createCompositionInspector } from './composition-inspector';
import { createEdgeDiagnostics } from './edge-diagnostics';
import type { MeshView } from './mesh-controls';
import type { ArtworkProjection } from './reference';
import { createLandmarkEditor } from './landmark-editor';
import { createTexturingInspector, type LandmarkSession } from './texturing';
import './lab.css';

const shapes = [{ value: 'square', label: 'Square' }, { value: 'hex', label: 'Regular hex' }] as const;
const MIN_VIEW_ZOOM = 0.35;
const REFRAME_MS = 320;
const SLIDER_SETTLE_MS = 140;
const PREVIEW_PIXEL_BUDGET = 120_000;

type Frame = Point & { scale: number };

function disclosure(label: string, ...content: HTMLElement[]) {
  const details = el('details', 'geometry-debug');
  details.append(el('summary', '', label), ...content);
  return details;
}

function measuredSlider(
  label: string, min: number, max: number, step: number, initial: number, format: (value: number) => string,
  change: (value: number) => void, signal: AbortSignal,
) {
  const field = slider(label, min, max, step, initial, value => {
    showValue(value);
    change(value);
  }, signal, { resetTo: initial });
  const input = field.querySelector('input')!;
  const output = field.querySelector('output')!;
  function showValue(value: number) {
    const text = format(value);
    output.value = text;
    input.setAttribute('aria-valuetext', text);
  }
  showValue(initial);
  return { field, set(value: number) { input.value = String(value); showValue(value); } };
}

export function mountGeometryLab(shell: PilotShell, params: URLSearchParams) {
  const { root, signal } = shell;
  root.classList.add('p-geometry-lab');
  const openIsland = params.get('arrangement') === 'island' && params.get('shape') !== 'hex';
  let mode: 'geometry' | 'texturing' | 'composition' = openIsland ? 'composition' : 'geometry';
  const workspace = createLabWorkspace(shell, {
    title: 'Geometry Lab',
    modes: [
      { value: 'geometry', label: 'Geometry', icon: 'M10 1.8 17.4 6v8L10 18.2 2.6 14V6zM2.6 6 10 10.2 17.4 6M10 10.2v8' },
      { value: 'texturing', label: 'Texturing', icon: 'M2.5 3.5h15v13h-15zM2.5 13.5l4.8-4.8 3.2 3.2 2.1-2.1 4.9 4.9M13.8 6.5h.2' },
      { value: 'composition', label: 'Composition', icon: 'M2.5 2.5h6v6h-6zM11.5 2.5h6v6h-6zM2.5 11.5h6v6h-6zM11.5 11.5h6v6h-6z' },
    ] as const,
    initialMode: mode,
    onModeChange: next => {
      preview.finish();
      mode = next;
      closeLandmarks(false);
      viewport.setAttribute('aria-describedby', mode === 'composition' ? compositionInspector.helpId : elevationHelp.id);
      refreshComposition();
    },
  });
  const readShape = params.get('shape');
  if (readShape !== null && readShape !== 'square' && readShape !== 'hex') {
    throw new Error('Unknown geometry shape. Use square or hex.');
  }
  let topology: Topology = readShape === 'hex' ? 'hex' : 'square';
  let arrangement: Arrangement = openIsland ? 'island' : 'single';
  let pendingArrangement: Arrangement | undefined;
  let yaw = CAMERA_YAW_DEGREES, elevation = CAMERA_ELEVATION_DEGREES;
  let blockHeight = BLOCK_HEIGHT.initial;
  let tile = buildPrimitive(topology, blockHeight);
  const mesh: MeshView = { wire: false, constraints: false, canonicalView: true };
  let layout = buildFlatArrangement(topology, arrangement, blockHeight);
  let levels = arrangementElevations(arrangement);
  let selectedTile: string | undefined;
  let hoveredTile: string | undefined;
  let pointer: Point | undefined;
  let pressed: (Point & { id: number; dragged: boolean }) | undefined;
  let terrain = buildElevatedArrangement(topology, arrangement, blockHeight, levels);
  const bevel = { ...BLOCK_BEVEL };
  let modular = buildModularTerrain(terrain, bevel, blockHeight);
  let smoothNormals = false;
  let waterFaces = arrangementWater(terrain);
  let view = initialViewportCamera();
  let framing: Frame;
  let animation = 0, settleTimer = 0;
  let sliderPointer: { id: number; needsFit: boolean } | undefined;
  let guides = false, showWater = true;
  let landmarkEditor: { panel: ReturnType<typeof createLandmarkEditor>; session: LandmarkSession; resize: ResizeObserver } | undefined;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const viewport = workspace.viewport;
  viewport.classList.add('geometry-viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'group');
  viewport.setAttribute('aria-label', 'Geometry viewport');
  const canvas = el('canvas', 'geometry-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Reference geometry');
  const hoverLabel = el('output', 'geometry-hover-label');
  hoverLabel.hidden = true;
  hoverLabel.setAttribute('aria-live', 'off');
  viewport.append(canvas, hoverLabel);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Geometry Lab requires Canvas 2D.');
  const ctx = context;
  const preview = createInteractivePreview(signal, paint);
  function startPreview(hold = false) {
    if (landmarkEditor) return;
    canvas.setAttribute('data-interactive-preview', '');
    preview.interact(hold);
  }
  function draw() { preview.draw(); }
  const geometry = section('Terrain');
  const shapeControl = choices('Tile shape', shapes, topology, value => {
    if (topology === value) return;
    finishArrangement();
    topology = value;
    const hash = new URLSearchParams(window.location.hash.split('?')[1]);
    hash.set('shape', topology);
    if (topology === 'hex' && arrangement === 'island') {
      arrangement = 'cluster';
      hash.delete('arrangement');
    }
    hash.delete('fixture');
    window.history.replaceState(window.history.state, '', `#/geometry-lab?${hash.toString()}`);
    syncArrangement();
    openArrangement();
    fit();
  }, signal);
  const arrangementInputs: HTMLSelectElement[] = [];
  function syncArrangement() {
    arrangementInputs.forEach(input => {
      const island = Array.from(input.options).find(option => option.value === 'island')!;
      island.disabled = topology !== 'square';
      input.value = pendingArrangement ?? arrangement;
    });
  }
  function arrangementControl() {
    const input = el('select');
    input.setAttribute('aria-label', 'Arrangement');
    for (const { value, label } of arrangements) {
      const option = el('option', '', label);
      option.value = value;
      input.append(option);
    }
    arrangementInputs.push(input);
    syncArrangement();
    input.addEventListener('change', () => {
      const selected = arrangements.find(option => option.value === input.value);
      if (!selected) return;
      pendingArrangement = selected.value === arrangement ? undefined : selected.value;
      syncArrangement();
      // Keep the smaller layout on screen while zooming out, not at single-tile scale.
      const incoming = pendingTerrain();
      if (!incoming || incoming.cells.length <= terrain.cells.length || reducedMotion.matches) finishArrangement();
      fit();
    }, { signal });
    return createLabField('Arrangement', input);
  }
  const units = (value: number) => `${value.toFixed(2)} units`;
  const heightText = (value: number) => value < 0 ? `−${units(-value)}` : units(value);
  const degrees = (value: number) => `${value}°`;
  const heightHelp = el('p', 'p-muted');
  heightHelp.id = 'geometry-block-height-help';
  const blockHeightControl = measuredSlider('Block Height', BLOCK_HEIGHT.min, BLOCK_HEIGHT.max, BLOCK_HEIGHT.step,
    blockHeight, units, value => {
      blockHeight = value;
      rebuild();
      settleAfterSlider();
    }, signal);
  blockHeightControl.field.querySelector('input')!.setAttribute('aria-describedby', heightHelp.id);
  geometry.append(shapeControl.element, arrangementControl(), blockHeightControl.field, heightHelp);

  const bevelSection = el('div', 'p-section');
  const bevelHelp = el('p', 'p-muted', 'Width rounds each block. Segments refine the curve. Smooth normals only change Clay shading.');
  bevelHelp.id = 'geometry-bevel-help';
  const bevelUnits = (value: number) => `${value.toFixed(3).replace(/0$/, '')} units`;
  const bevelWidthControls = ([
    ['top', 'Bevel width'], ['bottom', 'Bottom bevel width'], ['vertical', 'Vertical bevel width'],
  ] as const).map(([edge, label]) => {
    const control = measuredSlider(label, BEVEL_WIDTH.min, BEVEL_WIDTH.max, BEVEL_WIDTH.step,
      BLOCK_BEVEL[edge], bevelUnits, value => {
        bevel[edge] = value;
        rebuildBevel();
        draw();
      }, signal);
    control.field.querySelector('input')!.setAttribute('aria-describedby', bevelHelp.id);
    return control;
  });
  const bevelSegments = measuredSlider('Bevel segments', BEVEL_SEGMENTS.min, BEVEL_SEGMENTS.max, 1,
    BLOCK_BEVEL.segments, String, value => { bevel.segments = value; rebuildBevel(); draw(); }, signal);
  bevelSegments.field.querySelector('input')!.setAttribute('aria-describedby', bevelHelp.id);
  const smooth = createLabToggle('Smooth normals', smoothNormals, value => { smoothNormals = value; draw(); }, signal);
  smooth.input.setAttribute('aria-describedby', bevelHelp.id);
  bevelSection.append(...bevelWidthControls.map(control => control.field), bevelSegments.field, smooth.element, bevelHelp);

  const tileElevation = measuredSlider('Selected tile elevation', MIN_LAB_ELEVATION_LEVEL * ELEVATION_STEP,
    MAX_LAB_ELEVATION_LEVEL * ELEVATION_STEP, ELEVATION_STEP, SEA_LEVEL, heightText, value => {
      if (selectedTile === undefined) return;
      stopReframe();
      levels.set(selectedTile, Math.round(value / ELEVATION_STEP));
      rebuildTerrain();
      settleAfterSlider();
    }, signal);
  const heightInput = tileElevation.field.querySelector('input')!;
  const seaMark = el('p', 'p-muted geometry-sea-mark', `${units(SEA_LEVEL)} · Sea level`);
  seaMark.id = 'geometry-sea-mark';
  const elevationHelp = el('p', 'p-muted geometry-elevation-help', 'Select a tile top to edit its elevation.');
  elevationHelp.id = 'geometry-elevation-help';
  heightInput.setAttribute('aria-describedby', `${elevationHelp.id} ${seaMark.id}`);
  viewport.setAttribute('aria-describedby', elevationHelp.id);
  geometry.append(tileElevation.field, elevationHelp, seaMark, action('Reset elevations', () => {
    stopReframe();
    finishArrangement();
    levels = arrangementElevations(arrangement);
    rebuildTerrain();
    if (arrangement === 'island') fit();
  }, signal));

  const water = el('div', 'p-section');
  const { element: waterLabel, input: waterInput } = createLabToggle('Show water', showWater,
    checked => { showWater = checked; draw(); }, signal);
  const waterHelp = el('span', 'p-sr-only', 'Water covers tiles below sea level. Submerged tiles remain selectable.');
  waterHelp.id = 'geometry-water-help';
  waterInput.setAttribute('aria-describedby', waterHelp.id);
  waterLabel.title = waterHelp.textContent ?? '';
  water.append(waterLabel, waterHelp);

  const camera = createLabToolbarPopover('Camera', signal);
  const elevationControl = measuredSlider('Camera elevation', 5, 90, 1, elevation, degrees, value => {
    elevation = value; updateMeshCamera();
    settleAfterSlider();
  }, signal);
  const yawControl = measuredSlider('Camera yaw', 0, 360, 1, yaw, degrees, value => {
    yaw = value; updateMeshCamera();
    settleAfterSlider();
  }, signal);
  function isRange(target: EventTarget | null) {
    return target instanceof HTMLInputElement && target.type === 'range' && !target.disabled;
  }
  root.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !isRange(event.target)) return;
    const needsFit = Boolean(animation || settleTimer);
    stopReframe();
    sliderPointer = { id: event.pointerId, needsFit };
  }, { capture: true, signal });
  root.addEventListener('input', event => {
    if (isRange(event.target)) startPreview(Boolean(sliderPointer));
  }, { capture: true, signal });
  function releaseSlider() {
    if (!sliderPointer) return;
    const { needsFit } = sliderPointer;
    sliderPointer = undefined;
    preview.release();
    if (needsFit) settleAfterSlider();
  }
  function endSliderPointer(event: PointerEvent) {
    if (sliderPointer?.id === event.pointerId) releaseSlider();
  }
  window.addEventListener('pointerup', endSliderPointer, { capture: true, signal });
  window.addEventListener('pointercancel', endSliderPointer, { capture: true, signal });
  window.addEventListener('blur', releaseSlider, { signal });
  camera.content.append(elevationControl.field, yawControl.field, action('Reset camera', () => {
    elevation = CAMERA_ELEVATION_DEGREES;
    yaw = CAMERA_YAW_DEGREES;
    elevationControl.set(elevation);
    yawControl.set(yaw);
    updateMeshCamera();
    fit();
  }, signal));

  const { element: guideLabel, input: guideInput } = createLabToggle('Guides', guides,
    checked => { guides = checked; draw(); }, signal);
  guideInput.setAttribute('aria-label', 'Show geometry guides');
  guideLabel.title = 'Show geometry guides';
  workspace.toolbar.setAttribute('aria-label', 'Geometry view controls');
  workspace.toolbar.append(camera.element, guideLabel, ...viewZoomButtons(() => zoom(0.8), () => zoom(1.25), fit, signal));

  const information = el('details', 'geometry-debug');
  information.append(el('summary', '', 'Geometry information'));
  function measurements(heading: string, labels: string[]) {
    const list = el('dl', 'geometry-measurements');
    information.append(el('h3', 'p-muted geometry-measurement-heading', heading), list);
    return labels.map(label => {
      const value = el('dd');
      list.append(el('dt', '', label), value);
      return value;
    });
  }
  const values = [
    ...measurements('Per tile', ['Surface area', 'Flat-to-flat width', 'Top vertices', 'Block height', 'Column volume']),
    ...measurements('Arrangement', ['Tile count', 'Combined top surface area']),
  ];
  workspace.inspector('geometry').append(geometry, disclosure('Bevel', bevelSection), disclosure('Water', water), information);
  const composition = createArtworkComposition(signal, refreshComposition);
  composition.useIsland(openIsland);
  let islandLoad: Promise<void> | undefined;
  let islandReady = false;
  const texturing = createTexturingInspector(signal,
    () => selectedTile === undefined ? undefined : { terrain, cellId: selectedTile }, draw,
    { open: openLandmarks, close: closeLandmarks }, composition.save, mesh, meshChanged);
  const libraryActions = {
    importFiles(files: readonly File[]) { void composition.importFiles(files, topology); },
    select: (id: string) => composition.select(id),
    remove: (id: string) => { composition.remove(id); },
  };
  const texturingLibrary = createCompositionInspector(signal, undefined, libraryActions);
  workspace.inspector('texturing').append(...texturingLibrary.sections, ...texturing.sections);
  const compositionInspector = createCompositionInspector(signal, arrangementControl(), {
    ...libraryActions,
    distributeSets: () => composition.distributeSets(terrain),
    selectSet: id => composition.selectSet(id),
    createSet: name => composition.createSet(name),
    setRole: (role, id) => composition.setRole(role, id, topology),
  });
  const diagnostics = createEdgeDiagnostics(signal, draw);
  texturing.advanced.append(diagnostics.element);
  workspace.inspector('composition').append(...compositionInspector.sections);
  if (openIsland) viewport.setAttribute('aria-describedby', compositionInspector.helpId);

  function loadIslandArtwork() {
    if (islandReady || islandLoad) return;
    islandLoad = (async () => {
      try {
        const { islandTextures } = await import('./island-artwork');
        const files = await Promise.all(islandTextures.map(async ([name, url]) => {
          const response = await fetch(url, { signal });
          if (!response.ok) throw new Error(`Could not load ${name}: HTTP ${response.status}.`);
          return new File([await response.blob()], name, { type: 'image/png' });
        }));
        await composition.waitForIdle();
        if (signal.aborted || arrangement !== 'island') return;
        await composition.importFiles(files, 'square', 'island');
        if (signal.aborted || arrangement !== 'island') return;
        composition.applyIslandArtwork([islandTextures[0][0], islandTextures[1][0], islandTextures[2][0]]);
        islandReady = true;
      } catch (error) {
        if (!signal.aborted) shell.showError(error);
      } finally {
        islandLoad = undefined;
      }
    })();
  }

  function refreshComposition() {
    const library = composition.view(terrain);
    compositionInspector.update(library);
    texturingLibrary.update(library);
    texturing.openArtwork(composition.selected);
    const adjusted = modular.blocks.some(block => block.top - block.bottom !== blockHeight);
    const heightHint = adjusted ? 'Supporting layers adjust to meet the base.' : '';
    heightHelp.hidden = !adjusted;
    if (heightHelp.textContent !== heightHint) heightHelp.textContent = heightHint;
    draw();
  }

  function meshChanged() {
    refreshComposition();
  }

  function updateMeshCamera() {
    const canonical = yaw === CAMERA_YAW_DEGREES && elevation === CAMERA_ELEVATION_DEGREES;
    if (canonical === mesh.canonicalView) draw();
    else {
      mesh.canonicalView = canonical;
      meshChanged();
    }
  }

  function openLandmarks(session: LandmarkSession) {
    if (landmarkEditor) return;
    stopReframe();
    preview.finish();
    canvas.removeAttribute('data-interactive-preview');
    pendingArrangement = undefined;
    syncArrangement();
    const panel = createLandmarkEditor({
      signal, source: session.image, landmarks: session.landmarks, edges: session.edges,
      points: session.points, move: session.move, annotation: session.annotation, done: closeLandmarks,
    });
    const resize = new ResizeObserver(drawLandmarks);
    landmarkEditor = { panel, session, resize };
    pointer = undefined;
    viewport.before(panel.element);
    panel.right.prepend(canvas);
    viewport.hidden = true;
    workspace.toolbar.hidden = true;
    resize.observe(panel.right);
    drawLandmarks();
    revealViewport(panel.element);
  }

  function closeLandmarks(restoreFocus = true) {
    const editing = landmarkEditor;
    if (!editing) return;
    landmarkEditor = undefined;
    editing.resize.disconnect();
    viewport.prepend(canvas);
    editing.panel.destroy();
    editing.panel.element.remove();
    viewport.hidden = false;
    workspace.toolbar.hidden = false;
    const resized = width !== viewport.clientWidth || height !== viewport.clientHeight;
    width = viewport.clientWidth;
    height = viewport.clientHeight;
    if (!signal.aborted) {
      if (resized) fit();
      editing.session.finish?.();
      draw();
      revealViewport(viewport);
      if (restoreFocus && mode === 'texturing') editing.session.trigger.focus({ preventScroll: true });
    }
  }

  function revealViewport(element: HTMLElement) {
    if (!reducedMotion.matches) element.animate([{ opacity: .65 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  }

  function drawLandmarks() {
    const editing = landmarkEditor;
    if (!editing) return;
    const { panel, session } = editing;
    const w = panel.right.clientWidth, h = panel.right.clientHeight;
    if (!w || !h) return;
    const device = Math.min(1.5, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(w * device), pixelHeight = Math.round(h * device);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const pixelsX = pixelWidth / w, pixelsY = pixelHeight / h;
    const { frame, scene } = session.reference;
    const padding = Math.min(26, w * .08, h * .08);
    const fitScale = Math.min((w - 2 * padding) / frame.width, (h - 2 * padding) / frame.height);
    const x = (w - frame.width * fitScale) / 2, y = (h - frame.height * fitScale) / 2;
    const canonical = orthographicProjection(CAMERA_YAW_DEGREES, CAMERA_ELEVATION_DEGREES).project;
    drawElevation(ctx, scene, {
      width: pixelWidth, height: pixelHeight, pixelsPerUnit: frame.pixelsPerUnit * fitScale * pixelsX,
      origin: { x: (x + frame.origin.x * fitScale) * pixelsX, y: (y + frame.origin.y * fitScale) * pixelsY },
    }, vertex => {
      const point = canonical(vertex);
      return { ...point, y: point.y * pixelsY / pixelsX };
    }, pixelsX, false, undefined, undefined, session.projection?.());
    panel.setDestination(session.destinations.map(destination => ({
      x: x + destination.x * fitScale, y: y + destination.y * fitScale,
    })));
    panel.refresh();
  }

  function updateSummary() {
    const level = selectedTile === undefined ? 0 : levels.get(selectedTile) ?? 0;
    heightInput.disabled = selectedTile === undefined;
    elevationHelp.hidden = selectedTile !== undefined;
    tileElevation.set(level * ELEVATION_STEP);
    texturing.refresh();
    refreshComposition();
    const valuesText = [`${tile.area.toFixed(2)} units²`, `${tile.width.toFixed(3)} units`,
      String(tile.top.vertices.length), units(blockHeight), `${(tile.area * (level * ELEVATION_STEP - terrain.foundationBottom)).toFixed(3)} units³`,
      String(layout.tiles.length), `${layout.area.toFixed(2)} units²`];
    values.forEach((value, i) => { value.textContent = valuesText[i]; });
  }

  function openArrangement(retainArtwork = false) {
    levels = arrangementElevations(arrangement);
    selectedTile = undefined;
    rebuild(retainArtwork);
  }

  function rebuild(retainArtwork = false) {
    tile = buildPrimitive(topology, blockHeight);
    layout = buildFlatArrangement(topology, arrangement, blockHeight);
    rebuildTerrain(retainArtwork);
  }

  function rebuildTerrain(retainArtwork = false) {
    const previous = terrain;
    terrain = buildElevatedArrangement(topology, arrangement, blockHeight, levels);
    rebuildBevel();
    if (retainArtwork) composition.updateLayout(previous, terrain);
    waterFaces = arrangementWater(terrain);
    updateSummary();
  }

  function rebuildBevel() {
    modular = buildModularTerrain(terrain, bevel, blockHeight);
  }

  function pendingTerrain() {
    return pendingArrangement === undefined ? undefined
      : buildElevatedArrangement(topology, pendingArrangement, blockHeight, arrangementElevations(pendingArrangement));
  }

  function finishArrangement() {
    if (pendingArrangement === undefined) return;
    const wasIsland = arrangement === 'island';
    arrangement = pendingArrangement;
    pendingArrangement = undefined;
    syncArrangement();
    const isIsland = arrangement === 'island';
    if (wasIsland || isIsland) {
      const hash = new URLSearchParams(window.location.hash.split('?')[1]);
      if (isIsland) hash.set('arrangement', 'island');
      else hash.delete('arrangement');
      const query = hash.toString();
      window.history.replaceState(window.history.state, '', `#/geometry-lab${query ? `?${query}` : ''}`);
      composition.useIsland(isIsland);
    }
    openArrangement(!wasIsland && !isIsland);
    if (isIsland) loadIslandArtwork();
  }

  function projectedBounds(mesh = terrain, water = showWater ? waterFaces : []) {
    const project = orthographicProjection(yaw, elevation).project;
    const points = [...mesh.faces, ...water].flatMap(face => face.vertices.map(project));
    const left = Math.min(...points.map(p => p.x)), right = Math.max(...points.map(p => p.x));
    const upper = Math.min(...points.map(p => p.y)), lower = Math.max(...points.map(p => p.y));
    return { x: (left + right) / 2, y: (upper + lower) / 2, width: right - left, height: lower - upper };
  }

  function fittedFrame(): Frame {
    const width = Math.max(1, viewport.clientWidth), height = Math.max(1, viewport.clientHeight);
    const padding = Math.min(42, width * .075, height * .075);
    const verticalPadding = Math.min(height / 4, Math.max(padding, workspace.fitClearance()));
    const next = pendingTerrain();
    const mesh = next ? projectedBounds(next, showWater ? arrangementWater(next) : []) : projectedBounds();
    return { x: mesh.x, y: mesh.y, scale: Math.min((width - 2 * padding) / mesh.width, (height - 2 * verticalPadding) / mesh.height) };
  }

  function bounds() {
    const mesh = projectedBounds();
    return { width: viewport.clientWidth, height: viewport.clientHeight,
      contentWidth: mesh.width * framing.scale, contentHeight: mesh.height * framing.scale, minZoom: MIN_VIEW_ZOOM };
  }

  function stopReframe() {
    cancelAnimationFrame(animation);
    window.clearTimeout(settleTimer);
    animation = settleTimer = 0;
  }

  function settleAfterSlider() {
    if (sliderPointer) {
      sliderPointer.needsFit = true;
      return;
    }
    stopReframe();
    settleTimer = window.setTimeout(fit, SLIDER_SETTLE_MS);
  }

  function fit() {
    stopReframe();
    if (sliderPointer) {
      sliderPointer.needsFit = true;
      return;
    }
    const scale = framing.scale * view.zoom;
    const from = { x: framing.x - view.x / scale, y: framing.y - view.y / scale, scale };
    const target = fittedFrame();
    view = initialViewportCamera();
    if (reducedMotion.matches || Math.max(
      Math.abs(from.x - target.x) * target.scale, Math.abs(from.y - target.y) * target.scale,
      Math.abs(from.scale - target.scale),
    ) < .1) {
      preview.finish();
      framing = target;
      finishArrangement();
      draw();
      return;
    }
    framing = from;
    const duration = Math.min(640, REFRAME_MS + 120 * Math.abs(Math.log2(target.scale / from.scale)));
    let start: number | undefined;
    const tick = (now: number) => {
      start ??= now;
      const t = Math.min(1, (now - start) / duration);
      const ease = t * t * (3 - 2 * t);
      const mix = (a: number, b: number) => a + (b - a) * ease;
      framing = t === 1 ? target : { x: mix(from.x, target.x), y: mix(from.y, target.y),
        scale: from.scale * (target.scale / from.scale) ** ease };
      if (t === 1) {
        preview.finish();
        const changesLayout = pendingArrangement !== undefined;
        finishArrangement();
        if (!changesLayout) draw();
      } else {
        startPreview();
        draw();
      }
      animation = t < 1 ? requestAnimationFrame(tick) : 0;
    };
    animation = requestAnimationFrame(tick);
  }
  function zoom(factor: number, at: Point = { x: 0, y: 0 }) {
    stopReframe();
    finishArrangement();
    view = zoomCamera(view, view.zoom * factor, at, bounds());
    draw();
  }

  function screenTransform() {
    const project = orthographicProjection(yaw, elevation).project;
    const scale = framing.scale * view.zoom;
    const origin = {
      x: viewport.clientWidth / 2 + view.x - framing.x * scale,
      y: viewport.clientHeight / 2 + view.y - framing.y * scale,
    };
    return { project, origin, scale, screen(point: Vertex) {
      const { x, y } = project(point);
      return { x: origin.x + x * scale, y: origin.y + y * scale };
    } };
  }

  function screenGeometry() {
    const { project, scale, screen } = screenTransform();
    const raised = terrain.cells.some(cell => cell.level !== 0);
    const wallFaces = raised ? terrain.faces.filter(face => face.kind === 'side') : layout.walls;
    const walls = wallFaces.flatMap(face => {
      const projected = face.vertices.map(project);
      return signedArea(projected) > TOLERANCE ? [{ face, points: face.vertices.map(screen) }] : [];
    });
    const top = tile.top.vertices.map(screen);
    return {
      walls, top, anchor: screen(tile.anchor), scale,
      outline: layout.outline.map(screen),
      edges: layout.gridEdges.map(edge => [screen({ ...edge.start, z: 0 }), screen({ ...edge.end, z: 0 })]),
      anchors: terrain.cells.map(cell => screen(anchor(topology, cell))),
      tops: terrain.faces.filter(face => face.kind === 'top').map(face => ({ id: face.cellId, points: face.vertices.map(screen) })),
    };
  }

  function tileAt(point: Point) {
    const rect = viewport.getBoundingClientRect();
    const x = point.x - rect.left, y = point.y - rect.top;
    if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return undefined;
    const { origin, project, scale } = screenTransform();
    return pickTop(terrain, { origin, pixelsPerUnit: scale, width: rect.width, height: rect.height }, { x, y }, project);
  }

  function updateHover() {
    const placing = mode === 'composition' && composition.canPlace(terrain);
    const next = pointer && !pressed?.dragged && (mode !== 'composition' || placing) ? tileAt(pointer) : undefined;
    const cell = next === undefined ? undefined : terrain.cells.find(cell => addressId(cell.address) === next);
    hoverLabel.hidden = !cell;
    if (cell) {
      const label = placing ? `Apply ${composition.currentSet.name}` : `Tile elevation: ${heightText(cell.level * ELEVATION_STEP)}`;
      if (hoverLabel.textContent !== label) hoverLabel.textContent = label;
    }
    if (next === hoveredTile) return false;
    hoveredTile = next;
    viewport.toggleAttribute('data-tile-hover', next !== undefined);
    return true;
  }

  function paint(draft: boolean) {
    if (landmarkEditor) { drawLandmarks(); return; }
    const width = viewport.clientWidth, height = viewport.clientHeight;
    if (!width || !height) return;
    updateHover();
    const fullDpr = Math.min(2, window.devicePixelRatio || 1);
    const dpr = draft ? Math.min(fullDpr, .65, Math.sqrt(PREVIEW_PIXEL_BUDGET / (width * height))) : fullDpr;
    const round = draft ? Math.floor : Math.round;
    const pixelWidth = Math.max(1, round(width * dpr)), pixelHeight = Math.max(1, round(height * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const artwork = new Map<string, ArtworkProjection>();
    const selection = mode === 'composition' ? undefined : selectedTile;
    const overlays = mode !== 'geometry' ? diagnostics.active() : undefined;
    if (mode !== 'geometry') {
      const paint = composition.layerArtwork(terrain, mode === 'texturing');
      const cellOrigins = new Map(terrain.cells.map(({ address }) => [addressId(address), center(topology, address)]));
      for (const block of modular.blocks) {
        const entry = paint(block.cellId, block.fromTop, block.columnSize);
        if (!entry) continue;
        const sample = projectBlockArtwork(entry.study, { ...cellOrigins.get(block.cellId)!, z: block.top },
          block.top - block.bottom, { ...mesh, wire: mode === 'texturing' && mesh.wire, constraints: mode === 'texturing' && mesh.constraints });
        if (sample) artwork.set(block.id, sample);
      }
    }
    const surface = modular.scene;
    const { project, origin, scale } = screenTransform();
    const density = pixelWidth / width, verticalDensity = pixelHeight / height;
    const scene = showWater && waterFaces.length
      ? { ...surface, water: true, faces: [...surface.faces, ...waterFaces] } : surface;
    drawElevation(ctx, scene, {
      width: pixelWidth, height: pixelHeight, origin: { x: origin.x * density, y: origin.y * verticalDensity },
      pixelsPerUnit: scale * density,
    }, point => {
      const result = project(point);
      return { ...result, y: result.y * verticalDensity / density };
    }, density, guides, selection, hoveredTile, artwork.size ? artwork : undefined, overlays, terrain, smoothNormals);
    if (!draft) canvas.removeAttribute('data-interactive-preview');
  }

  viewport.addEventListener('pointerdown', event => {
    if (event.isPrimary && event.button === 0) pressed = { x: event.clientX, y: event.clientY, id: event.pointerId, dragged: false };
  }, { signal });
  viewport.addEventListener('pointermove', event => {
    if (pressed?.id === event.pointerId && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 4) pressed.dragged = true;
    pointer = event.pointerType === 'touch' ? undefined : { x: event.clientX, y: event.clientY };
    if (updateHover() && !pressed?.dragged) draw();
  }, { signal });
  viewport.addEventListener('pointerleave', () => { pointer = undefined; if (updateHover()) draw(); }, { signal });
  function cancelPointer() {
    if (!pressed) return;
    if (pressed.dragged) preview.release();
    pressed = pointer = undefined;
    if (updateHover()) draw();
  }
  viewport.addEventListener('pointercancel', cancelPointer, { signal });
  viewport.addEventListener('lostpointercapture', cancelPointer, { signal });
  viewport.addEventListener('pointerup', event => {
    if (pressed?.id !== event.pointerId) return;
    const { dragged } = pressed;
    pressed = undefined;
    if (dragged) preview.release();
    const point = { x: event.clientX, y: event.clientY };
    pointer = event.pointerType === 'touch' ? undefined : point;
    if (!dragged) {
      const id = tileAt(point);
      if (mode === 'composition') {
        if (id !== undefined) composition.place(terrain, id);
      } else {
        selectedTile = id;
        updateSummary();
      }
    }
    draw();
  }, { signal });
  const release = bindViewportNavigation(viewport, {
    signal, fit,
    zoom(factor, at) { startPreview(); zoom(factor, at); },
    pan(dx, dy) {
      if (pressed && !pressed.dragged) return;
      stopReframe();
      startPreview(Boolean(pressed?.dragged));
      finishArrangement();
      view = constrainCamera({ ...view, x: view.x + dx, y: view.y + dy }, bounds());
      draw();
    },
  });
  let width = viewport.clientWidth, height = viewport.clientHeight;
  framing = fittedFrame();
  const resize = new ResizeObserver(() => {
    if (landmarkEditor) return;
    if (width === viewport.clientWidth && height === viewport.clientHeight) return;
    width = viewport.clientWidth;
    height = viewport.clientHeight;
    fit();
  });
  resize.observe(viewport);
  reducedMotion.addEventListener('change', () => { if (reducedMotion.matches && animation) fit(); }, { signal });
  updateSummary();
  void composition.restore();
  if (openIsland) loadIslandArtwork();
  draw();
  return {
    destroy() { stopReframe(); resize.disconnect(); release(); closeLandmarks(false); },
    snapshot() {
      const { walls, ...screen } = screenGeometry();
      const texture = texturing.snapshot();
      return { topology, arrangement, layout, terrain, waterFaces, showWater, selectedTile, tile, yaw, elevation, view, guides,
        mode, editingLandmarks: Boolean(landmarkEditor), texturing: texture, composition: composition.snapshot(terrain, modular.blocks),
        diagnostics: diagnostics.snapshot(),
        construction: { preferred: blockHeight, blocks: modular.blocks, foundationBottom: terrain.foundationBottom },
        meshDeformation: { ...mesh, ...texture.deformation },
        reframing: Boolean(animation || settleTimer),
        screen: { ...screen, walls: walls.map(wall => wall.points) } };
    },
  };
}
