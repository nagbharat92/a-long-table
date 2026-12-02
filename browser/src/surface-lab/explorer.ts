import { paintElevation } from '../geometry-lab/elevation-view';
import { addressId, CAMERA_ELEVATION_DEGREES, CAMERA_YAW_DEGREES, orthographicProjection,
  type Cell, type Point, type Scene } from '../geometry-lab/geometry';
import { BLOCK_BEVEL, BLOCK_HEIGHT, buildModularTerrain } from '../geometry-lab/modular-terrain';
import type { Frame, Raster } from '../geometry-lab/reference';
import { decodeArtwork } from '../geometry-lab/source-artwork';
import { createInteractivePreview } from '../pilot/interactive-preview';
import { createLabToggle, createLabWorkspace } from '../pilot/lab-workspace';
import { fitTerrainView, measuredSlider, terrainCameraControls } from '../pilot/terrain-lab-view';
import { el, type PilotShell } from '../pilot/ui';
import { viewZoomButtons } from '../pilot/view-hud';
import { bindViewportNavigation, constrainCamera, initialViewportCamera, zoomCamera } from '../pilot/viewport-camera';
import '../pilot/viewport-camera.css';
import { colourMatrix, modulatePixels, tileColour } from './modulation';
import { defaultExperiment, mountSurfaceInspector, surfaceModes, type Mode } from './inspector';
import { paintNoise, projectNoiseMask, worldColourMatrices } from './noise-render';
import type { NoiseAtlas, NoiseSpace } from './noise';
import type { NoiseRequest, NoiseResponse } from './noise-worker';
import type { RasterRequest, WorkerInput, WorkerOutput } from './raster-worker';
import grassUrl from './grass.png';
import './lab.css';

const initialCamera = { yaw: CAMERA_YAW_DEGREES, elevation: CAMERA_ELEVATION_DEGREES };
const cells: Cell[] = Array.from({ length: 49 }, (_, k) => ({
  address: { i: k % 7 - 3, j: Math.floor(k / 7) - 3 }, level: 0, material: 'clay',
}));
const cellId = ({ address }: Cell) => addressId(address);
const addresses = cells.map(cell => cell.address);

export async function mountSurfaceLab(shell: PilotShell) {
  const { signal } = shell;
  const response = await fetch(grassUrl, { signal });
  if (!response.ok) throw new Error('Surface Lab could not load its grass artwork.');
  const { image } = await decodeArtwork(await response.blob(), false);
  if (signal.aborted) return { destroy() {} };
  const height = BLOCK_HEIGHT.initial;
  const terrain: Scene & { foundationBottom: number } = {
    topology: 'square', cells, faces: [], water: false, foundationBottom: -height,
  };
  const { scene, blocks } = buildModularTerrain(terrain, BLOCK_BEVEL, height);
  let mode: Mode = 'uniform';
  const experiments = { uniform: defaultExperiment('uniform'), tile: defaultExperiment('tile'), world: defaultExperiment('world') };
  const workspace = createLabWorkspace<Mode>(shell, {
    title: 'Surface Lab', modes: surfaceModes, initialMode: mode,
    onModeChange(next) { mode = next; redrawColour(); },
  });
  const { viewport, toolbar } = workspace;
  viewport.tabIndex = 0;
  const canvas = el('canvas', 'p-surface-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '49 grass tiles in a flat square grid');
  const tooltip = el('output', 'p-surface-hover');
  tooltip.hidden = true;
  tooltip.setAttribute('aria-live', 'off');
  viewport.append(canvas, tooltip);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Surface Lab requires Canvas 2D.');
  const ctx = context;
  let camera = { ...initialCamera }, guides = false, view = initialViewportCamera();
  let projection = orthographicProjection(camera.yaw, camera.elevation).project;
  const vertices = scene.faces.flatMap(face => face.vertices);
  function projectedBounds() {
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const vertex of vertices) {
      const { x, y } = projection(vertex);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    return { x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
  }
  let mesh = projectedBounds();
  let framing: ReturnType<typeof fitTerrainView>;
  let colours: ReturnType<typeof tileColour>[] = [];
  let matrices: readonly Float32Array[] = [];
  function updateColours() {
    const { colour, noise } = experiments[mode];
    colours = mode === 'world' ? [] : addresses.map(address => tileColour(address, noise ? { ...colour, seed: noise.seed } : colour));
    matrices = colour.enabled && (colour.brightness || colour.saturation || colour.hue)
      ? mode === 'world' ? worldColourMatrices(colour) : colours.map(colourMatrix) : [];
  }
  updateColours();

  const preview = createInteractivePreview(signal, paint, 120);
  const maxDraftPixels = 72_000;
  type Request = { signature: readonly number[]; args: RasterRequest; draft: boolean; density: number };
  type Cached = Request & { raster: Raster; spans: Uint32Array; topSpans: Uint32Array; rasterMs: number;
    mask?: { atlas: NoiseAtlas; values: Uint8Array } };
  let full: Cached | undefined, fast: Cached | undefined;
  let pixels: ImageData | undefined;
  let renderInfo = { draft: false, rasterMs: 0, frameMs: 0, version: 0, maskReady: false, generationMs: 0, maskVersion: 0 };
  let last: Cached | undefined;
  const worker = new Worker(new URL('./raster-worker.ts', import.meta.url), { type: 'module' });
  const noiseWorker = new Worker(new URL('./noise-worker.ts', import.meta.url), { type: 'module' });
  let workerReady = false, inFlight: Request | undefined;
  const loading = el('p', 'p-loading', 'Preparing grass artwork…');
  loading.setAttribute('role', 'status');
  viewport.append(loading);
  const fail = (message: string) => {
    workerReady = false;
    loading.remove();
    shell.showError(new Error(message));
  };
  type Field = { key: string; atlas: NoiseAtlas; generationMs: number };
  const fields: Record<NoiseSpace, { fast?: Field; full?: Field }> = { tile: {}, world: {} };
  let noiseFlight: { key: string; space: NoiseSpace; draft: boolean } | undefined;
  let noiseFailed = false;
  let maskVersion = 0;
  function failNoise(message: string) { noiseFailed = true; shell.showError(new Error(message)); }
  noiseWorker.addEventListener('error', event => failNoise(event.message || 'Surface noise worker could not start.'), { signal });
  noiseWorker.addEventListener('message', ({ data }: MessageEvent<NoiseResponse>) => {
    if ('error' in data) { failNoise(data.error); return; }
    if (!noiseFlight) return;
    const { key, space, draft } = noiseFlight;
    fields[space][draft ? 'fast' : 'full'] = { key, ...data };
    noiseFlight = undefined;
    preview.draw();
  }, { signal });
  function noiseField(space: NoiseSpace, draft: boolean) {
    const settings = experiments[space].noise!;
    const key = JSON.stringify(settings);
    const { fast, full } = fields[space];
    if (full?.key === key) return { field: full, ready: true };
    if (draft && fast?.key === key) return { field: fast, ready: true };
    if (!noiseFlight && !noiseFailed) {
      noiseFlight = { key, space, draft };
      noiseWorker.postMessage({ space, settings, addresses, draft } satisfies NoiseRequest);
    }
    return { field: draft ? fast ?? full : undefined, ready: false };
  }
  worker.addEventListener('error', event => fail(event.message || 'Surface Lab renderer could not start.'), { signal });
  worker.addEventListener('message', ({ data }: MessageEvent<WorkerOutput>) => {
    if ('error' in data) { fail(data.error); return; }
    if ('ready' in data) workerReady = true;
    else if (inFlight) {
      const cached = { ...inFlight, raster: data.raster, spans: data.spans, topSpans: data.topSpans, rasterMs: data.rasterMs };
      if (inFlight.draft) fast = cached;
      else full = cached;
      inFlight = undefined;
    }
    preview.draw();
  }, { signal });
  signal.addEventListener('abort', () => { worker.terminate(); noiseWorker.terminate(); }, { once: true });
  worker.postMessage({ scene, blocks, image } satisfies WorkerInput, [image.data.buffer]);
  function paint(draft: boolean) {
    const start = performance.now();
    const width = viewport.clientWidth, height = viewport.clientHeight;
    if (!width || !height) return;
    const fullDensity = Math.min(2, window.devicePixelRatio || 1);
    const density = draft ? Math.min(fullDensity, Math.sqrt(maxDraftPixels / (width * height))) : fullDensity;
    const round = draft ? Math.floor : Math.round;
    const pixelWidth = Math.max(1, round(width * density)), pixelHeight = Math.max(1, round(height * density));
    const dx = pixelWidth / width, dy = pixelHeight / height;
    const scale = framing.scale * view.zoom;
    const frame: Frame = {
      width: pixelWidth, height: pixelHeight, pixelsPerUnit: scale * dx,
      origin: { x: (width / 2 + view.x - framing.x * scale) * dx, y: (height / 2 + view.y - framing.y * scale) * dy },
    };
    const signature = [frame.width, frame.height, frame.pixelsPerUnit, frame.origin.x, frame.origin.y, dx, dy, camera.yaw, camera.elevation];
    const cached = draft ? fast : full;
    if (!cached || signature.some((part, i) => part !== cached!.signature[i])) {
      if (workerReady && !inFlight) {
        const args = { frame, verticalRatio: dy / dx, ...camera };
        inFlight = { signature, args, draft, density: dx };
        worker.postMessage(args satisfies WorkerInput);
      }
      if (!draft || !cached || cached === last) return;
    }
    const rasterMs = last === cached ? 0 : cached.rasterMs;
    last = cached;
    loading.remove();
    const { raster, spans } = cached;
    const { colour, showMask } = experiments[mode];
    const wantsMask = mode !== 'uniform' && colour.enabled && (showMask || matrices.length > 0);
    const { field, ready } = wantsMask && mode !== 'uniform'
      ? noiseField(mode, draft) : { field: undefined, ready: true };
    let mask: Uint8Array | undefined;
    if (field) {
      if (cached.mask?.atlas !== field.atlas) {
        cached.mask = { atlas: field.atlas, values: projectNoiseMask(field.atlas, cached.topSpans, addresses, cached.args) };
        maskVersion++;
      }
      mask = cached.mask.values;
    }
    if (canvas.width !== raster.width) canvas.width = raster.width;
    if (canvas.height !== raster.height) canvas.height = raster.height;
    canvas.toggleAttribute('data-interactive-preview', draft || !ready);
    if (mode === 'uniform' && matrices.length || mask || guides) {
      if (pixels?.width !== raster.width || pixels.height !== raster.height) pixels = ctx.createImageData(raster.width, raster.height);
      if (mode !== 'uniform' && mask)
        paintNoise(raster.rgba, pixels.data, cached.topSpans, mask, mode, showMask, matrices);
      else modulatePixels(raster.rgba, pixels.data, spans, mode === 'uniform' ? matrices : []);
      if (guides) {
        const { yaw, elevation, verticalRatio, frame } = cached.args;
        const project = orthographicProjection(yaw, elevation).project;
        paintElevation(ctx, { ...raster, rgba: pixels.data }, scene, frame, vertex => {
          const point = project(vertex);
          return { ...point, y: point.y * verticalRatio };
        }, cached.density, true);
      }
      else ctx.putImageData(pixels, 0, 0);
    } else ctx.putImageData(new ImageData(raster.rgba, raster.width, raster.height), 0, 0);
    renderInfo = { draft: draft || !ready, rasterMs, frameMs: performance.now() - start,
      version: renderInfo.version + 1, maskReady: Boolean(ready && mask), generationMs: field?.generationMs ?? 0, maskVersion };
  }
  function fit() {
    framing = fitTerrainView(mesh, Math.max(1, viewport.clientWidth), Math.max(1, viewport.clientHeight), workspace.fitClearance());
    view = initialViewportCamera();
    preview.draw();
  }
  function bounds() {
    return { width: viewport.clientWidth, height: viewport.clientHeight, minZoom: .35,
      contentWidth: mesh.width * framing.scale, contentHeight: mesh.height * framing.scale };
  }
  function zoom(factor: number, point: Point = { x: 0, y: 0 }) {
    preview.interact();
    view = zoomCamera(view, view.zoom * factor, point, bounds());
    preview.draw();
  }
  function changeCamera(next: typeof camera, interactive: boolean) {
    camera = next;
    projection = orthographicProjection(camera.yaw, camera.elevation).project;
    mesh = projectedBounds();
    if (interactive) preview.interact();
    else preview.finish();
    fit();
  }
  const release = bindViewportNavigation(viewport, {
    signal, fit, zoom, pan(dx, dy) {
      preview.interact();
      view = constrainCamera({ ...view, x: view.x + dx, y: view.y + dy }, bounds());
      preview.draw();
    },
  });
  const cameraControl = terrainCameraControls(signal, initialCamera, {
    elevation: value => changeCamera({ ...camera, elevation: value }, true),
    yaw: value => changeCamera({ ...camera, yaw: value }, true), reset: () => changeCamera({ ...initialCamera }, false),
  });
  const guide = createLabToggle('Guides', false, value => { guides = value; preview.draw(); }, signal);
  guide.input.setAttribute('aria-label', 'Show geometry guides');
  toolbar.append(cameraControl, guide.element, ...viewZoomButtons(() => zoom(.8), () => zoom(1.25), fit, signal));

  function redrawColour(interactive = false) {
    tooltip.hidden = true;
    if (interactive) preview.interact();
    else preview.finish();
    updateColours();
    preview.draw();
  }
  for (const { value } of surfaceModes)
    mountSurfaceInspector(workspace.inspector(value), value, experiments[value], redrawColour, signal);
  const lookup = new Map(cells.map((cell, index) => [cellId(cell), index]));
  viewport.addEventListener('pointermove', event => {
    if (!last || event.buttons || event.pointerType === 'touch') { tooltip.hidden = true; return; }
    const rect = viewport.getBoundingClientRect();
    const { raster } = last;
    const x = Math.floor((event.clientX - rect.x) * raster.width / rect.width);
    const y = Math.floor((event.clientY - rect.y) * raster.height / rect.height);
    const id = x >= 0 && x < raster.width && y >= 0 && y < raster.height
      ? scene.faces[raster.owner[y * raster.width + x]]?.cellId : undefined;
    const index = id === undefined ? undefined : lookup.get(id);
    tooltip.hidden = index === undefined;
    if (index === undefined) return;
    const { colour, showMask } = experiments[mode];
    const owner = scene.faces[raster.owner[y * raster.width + x]];
    const text = !colour.enabled ? `Tile ${id} · Original colour`
      : mode === 'uniform' ? `Tile ${id} · Brightness ${colours[index].brightness.toFixed(1)}% · Saturation ${colours[index].saturation.toFixed(1)}% · Hue ${colours[index].hue.toFixed(1)}°`
      : owner?.kind !== 'top' ? `Tile ${id} · Original side artwork`
      : showMask ? `Tile ${id} · ${mode === 'tile' ? 'Tile' : 'World'} mask` : `Tile ${id} · ${mode === 'tile' ? 'Tile' : 'World'} Noise`;
    if (tooltip.value !== text) tooltip.value = text;
  }, { signal });
  viewport.addEventListener('pointerleave', () => { tooltip.hidden = true; }, { signal });
  let width = viewport.clientWidth, heightPx = viewport.clientHeight;
  const resize = new ResizeObserver(() => {
    if (width === viewport.clientWidth && heightPx === viewport.clientHeight) return;
    width = viewport.clientWidth;
    heightPx = viewport.clientHeight;
    preview.interact();
    fit();
  });
  resize.observe(viewport);
  fit();
  return {
    destroy() { worker.terminate(); noiseWorker.terminate(); resize.disconnect(); release(); },
    snapshot() { return { mode, experiment: structuredClone(experiments[mode]), settings: { ...experiments[mode].colour },
      colours, camera: { ...camera }, view: { ...view },
      tileCount: cells.length, blockCount: blocks.length, render: { ...renderInfo } }; },
  };
}
