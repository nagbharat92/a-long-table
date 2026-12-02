import { createLabField, createLabToggle, createLabToolbarPopover, createLabWorkspace } from '../pilot/lab-workspace';
import { action, choices, el, section, slider, type PilotShell } from '../pilot/ui';
import { viewZoomButtons } from '../pilot/view-hud';
import { bindViewportNavigation, constrainCamera, initialViewportCamera, zoomCamera } from '../pilot/viewport-camera';
import '../pilot/viewport-camera.css';
import {
  addressId, anchor, arrangements, arrangementWater, buildElevatedArrangement, buildFlatArrangement, buildPrimitive,
  CAMERA_ELEVATION_DEGREES, CAMERA_YAW_DEGREES, ELEVATION_STEP, MAX_EXTRUSION, MAX_LAB_ELEVATION_LEVEL, MIN_LAB_ELEVATION_LEVEL,
  orthographicProjection, SEA_LEVEL, signedArea, TOLERANCE, type Arrangement, type Face, type Point, type Topology, type Vertex,
} from './geometry';
import { drawElevation, hoverInk, pickTop } from './elevation-view';
import { createArtworkComposition } from './composition';
import { createCompositionInspector } from './composition-inspector';
import { createEdgeDiagnostics } from './edge-diagnostics';
import type { MeshView } from './mesh-controls';
import { faceColor } from './reference';
import { createLandmarkEditor } from './landmark-editor';
import { createTexturingInspector, type LandmarkSession } from './texturing';
import './lab.css';

const shapes = [{ value: 'square', label: 'Square' }, { value: 'hex', label: 'Regular hex' }] as const;
const DEFAULT_EXTRUSION = 0.5;
const MIN_VIEW_ZOOM = 0.35;
const REFRAME_MS = 320;
const SLIDER_SETTLE_MS = 140;

type ScreenWall = { face: Face; points: Point[] };
type Frame = Point & { scale: number };

function backToFront(walls: readonly ScreenWall[]) {
  const pending = new Set(walls);
  const ordered: ScreenWall[] = [];
  function drawFirst(wall: ScreenWall) {
    if (!pending.delete(wall)) return;
    const [, , a, b] = wall.points;
    for (const other of pending) {
      const [, , c, d] = other.points;
      const left = Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
      const right = Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x));
      if (right - left <= TOLERANCE) continue;
      const x = (left + right) / 2;
      const yAt = (p: Point, q: Point) => p.y + (q.y - p.y) * (x - p.x) / (q.x - p.x);
      // At a shared screen X, a higher top edge is farther away. Top edges never cross in plan.
      if (yAt(c, d) < yAt(a, b) - TOLERANCE) drawFirst(other);
    }
    ordered.push(wall);
  }
  walls.forEach(drawFirst);
  return ordered;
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
  let mode: 'geometry' | 'texturing' | 'composition' = 'geometry';
  const workspace = createLabWorkspace(shell, {
    title: 'Geometry Lab',
    modes: [
      { value: 'geometry', label: 'Geometry' }, { value: 'texturing', label: 'Texturing' },
      { value: 'composition', label: 'Composition' },
    ] as const,
    initialMode: 'geometry',
    onModeChange: next => {
      mode = next;
      closeLandmarks(false);
      viewport.setAttribute('aria-describedby', mode === 'composition' ? compositionInspector.helpId : elevationHelp.id);
      draw();
    },
  });
  const readShape = params.get('shape');
  if (readShape !== null && readShape !== 'square' && readShape !== 'hex') {
    throw new Error('Unknown geometry shape. Use square or hex.');
  }
  let topology: Topology = readShape === 'hex' ? 'hex' : 'square';
  let arrangement: Arrangement = 'single';
  let pendingArrangement: Arrangement | undefined;
  let yaw = CAMERA_YAW_DEGREES, elevation = CAMERA_ELEVATION_DEGREES;
  let tile = buildPrimitive(topology, DEFAULT_EXTRUSION);
  const mesh: MeshView = { wire: false, constraints: false,
    canonicalView: true, extrusion: tile.extrusion };
  let layout = buildFlatArrangement(topology, arrangement, tile.extrusion);
  const levels = new Map<string, number>();
  let selectedTile: string | undefined;
  let hoveredTile: string | undefined;
  let pointer: Point | undefined;
  let pressed: (Point & { id: number; dragged: boolean }) | undefined;
  let terrain = buildElevatedArrangement(topology, arrangement, tile.extrusion, levels);
  let waterFaces = arrangementWater(terrain);
  let view = initialViewportCamera();
  let framing: Frame;
  let animation = 0, settleTimer = 0;
  let sliderPointer: { id: number; needsFit: boolean } | undefined;
  let guides = true, showWater = true;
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
  const geometry = section('Terrain');
  const shapeControl = choices('Tile shape', shapes, topology, value => {
    if (topology === value) return;
    finishArrangement();
    topology = value;
    const hash = new URLSearchParams(window.location.hash.split('?')[1]);
    hash.set('shape', topology);
    hash.delete('fixture');
    window.history.replaceState(window.history.state, '', `#/geometry-lab?${hash.toString()}`);
    openArrangement();
    fit();
  }, signal);
  const arrangementInputs: HTMLSelectElement[] = [];
  function syncArrangement() {
    arrangementInputs.forEach(input => { input.value = pendingArrangement ?? arrangement; });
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
    input.value = arrangement;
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
  const depthControl = measuredSlider('Extrusion', 0, MAX_EXTRUSION, 0.25, DEFAULT_EXTRUSION, units, value => {
    rebuild(value);
    settleAfterSlider();
  }, signal);
  geometry.append(shapeControl.element, arrangementControl(), depthControl.field);

  const terrainControls = section('Elevation');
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
  terrainControls.append(elevationHelp, tileElevation.field, seaMark, action('Reset elevations', () => {
    stopReframe();
    finishArrangement();
    levels.clear();
    rebuildTerrain();
  }, signal));

  const water = section('Water');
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
  for (const { field } of [depthControl, tileElevation, elevationControl, yawControl]) {
    field.querySelector('input')!.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      const needsFit = Boolean(animation || settleTimer);
      stopReframe();
      sliderPointer = { id: event.pointerId, needsFit };
    }, { signal });
  }
  function releaseSlider(event: PointerEvent) {
    if (sliderPointer?.id !== event.pointerId) return;
    const { needsFit } = sliderPointer;
    sliderPointer = undefined;
    if (needsFit) settleAfterSlider();
  }
  window.addEventListener('pointerup', releaseSlider, { capture: true, signal });
  window.addEventListener('pointercancel', releaseSlider, { capture: true, signal });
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
    ...measurements('Per tile', ['Surface area', 'Flat-to-flat width', 'Top vertices', 'Foundation extrusion', 'Column volume']),
    ...measurements('Arrangement', ['Tile count', 'Combined top surface area']),
  ];
  workspace.inspector('geometry').append(geometry, terrainControls, water, information);
  const composition = createArtworkComposition(signal, refreshComposition);
  const texturing = createTexturingInspector(signal,
    () => selectedTile === undefined ? undefined : { terrain, cellId: selectedTile }, draw,
    { open: openLandmarks, close: closeLandmarks }, composition.save, mesh, meshChanged);
  const libraryActions = {
    importFiles(files: readonly File[]) { void composition.importFiles(files, topology, tile.extrusion); },
    select: (id: string) => composition.select(id),
    remove: () => { composition.remove(); },
  };
  const texturingLibrary = createCompositionInspector(signal, undefined, libraryActions);
  workspace.inspector('texturing').append(...texturingLibrary.sections, ...texturing.sections);
  const compositionInspector = createCompositionInspector(signal, arrangementControl(), {
    ...libraryActions,
    inspect() {
      const entry = composition.selected;
      if (!entry?.study.image) return;
      texturing.openArtwork(entry);
      workspace.setMode('texturing');
      workspace.inspector('texturing').focus({ preventScroll: true });
    },
    shuffle: () => composition.shuffle(terrain),
  });
  const diagnostics = createEdgeDiagnostics(signal, draw);
  texturing.advanced.append(diagnostics.element);
  workspace.inspector('composition').append(...compositionInspector.sections);

  function refreshComposition() {
    const library = composition.view(terrain, tile.extrusion, mesh);
    compositionInspector.update(library);
    texturingLibrary.update(library);
    texturing.openArtwork(composition.selected);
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
      String(tile.top.vertices.length), units(tile.extrusion), `${(tile.area * (level * ELEVATION_STEP - terrain.foundationBottom)).toFixed(3)} units³`,
      String(layout.tiles.length), `${layout.area.toFixed(2)} units²`];
    values.forEach((value, i) => { value.textContent = valuesText[i]; });
  }

  function openArrangement(retainArtwork = false) {
    levels.clear();
    selectedTile = undefined;
    rebuild(tile.extrusion, retainArtwork);
  }

  function rebuild(extrusion: number, retainArtwork = false) {
    tile = buildPrimitive(topology, extrusion);
    mesh.extrusion = extrusion;
    layout = buildFlatArrangement(topology, arrangement, extrusion);
    rebuildTerrain(retainArtwork);
  }

  function rebuildTerrain(retainArtwork = false) {
    terrain = buildElevatedArrangement(topology, arrangement, tile.extrusion, levels);
    if (retainArtwork) composition.retain(terrain);
    waterFaces = arrangementWater(terrain);
    updateSummary();
    draw();
  }

  function pendingTerrain() {
    return pendingArrangement === undefined ? undefined
      : buildElevatedArrangement(topology, pendingArrangement, tile.extrusion, new Map());
  }

  function finishArrangement() {
    if (pendingArrangement === undefined) return;
    arrangement = pendingArrangement;
    pendingArrangement = undefined;
    syncArrangement();
    openArrangement(true);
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
    const mesh = next ? projectedBounds(next, []) : projectedBounds();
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
      if (t === 1) finishArrangement();
      draw();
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
    const walls = backToFront(wallFaces.flatMap(face => {
      const projected = face.vertices.map(project);
      return signedArea(projected) > TOLERANCE ? [{ face, points: face.vertices.map(screen) }] : [];
    }));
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
    const placing = mode === 'composition' && composition.canPlace(terrain, mesh);
    const next = pointer && !pressed?.dragged && (mode !== 'composition' || placing) ? tileAt(pointer) : undefined;
    const cell = next === undefined ? undefined : terrain.cells.find(cell => addressId(cell.address) === next);
    hoverLabel.hidden = !cell;
    if (cell) {
      const label = placing ? `Apply ${composition.selected?.name}` : `Tile elevation: ${heightText(cell.level * ELEVATION_STEP)}`;
      if (hoverLabel.textContent !== label) hoverLabel.textContent = label;
    }
    if (next === hoveredTile) return false;
    hoveredTile = next;
    viewport.toggleAttribute('data-tile-hover', next !== undefined);
    return true;
  }

  function draw() {
    if (landmarkEditor) { drawLandmarks(); return; }
    const width = viewport.clientWidth, height = viewport.clientHeight;
    if (!width || !height) return;
    updateHover();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const artwork = composition.projections(terrain, mesh, composition.selected, mode === 'texturing');
    const selection = mode === 'composition' ? undefined : selectedTile;
    const overlays = mode !== 'geometry' ? diagnostics.active() : undefined;
    if (artwork.size || overlays?.geometry || overlays?.ownership || terrain.cells.some(cell => cell.level !== 0)) {
      const { project, origin, scale } = screenTransform();
      const density = pixelWidth / width, verticalDensity = pixelHeight / height;
      const scene = showWater && waterFaces.length
        ? { ...terrain, water: true, faces: [...terrain.faces, ...waterFaces] } : terrain;
      drawElevation(ctx, scene, {
        width: pixelWidth, height: pixelHeight, origin: { x: origin.x * density, y: origin.y * verticalDensity },
        pixelsPerUnit: scale * density,
      }, point => {
        const result = project(point);
        return { ...result, y: result.y * verticalDensity / density };
      }, density, guides, selection, hoveredTile, artwork.size ? artwork : undefined, overlays);
      return;
    }
    const { walls, outline, edges, anchors } = screenGeometry();
    function path(points: readonly Point[]) {
      for (const [i, point] of points.entries()) {
        if (i === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      }
      ctx.closePath();
    }
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = '#58432f';
    for (const { face, points } of [...walls, { face: tile.top, points: outline }]) {
      ctx.beginPath();
      path(points);
      ctx.fillStyle = `rgb(${faceColor(face).join(',')})`;
      ctx.fill();
      if (guides && face.kind === 'side') {
        // The top guide is drawn once in the grid pass, after it occludes the walls.
        ctx.beginPath();
        ctx.moveTo(points[3].x, points[3].y);
        for (const point of points.slice(0, 3)) ctx.lineTo(point.x, point.y);
        ctx.stroke();
      }
    }
    if (guides) drawGuides();
    for (const id of new Set([hoveredTile, selection])) {
      if (id === undefined) continue;
      const top = terrain.faces.find(face => face.kind === 'top' && face.cellId === id);
      if (!top) continue;
      ctx.beginPath();
      path(top.vertices.map(screenTransform().screen));
      ctx.strokeStyle = id === selection ? '#f5d07a' : `rgb(${hoverInk.join(',')})`;
      ctx.lineWidth = id === selection ? 2 : 1.5;
      ctx.stroke();
    }

    function drawGuides() {
      const vertices = new Map<string, Point>();
      ctx.beginPath();
      for (const [a, b] of edges) {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        for (const point of [a, b]) vertices.set(`${point.x},${point.y}`, point);
      }
      ctx.stroke();
      ctx.fillStyle = '#fbebd9';
      for (const point of vertices.values()) {
        ctx.beginPath();
        ctx.arc(point.x, point.y, 3, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      for (const anchor of anchors) {
        ctx.moveTo(anchor.x - 5, anchor.y);
        ctx.lineTo(anchor.x + 5, anchor.y);
        ctx.moveTo(anchor.x, anchor.y - 5);
        ctx.lineTo(anchor.x, anchor.y + 5);
      }
      ctx.stroke();
    }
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
    pressed = pointer = undefined;
    if (updateHover()) draw();
  }
  viewport.addEventListener('pointercancel', cancelPointer, { signal });
  viewport.addEventListener('lostpointercapture', cancelPointer, { signal });
  viewport.addEventListener('pointerup', event => {
    if (pressed?.id !== event.pointerId) return;
    const { dragged } = pressed;
    pressed = undefined;
    const point = { x: event.clientX, y: event.clientY };
    pointer = event.pointerType === 'touch' ? undefined : point;
    if (!dragged) {
      const id = tileAt(point);
      if (mode === 'composition') {
        if (id !== undefined) composition.place(terrain, id, mesh);
      } else {
        selectedTile = id;
        updateSummary();
      }
    }
    draw();
  }, { signal });
  const release = bindViewportNavigation(viewport, {
    signal, zoom, fit,
    pan(dx, dy) {
      if (pressed && !pressed.dragged) return;
      stopReframe();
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
  draw();
  return {
    destroy() { stopReframe(); resize.disconnect(); release(); closeLandmarks(false); },
    snapshot() {
      const { walls, ...screen } = screenGeometry();
      const texture = texturing.snapshot();
      return { topology, arrangement, layout, terrain, waterFaces, showWater, selectedTile, tile, yaw, elevation, view, guides,
        mode, editingLandmarks: Boolean(landmarkEditor), texturing: texture, composition: composition.snapshot(terrain),
        diagnostics: diagnostics.snapshot(),
        meshDeformation: { ...mesh, ...texture.deformation },
        reframing: Boolean(animation || settleTimer),
        screen: { ...screen, walls: walls.map(wall => wall.points) } };
    },
  };
}
