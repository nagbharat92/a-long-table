import { studyLayout, viewportStrip } from '../pilot/study';
import { action, choices, download, el, section, type PilotShell } from '../pilot/ui';
import { viewBar, viewChoices, viewZoomButtons } from '../pilot/view-hud';
import { bindViewportNavigation, constrainCamera, initialViewportCamera, zoomCamera } from '../pilot/viewport-camera';
import '../pilot/viewport-camera.css';
import { fixtureCells, fixtures, type FixtureId } from './fixtures';
import {
  addressId, anchor, buildScene, connected, edges, ELEVATION_STEP, FOUNDATION_LEVEL, neighbor, ring, validateScene,
  type Cell, type Point, type Scene, type Topology, type Vertex,
} from './geometry';
import {
  framePoint, guideSvg, maskPixels, pixelCanvas, rasterize, referenceFrame, referenceMetadata, visibleSideIds,
  type Frame,
} from './reference';
import './deferred-lab.css';

type View = 'oblique' | 'plan';
type Mode = 'Inspect' | 'Compose' | 'Validate' | 'Export';
type Guide = 'Vertices' | 'Anchors' | 'Shared edges' | 'Coordinates' | 'Exposed walls';
const shapes = [{ value: 'square', label: 'Square' }, { value: 'hex', label: 'Regular hex' }] as const;
const materials = [{ value: 'clay', label: 'Neutral clay' }, { value: 'light', label: 'Light neutral' }, { value: 'dark', label: 'Dark neutral' }];
const maxCells = 19;
const editRadius = 2;
const figure = (value: number) => value.toFixed(2);
const coordinates = ({ x, y, z }: Vertex) => `(${figure(x)}, ${figure(y)}, ${figure(z)})`;

function selectField(label: string, change: (value: string) => void, signal: AbortSignal) {
  const field = el('label', 'geometry-field', label);
  const input = el('select', 'p-select');
  input.setAttribute('aria-label', label);
  field.append(input);
  input.addEventListener('change', () => change(input.value), { signal });
  return { field, input, set(items: readonly { value: string; label: string }[], value: string) {
    input.replaceChildren(...items.map(item => {
      const option = el('option', '', item.label);
      option.value = item.value;
      return option;
    }));
    input.value = value;
  } };
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob
    ? resolve(blob) : reject(new Error('The browser could not encode the reference PNG.')), 'image/png'));
}

async function guidePng(svg: Blob, frame: Frame): Promise<Blob> {
  const url = URL.createObjectURL(svg);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = el('canvas');
    canvas.width = frame.width;
    canvas.height = frame.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D is not available.');
    context.drawImage(image, 0, 0);
    return await toPng(canvas);
  } finally { URL.revokeObjectURL(url); }
}

// Kept for later iterations; the live route only mounts the primitive lab.
export function mountDeferredGeometryLab(shell: PilotShell, params: URLSearchParams) {
  const { root, stage, signal } = shell;
  root.classList.add('p-geometry-lab');
  studyLayout(shell, 'Geometry Lab', 'Compare reference tiles, check their joins, and export a matched set of guides.');
  const readShape = params.get('shape');
  if (readShape !== null && readShape !== 'square' && readShape !== 'hex') {
    throw new Error('Unknown geometry shape. Use square or hex.');
  }
  const readFixture = params.get('fixture');
  const openingFixture = fixtures.find(item => item.id === readFixture);
  if (readFixture !== null && !openingFixture) throw new Error(`Unknown geometry fixture: ${readFixture}.`);
  let topology: Topology = readShape === 'hex' ? 'hex' : 'square';
  let fixture: FixtureId = openingFixture?.id ?? 'single';
  let mode: Mode = 'Inspect', view: View = 'oblique';
  let camera = initialViewportCamera();
  let cells = fixtureCells(topology, fixture);
  let active = addressId(cells[0].address);
  let water = true;
  let exploded = false;
  let mask = 'clay';
  let side = '';
  let scene: Scene, reference: Frame;
  let display: Scene, displayFrame: Frame, raster: ReturnType<typeof rasterize>;
  let surface: HTMLCanvasElement;
  let fitScale = 1;
  const guides = new Set<Guide>();
  const viewport = el('div', 'geometry-viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'group');
  viewport.setAttribute('aria-label', 'Geometry viewport');
  const canvas = el('canvas', 'geometry-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Reference geometry');
  viewport.append(canvas);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Geometry Lab requires Canvas 2D.');
  const ctx = context;
  const viewLabel = el('figcaption', 'view-hud-seed');
  const bar = viewBar('Geometry view controls');
  const projection = viewChoices('Projection', [{ value: 'oblique', label: 'Oblique' }, { value: 'plan', label: 'Top-down' }],
    view, value => { view = value; camera = initialViewportCamera(); renderDisplay(); }, signal);
  bar.append(projection.element, ...viewZoomButtons(() => zoom(0.8), () => zoom(1.25), fit, signal));
  stage.append(viewport, viewportStrip(viewLabel, bar));

  const shapeControl = choices('Tile topology', shapes, topology, value => {
    topology = value;
    loadFixture();
  }, signal);
  const fixtureControl = selectField('Fixture', value => {
    const next = fixtures.find(item => item.id === value);
    if (next) { fixture = next.id; loadFixture(); }
  }, signal);
  fixtureControl.set(fixtures.map(item => ({ value: item.id, label: item.label })), fixture);
  shell.primary.append(shapeControl.element, fixtureControl.field);
  const modes: readonly Mode[] = ['Inspect', 'Compose', 'Validate', 'Export'];
  const modeControl = choices('Geometry tools', modes.map(value => ({ value, label: value })), mode, value => {
    mode = value;
    showMode();
    draw();
  }, signal);
  shell.sessionControls.append(modeControl.element);
  const description = el('p', 'p-muted geometry-description');
  shell.toolsContent.append(description);

  const inspect = section('Tile and guides');
  const compose = section('Edit connected tiles');
  const validate = section('Geometry checks');
  const exports = section('Reference export');
  const panels = { Inspect: inspect, Compose: compose, Validate: validate, Export: exports };
  shell.toolsContent.append(inspect, compose, validate, exports);
  const cellControl = selectField('Tile address', value => { active = value; updateCell(); draw(); }, signal);
  const editCell = selectField('Edit tile', value => { active = value; updateCell(); draw(); }, signal);
  const selectedDetails = el('p', 'geometry-details');
  const guideList = el('div', 'geometry-guides');
  for (const guide of ['Vertices', 'Anchors', 'Shared edges', 'Coordinates', 'Exposed walls'] as const) {
    const label = el('label');
    const input = el('input');
    input.type = 'checkbox';
    input.addEventListener('change', () => { if (input.checked) guides.add(guide); else guides.delete(guide); draw(); }, { signal });
    label.append(input, guide);
    guideList.append(label);
  }
  const waterLabel = el('label', 'geometry-water');
  const waterInput = el('input');
  waterInput.type = 'checkbox';
  waterInput.checked = water;
  waterInput.addEventListener('change', () => { water = waterInput.checked; rebuild(false); }, { signal });
  waterLabel.append(waterInput, 'Show sea plane');
  const explodeLabel = el('label', 'geometry-water');
  const explodeInput = el('input');
  explodeInput.type = 'checkbox';
  explodeInput.addEventListener('change', () => { exploded = explodeInput.checked; renderDisplay(); }, { signal });
  explodeLabel.append(explodeInput, 'Explode tile positions');
  inspect.append(cellControl.field, selectedDetails, guideList, waterLabel, explodeLabel);

  const levelControl = selectField('Elevation level', value => edit({ level: Number(value) }), signal);
  const maxLevel = 7;
  const levels = Array.from({ length: maxLevel - FOUNDATION_LEVEL }, (_, i) => {
    const level = FOUNDATION_LEVEL + 1 + i;
    return { value: String(level), label: `${level} (${figure(level * ELEVATION_STEP)} units)` };
  });
  const materialControl = selectField('Material', value => {
    if (value === 'clay' || value === 'light' || value === 'dark') edit({ material: value });
  }, signal);
  const addControl = selectField('Free edge', () => {}, signal);
  const add = action('Add adjoining tile', () => {
    if (cells.length >= maxCells || !addControl.input.value) return;
    const cell = selected();
    const address = neighbor(topology, cell.address, Number(addControl.input.value));
    active = addressId(address);
    cells = [...cells, { address, level: cell.level, material: cell.material }];
    rebuild(false);
  }, signal);
  const remove = action('Remove tile', () => {
    const next = cells.filter(cell => addressId(cell.address) !== active);
    if (!next.length || !connected(topology, next)) return;
    cells = next;
    active = addressId(cells[0].address);
    rebuild(false);
  }, signal);
  const reset = action('Reset fixture', loadFixture, signal);
  const editInfo = el('p', 'p-muted');
  compose.append(editCell.field, levelControl.field, materialControl.field, addControl.field, add, remove, reset, editInfo);

  const results = el('ul', 'geometry-results');
  const run = action('Run fixture checks', validateFixtures, signal);
  const counts = el('p', 'p-muted');
  counts.setAttribute('role', 'status');
  validate.append(counts, results, run);

  const maskControl = selectField('Mask preview', value => { mask = value; renderDisplay(); }, signal);
  const sideControl = selectField('Visible side', value => { side = value; if (mask === 'side') renderDisplay(); }, signal);
  const exportSize = el('p', 'p-muted');
  const exportState = el('p', 'p-muted');
  exportState.setAttribute('role', 'status');
  const sideDownload = action('Side mask PNG', () => void save('side'), signal);
  exports.append(exportSize, maskControl.field, sideControl.field,
    action('Clay PNG', () => void save('clay'), signal),
    action('Guide SVG', () => void save('svg'), signal),
    action('Guide PNG', () => void save('guide'), signal),
    action('Top mask PNG', () => void save('top'), signal), sideDownload,
    action('Geometry JSON', () => void save('json'), signal), exportState);

  function selected() {
    return cells.find(cell => addressId(cell.address) === active) ?? cells[0];
  }

  function edit(change: Partial<Pick<Cell, 'level' | 'material'>>) {
    cells = cells.map(cell => addressId(cell.address) === active ? { ...cell, ...change } : cell);
    rebuild(false);
  }

  function loadFixture() {
    cells = fixtureCells(topology, fixture);
    active = addressId(cells[0].address);
    camera = initialViewportCamera();
    fixtureControl.input.value = fixture;
    const hash = new URLSearchParams({ shape: topology, fixture });
    window.history.replaceState(window.history.state, '', `#/geometry-lab?${hash.toString()}`);
    rebuild(true);
  }

  function updateCell() {
    const cell = selected();
    const options = cells.map(item => ({ label: addressId(item.address), value: addressId(item.address) }));
    cellControl.set(options, active);
    editCell.set(options, active);
    selectedDetails.textContent = `Tile ${active} · level ${cell.level} · top center ${coordinates(anchor(topology, cell))}`;
    levelControl.set(levels, String(cell.level));
    materialControl.set(materials, cell.material);
    const freeEdges = edges(topology, cell.address).flatMap((edge, index) => {
      const id = addressId(edge.neighbor);
      const { i, j } = edge.neighbor;
      const distance = Math.max(Math.abs(i), Math.abs(j), topology === 'hex' ? Math.abs(i + j) : 0);
      return distance > editRadius || options.some(option => option.value === id)
        ? [] : [{ value: String(index), label: `Edge ${index + 1} → ${id}` }];
    });
    addControl.set(freeEdges, freeEdges[0]?.value ?? '');
    addControl.input.disabled = !freeEdges.length;
    add.disabled = !freeEdges.length || cells.length >= maxCells;
    remove.disabled = cells.length < 2 || !connected(topology, cells.filter(item => addressId(item.address) !== active));
    editInfo.textContent = `${cells.length}/${maxCells} tiles, within two rings of (0,0). Removing a tile must leave the arrangement connected.`;
  }

  function rebuild(resetOutput: boolean) {
    if (resetOutput) { mask = 'clay'; side = ''; }
    scene = buildScene(topology, cells, { water: fixture === 'coast' && water });
    const other = comparisonScene();
    reference = referenceFrame([scene, other]);
    const canonical = rasterize(scene, reference);
    const sides = visibleSideIds(scene, canonical);
    if (!sides.includes(side)) side = sides[0] ?? '';
    if (!side && mask === 'side') mask = 'clay';
    sideControl.set(sides.map(id => ({ label: id, value: id })), side);
    sideControl.input.disabled = sideDownload.disabled = !side;
    maskControl.set([
      { value: 'clay', label: 'Neutral clay' }, { value: 'top', label: 'Visible tops' },
      ...(side ? [{ value: 'side', label: 'Selected side' }] : []),
    ], mask);
    waterInput.disabled = fixture !== 'coast';
    waterInput.checked = fixture === 'coast' && water;
    description.textContent = fixtures.find(item => item.id === fixture)?.description ?? '';
    exportSize.textContent = `${reference.width} × ${reference.height} px at ${reference.pixelsPerUnit} px/unit. Always Oblique, independent of preview zoom.`;
    exportState.textContent = 'Masks ignore water tint; opaque surfaces and characters occlude them.';
    updateCell();
    validateCurrent();
    renderDisplay(canonical);
  }

  function validateCurrent() {
    const checks = validateScene(scene);
    counts.textContent = `${checks.filter(check => check.pass).length}/${checks.length} checks pass for this arrangement.`;
    results.replaceChildren(...checks.map(check => el('li', '', `${check.pass ? 'Pass' : 'Fail'} · ${check.label}: ${check.detail}`)));
  }

  function validateFixtures() {
    const runs = shapes.flatMap(({ value }) => fixtures.map(({ id, label }) => {
      const checks = validateScene(buildScene(value, fixtureCells(value, id), { water: id === 'coast' }));
      return { label: `${value === 'hex' ? 'Regular hex' : 'Square'} · ${label}`, checks };
    }));
    const passed = runs.filter(item => item.checks.every(check => check.pass)).length;
    counts.textContent = `${passed}/${runs.length} permanent fixture cases pass.`;
    results.replaceChildren(...runs.map(item => {
      const failed = item.checks.filter(check => !check.pass);
      return el('li', '', `${failed.length ? 'Fail' : 'Pass'} · ${item.label}${failed.length ? `: ${failed.map(check => check.label).join(', ')}` : ''}`);
    }));
  }

  function showMode() {
    for (const key of modes) panels[key].hidden = key !== mode;
    if (mode === 'Validate') validateCurrent();
    renderDisplay();
  }

  function comparisonScene() {
    const opposite = topology === 'square' ? 'hex' : 'square';
    return buildScene(opposite, fixtureCells(opposite, fixture), { water: fixture === 'coast' && water });
  }

  function explodedOffsets(source: Scene) {
    const positions = source.cells.map(cell => anchor(source.topology, cell));
    const center = positions.reduce((sum, point) => ({
      x: sum.x + point.x / positions.length, y: sum.y + point.y / positions.length,
    }), { x: 0, y: 0 });
    return new Map(source.cells.map((cell, index) => {
      const pivot = positions[index];
      return [addressId(cell.address), { x: (pivot.x - center.x) * .23, y: (pivot.y - center.y) * .23 }];
    }));
  }

  function shifted(vertex: Vertex, offset?: Point) {
    return offset ? { x: vertex.x + offset.x, y: vertex.y + offset.y, z: vertex.z } : vertex;
  }

  function explodedScene(source: Scene) {
    const offsets = explodedOffsets(source);
    // Display disassembled existing faces, not a second geometry model.
    return { ...source, faces: source.faces.map(face => {
      const offset = face.cellId && offsets.get(face.cellId);
      return { ...face, vertices: face.vertices.map(v => shifted(v, offset || undefined)) };
    }) };
  }

  function renderDisplay(canonical?: ReturnType<typeof rasterize>) {
    const disassembled = mode === 'Inspect' && exploded;
    display = disassembled ? explodedScene(scene) : scene;
    displayFrame = view === 'oblique' && !disassembled ? reference : referenceFrame([display, comparisonScene()], view);
    raster = view === 'oblique' && !disassembled && canonical ? canonical : rasterize(display, displayFrame, view);
    const showMask = mode === 'Export' && mask !== 'clay';
    surface = pixelCanvas(showMask ? maskPixels(display, raster, mask === 'side' ? side : mask) : raster.rgba, raster.width, raster.height);
    viewport.dataset.mask = showMask ? mask : 'none';
    viewLabel.textContent = disassembled ? 'Exploded diagnostic · exports unchanged'
      : view === 'oblique' ? 'Orthographic · 40° elevation · 45° yaw' : 'Top-down diagnostic · exports unchanged';
    draw();
  }

  function canvasFit() {
    const padding = Math.min(42, viewport.clientWidth * 0.075, viewport.clientHeight * 0.075);
    return Math.max(.01, Math.min((viewport.clientWidth - 2 * padding) / displayFrame.width,
      (viewport.clientHeight - 2 * padding) / displayFrame.height));
  }
  function bounds() {
    return { width: viewport.clientWidth, height: viewport.clientHeight,
      contentWidth: displayFrame.width * fitScale, contentHeight: displayFrame.height * fitScale };
  }
  function zoom(factor: number, at: Point = { x: 0, y: 0 }) {
    camera = zoomCamera(camera, camera.zoom * factor, at, bounds());
    draw();
  }
  function fit() { camera = initialViewportCamera(); draw(); }
  function placement() {
    const zoom = fitScale * camera.zoom;
    return { zoom, x: (viewport.clientWidth - displayFrame.width * zoom) / 2 + camera.x,
      y: (viewport.clientHeight - displayFrame.height * zoom) / 2 + camera.y };
  }

  function draw() {
    if (!surface || !viewport.clientWidth || !viewport.clientHeight) return;
    const width = viewport.clientWidth, height = viewport.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
    if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    fitScale = canvasFit();
    camera = constrainCamera(camera, bounds());
    const { x, y, zoom: s } = placement();
    ctx.drawImage(surface, x, y, displayFrame.width * s, displayFrame.height * s);
    if (mode === 'Export' || !guides.size && mode !== 'Compose') return;
    const at = (point: Vertex) => {
      const p = framePoint(point, displayFrame, view);
      return { x: x + p.x * s, y: y + p.y * s };
    };
    const line = (vertices: readonly Vertex[], color: string, close = false) => {
      ctx.beginPath();
      vertices.forEach((v, index) => { const p = at(v); if (index) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
      if (close) ctx.closePath();
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    const point = (vertex: Vertex, color: string, text?: string) => {
      const p = at(vertex);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
      if (text) {
        ctx.strokeStyle = '#172328';
        ctx.lineWidth = 3;
        ctx.strokeText(text, p.x + 6, p.y - 5);
        ctx.fillText(text, p.x + 6, p.y - 5);
        ctx.lineWidth = 1.5;
      }
    };
    ctx.lineWidth = 1.5;
    ctx.font = '12px system-ui, sans-serif';
    const addresses = new Set(cells.map(cell => addressId(cell.address)));
    const drawnEdges = new Set<string>();
    const offsets = mode === 'Inspect' && exploded ? explodedOffsets(scene) : undefined;
    for (const cell of [selected(), ...cells.filter(item => addressId(item.address) !== active)]) {
      const here = addressId(cell.address);
      const offset = offsets?.get(here);
      const pivot = shifted(anchor(topology, cell), offset);
      const corners = ring(topology, cell.address).map(vertex => shifted({ ...vertex, z: pivot.z }, offset));
      if (mode === 'Compose' && active === here) line(corners, '#ffd18a', true);
      if (guides.has('Vertices')) corners.forEach((vertex, i) => point(vertex, '#ffd18a', active === here ? `V${i + 1}` : undefined));
      if (guides.has('Anchors') || guides.has('Coordinates')) {
        point(pivot, '#aff5df', guides.has('Coordinates') ? `${here}  ${coordinates(pivot)}` : undefined);
      }
      if (guides.has('Shared edges')) for (const edge of edges(topology, cell.address)) {
        if (!addresses.has(addressId(edge.neighbor))) continue;
        const key = `${edge.id}@${pivot.z}${offset ? `@${here}` : ''}`;
        if (drawnEdges.has(key)) continue;
        drawnEdges.add(key);
        const start = shifted({ ...edge.start, z: pivot.z }, offset), end = shifted({ ...edge.end, z: pivot.z }, offset);
        line([start, end], '#84ddf1');
        if (active === here) {
          point({ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, z: start.z }, '#84ddf1', edge.id);
        }
      }
    }
    if (guides.has('Exposed walls')) for (const face of display.faces) {
      if (face.kind === 'side' && face.cellId === active) line(face.vertices, '#f3a983', true);
    }
  }

  const release = bindViewportNavigation(viewport, {
    signal, zoom, fit,
    pan(dx, dy) { camera.x += dx; camera.y += dy; draw(); },
  });
  let clickStart: Point | undefined;
  viewport.addEventListener('pointerdown', event => { if (event.isPrimary && event.button === 0) clickStart = { x: event.clientX, y: event.clientY }; }, { signal });
  viewport.addEventListener('pointercancel', () => { clickStart = undefined; }, { signal });
  viewport.addEventListener('pointerup', event => {
    const start = clickStart;
    clickStart = undefined;
    if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4 || mode === 'Export') return;
    const rect = viewport.getBoundingClientRect();
    const { x, y, zoom: s } = placement();
    const px = Math.floor((event.clientX - rect.left - x) / s), py = Math.floor((event.clientY - rect.top - y) / s);
    if (px < 0 || px >= raster.width || py < 0 || py >= raster.height) return;
    const cellId = scene.faces[raster.owner[py * raster.width + px]]?.cellId;
    if (cellId) { active = cellId; updateCell(); draw(); }
  }, { signal });

  async function save(kind: 'clay' | 'top' | 'side' | 'svg' | 'guide' | 'json') {
    const source = scene, frame = reference, sideId = side;
    const base = `${topology}-${fixture}`;
    try {
      let blob: Blob;
      if (kind === 'json') {
        blob = new Blob([`${JSON.stringify(referenceMetadata(source, frame), null, 2)}\n`], { type: 'application/json' });
      } else if (kind === 'svg' || kind === 'guide') {
        const svg = new Blob([guideSvg(source, frame)], { type: 'image/svg+xml' });
        blob = kind === 'svg' ? svg : await guidePng(svg, frame);
      } else {
        const canonical = rasterize(source, frame);
        const pixels = kind === 'clay' ? canonical.rgba : maskPixels(source, canonical, kind === 'top' ? 'top' : sideId);
        blob = await toPng(pixelCanvas(pixels, canonical.width, canonical.height));
      }
      const label = kind === 'side' ? `side-${sideId.replace(/[^a-z0-9-]+/gi, '_')}` : kind === 'svg' ? 'guide' : kind;
      const name = `${base}-${label}.${kind === 'json' || kind === 'svg' ? kind : 'png'}`;
      if (!signal.aborted) { download(name, blob); exportState.textContent = `Exported ${name}.`; }
    } catch (error) {
      if (!signal.aborted) shell.showError(error);
    }
  }

  const resize = new ResizeObserver(draw);
  resize.observe(viewport);
  rebuild(false);
  showMode();
  return {
    destroy() { resize.disconnect(); release(); },
    snapshot: () => ({ topology, fixture, mode, view, active, cells, reference, camera, selectedSide: side }),
  };
}
