import * as THREE from 'three';
import '../../src/pilot/pilot.css';
import '../../src/pilot/study-side-panel.css';
import '../../src/pilot/viewport-camera.css';
import { action, choices, createShell, el, section, slider } from '../../src/pilot/ui';
import { viewBar, viewChoices, viewIconButton, viewZoomButtons } from '../../src/pilot/view-hud';
import { bindViewportNavigation, initialViewportCamera } from '../../src/pilot/viewport-camera';
import { islandTurnProgress, QUARTER_TURN } from '../../src/world-family/core/island-view';
import { brushRadii, cliffExample, makeBrush, makeGrid, maxBevel, maxBevelSegments } from './terrain.js';
import { applyStep, canStep, levelsExample, sculptFootprint, sculptSurface } from './sculpt-levels.js';
import { clampPan, coverSpan, orbitRadius } from './framing.js';
import './style.css';

const { signal } = new AbortController();
const { root, stage, subject, toolsContent, showError } = createShell('base-shapes-v3', signal);
root.classList.add('has-study-side-panel');
stage.classList.add('view-hud-host');
stage.tabIndex = 0;
subject.append(el('h1', '', 'Base Shapes V3'));
document.body.append(root);

try {
  run();
} catch (error) {
  showError(error);
}

function run() {
  const grid = makeGrid();
  const brush = makeBrush(grid);
  const params = new URLSearchParams(location.search);
  const cliff = params.get('example') === 'cliff';
  const levels = params.get('example') === 'levels';
  const heights = cliff ? Float32Array.from(cliffExample(grid))
    : levels ? levelsExample(grid) : new Float32Array(grid.cells.length);
  const css = getComputedStyle(root);
  const color = name => new THREE.Color(css.getPropertyValue(name).trim());
  const ground = color('--v3-ground');
  const seabed = color('--v3-seabed');
  const raised = color('--v3-raised');
  const paper = color('--game-paper');
  const gridInk = color('--v3-wire');
  const pickInk = color('--v3-pick-wire');
  const blockedInk = color('--v3-blocked');
  const canvas = el('canvas');
  stage.prepend(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setClearColor(ground);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  const surface = new THREE.Mesh(new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const wire = new THREE.LineSegments(new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.86 }));
  wire.renderOrder = 1;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(128, 128),
    new THREE.MeshBasicMaterial({ color: ground, transparent: true, opacity: 0.3, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  water.rotation.x = -Math.PI / 2;
  const dot = el('canvas');
  dot.width = dot.height = 32;
  const ctx = dot.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(16, 16, 12, 0, Math.PI * 2);
  ctx.fill();
  const pivot = new THREE.Points(geometry([0, 0, 0]), new THREE.PointsMaterial({
    size: 10 * renderer.getPixelRatio(), sizeAttenuation: false, depthTest: false, depthWrite: false,
    map: new THREE.CanvasTexture(dot), alphaTest: 0.5, color: color('--v3-pivot'),
  }));
  pivot.renderOrder = 3;
  scene.add(surface, water, wire, pivot);
  const cast = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  const tint = new THREE.Color();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const boundary = grid.edges.filter(edge => edge.right < 0).map(({ a, b }) => [grid.vertices[a], grid.vertices[b]]);
  const radius = orbitRadius(boundary);
  const rightAxis = new THREE.Vector3(), upAxis = new THREE.Vector3();
  const undoStack = [], redoStack = [];
  let viewport = initialViewportCamera();
  let azimuth = Math.PI / 10, plan = false, rotation = 0;
  let mode = 1, stepSize = 1, brushRadius = 2, hover = new Set(), blocked = -1, brushPointer, stroke, model;
  let bevel = 0.24, segments = 0, rejectedModel;

  const controls = section('Sculpt');
  const modes = el('div', 'p-choices');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', 'Sculpt mode');
  const setMode = direction => {
    cancelStroke();
    mode = direction;
    raiseButton.setAttribute('aria-pressed', String(mode === 1));
    subtractButton.setAttribute('aria-pressed', String(mode === -1));
  };
  const raiseButton = action('Add', () => setMode(1), signal);
  const subtractButton = action('Subtract', () => setMode(-1), signal);
  raiseButton.setAttribute('aria-pressed', 'true');
  subtractButton.setAttribute('aria-pressed', 'false');
  modes.append(raiseButton, subtractButton);
  const steps = choices('Sculpt step', [{ value: 0.5, label: '½ unit' }, { value: 1, label: '1 unit' }],
    stepSize, value => {
      cancelStroke();
      stepSize = value;
    }, signal);
  const radii = choices('Brush radius', brushRadii.map(value => ({
    value, label: `${value}`,
  })), brushRadius, value => {
    cancelStroke();
    brushRadius = value;
  }, signal);
  radii.element.classList.add('v3-radii');
  radii.element.querySelectorAll('button').forEach((button, index) => {
    const value = brushRadii[index];
    button.setAttribute('aria-label', `${value} ${value === 1 ? 'unit' : 'units'}`);
  });
  const historyButtons = el('div', 'p-choices v3-history');
  const undo = action('Undo', () => restore(undoStack, redoStack, true), signal);
  const redo = action('Redo', () => restore(redoStack, undoStack, false), signal);
  historyButtons.append(undo, redo);
  updateHistory();
  controls.append(
    modes, el('p', 'p-label v3-radius-label', 'Step'), steps.element,
    el('p', 'p-label v3-radius-label', 'Brush radius'), radii.element, historyButtons,
    el('p', 'p-muted', 'Click or drag to sculpt. Alt edits one polygon. Esc cancels a stroke. Shift-drag pans.'),
  );
  toolsContent.append(controls);
  const terrain = section('Terrain');
  const outlineRow = el('label', 'v3-check');
  const outlineToggle = el('input');
  const bevelControl = slider('Bevel', 0, maxBevel, 0.01, bevel, value => {
    cancelStroke();
    const next = sculptSurface(grid, heights, { smooth: outlineToggle.checked, bevel: value, segments });
    if (next) {
      bevel = value;
      rebuild(next);
    } else {
      bevelControl.querySelector('input').value = String(bevel);
      bevelControl.querySelector('output').value = String(bevel);
    }
  }, signal);
  const segmentControl = slider('Segments', 0, maxBevelSegments - 1, 1, segments, value => {
    cancelStroke();
    const next = sculptSurface(grid, heights, { smooth: outlineToggle.checked, bevel, segments: value });
    if (next) {
      segments = value;
      rebuild(next);
    } else {
      segmentControl.querySelector('input').value = String(segments);
      segmentControl.querySelector('output').value = String(segments);
    }
  }, signal);
  outlineToggle.type = 'checkbox';
  outlineToggle.checked = true;
  outlineToggle.addEventListener('change', () => {
    cancelStroke();
    const next = buildModel();
    if (next) rebuild(next);
    else outlineToggle.checked = !outlineToggle.checked;
  }, { signal });
  outlineRow.append(outlineToggle, document.createTextNode('Smooth cliff outline'));
  terrain.append(outlineRow);
  terrain.append(bevelControl, segmentControl);
  toolsContent.append(terrain);
  const guides = section('Grid');
  const wireRow = el('label', 'v3-check');
  const wireToggle = el('input');
  wireToggle.type = 'checkbox';
  wire.visible = wireToggle.checked = true;
  wireToggle.addEventListener('change', () => { wire.visible = wireToggle.checked; draw(); }, { signal });
  wireRow.append(wireToggle, document.createTextNode('Wireframe'));
  guides.append(wireRow);
  toolsContent.append(guides);

  const hud = viewBar('View controls');
  hud.classList.add('pixel-frame');
  const row = el('div', 'view-hud-row');
  row.append(hud);
  stage.append(row);
  const projections = viewChoices('Projection', [
    { value: 'plan', label: 'Top-down' },
    { value: 'oblique', label: 'Oblique' },
  ], 'oblique', value => {
    cancelStroke();
    plan = value === 'plan';
    pose();
  }, signal);
  const orbit = el('div', 'view-hud-group');
  orbit.append(
    viewIconButton('Rotate left', 'orbit', () => turn(-1), signal, true),
    viewIconButton('Rotate right', 'orbit', () => turn(1), signal),
    ...viewZoomButtons(() => zoom(0.8), () => zoom(1.25), fit, signal),
  );
  hud.append(projections.element, orbit);

  function geometry(positions) {
    const result = new THREE.BufferGeometry();
    result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return result;
  }

  function replace(object, positions) {
    object.geometry.dispose();
    object.geometry = geometry(positions);
  }

  function buildModel(field = heights) {
    return sculptSurface(grid, field, { smooth: outlineToggle.checked, bevel, segments });
  }

  function rebuild(next = buildModel()) {
    model = next;
    rejectedModel = undefined;
    replace(surface, model.positions);
    surface.geometry.setAttribute('color',
      new THREE.BufferAttribute(new Float32Array(model.positions.length), 3).setUsage(THREE.DynamicDrawUsage));
    replace(wire, model.lines);
    wire.geometry.setAttribute('color',
      new THREE.BufferAttribute(new Float32Array(model.lines.length), 3).setUsage(THREE.DynamicDrawUsage));
    recolor();
  }

  function recolor() {
    const attr = surface.geometry.getAttribute('color');
    const picks = stroke?.selected;
    for (let i = 0; i < model.owners.length; i++) {
      const owner = model.owners[i];
      const elevation = Math.max(model.positions[i * 9 + 1], model.positions[i * 9 + 4], model.positions[i * 9 + 7]);
      const blockedFace = owner === blocked;
      tint.copy(model.tops[i] || elevation > 0 ? raised : elevation < 0 ? seabed : ground);
      if (blockedFace) tint.copy(blockedInk);
      else if (picks?.has(owner)) tint.lerp(paper, 0.47);
      else if (hover.has(owner)) tint.lerp(paper, 0.30);
      if (!blockedFace) tint.multiplyScalar(model.shade[i]);
      for (let v = 0; v < 3; v++) attr.setXYZ(i * 3 + v, tint.r, tint.g, tint.b);
    }
    attr.needsUpdate = true;
    const lines = wire.geometry.getAttribute('color');
    const marked = id => id >= 0 && (hover.has(id) || picks?.has(id));
    model.lineOwners.forEach(([a, b], i) => {
      const flat = model.lines[i * 6 + 1] === heights[blocked] + 0.018 &&
        model.lines[i * 6 + 4] === heights[blocked] + 0.018;
      const ink = blocked >= 0 && (a === blocked || b === blocked) && (stepSize !== 0.5 || flat) ? blockedInk
        : marked(a) || marked(b) ? pickInk : gridInk;
      lines.setXYZ(i * 2, ink.r, ink.g, ink.b);
      lines.setXYZ(i * 2 + 1, ink.r, ink.g, ink.b);
    });
    lines.needsUpdate = true;
    draw();
  }

  function draw() { renderer.render(scene, camera); }

  function bounds() {
    const width = Math.max(1, stage.clientWidth), height = Math.max(1, stage.clientHeight);
    return { width, height };
  }

  function pose() {
    const { width, height } = bounds();
    const tilt = plan ? 0.0001 : Math.PI / 3.9;
    const pole = 240 * Math.sin(tilt);
    camera.position.set(pole * Math.sin(azimuth), 240 * Math.cos(tilt), pole * Math.cos(azimuth));
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    rightAxis.setFromMatrixColumn(camera.matrixWorld, 0);
    upAxis.setFromMatrixColumn(camera.matrixWorld, 1);
    const span = coverSpan(radius, tilt, width, height) / viewport.zoom;
    viewport = clampPan(viewport, radius, tilt, span, width, height);
    camera.left = -width * span / 2;
    camera.right = (canvas.clientWidth - width / 2) * span;
    camera.top = height * span / 2;
    camera.bottom = -height * span / 2;
    camera.position.addScaledVector(rightAxis, -viewport.x * span);
    camera.position.addScaledVector(upAxis, viewport.y * span);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    draw();
  }

  function fit() {
    cancelStroke();
    viewport = initialViewportCamera();
    pose();
  }

  function zoom(factor, anchor = { x: 0, y: 0 }) {
    if (stroke) return;
    cancelStroke();
    const zoom = Math.max(1, Math.min(6, viewport.zoom * factor));
    const ratio = zoom / viewport.zoom;
    const { x, y } = anchor;
    viewport = { zoom, x: x - (x - viewport.x) * ratio, y: y - (y - viewport.y) * ratio };
    pose();
  }

  function turn(direction) {
    if (rotation) return;
    cancelStroke();
    const start = azimuth, end = start + direction * QUARTER_TURN;
    let started;
    const tick = time => {
      started ??= time;
      const progress = reducedMotion.matches || document.hidden ? 1 : islandTurnProgress(time - started);
      azimuth = start + (end - start) * progress;
      pose();
      rotation = progress < 1 ? requestAnimationFrame(tick) : 0;
    };
    rotation = requestAnimationFrame(tick);
  }

  function pick(x, y, rect, renderRect) {
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return -1;
    mouse.set((x - renderRect.left) / renderRect.width * 2 - 1, 1 - (y - renderRect.top) / renderRect.height * 2);
    cast.setFromCamera(mouse, camera);
    const [hit] = cast.intersectObject(surface, false);
    return hit ? model.owners[hit.faceIndex] : -1;
  }

  function setHover(next = new Set(), rejected = -1) {
    if (blocked === rejected && hover.size === next.size && [...next].every(id => hover.has(id))) return;
    hover = next;
    blocked = rejected;
    recolor();
  }

  function footprint(id, radius, single, step) {
    if (rejectedModel?.id === id && rejectedModel.radius === radius &&
        rejectedModel.single === single && rejectedModel.step === step) return [];
    return sculptFootprint(grid, heights, id, brush(id, radius, single), step,
      { smooth: outlineToggle.checked, bevel, segments });
  }

  function preview(single) {
    const id = brushPointer ? pick(brushPointer.x, brushPointer.y,
      stage.getBoundingClientRect(), canvas.getBoundingClientRect()) : -1;
    const step = mode * stepSize;
    const cells = footprint(id, brushRadius, single, step);
    setHover(new Set(cells), id >= 0 && !cells.length ? id : -1);
  }

  function cancelStroke() {
    brushPointer = undefined;
    if (!stroke && !hover.size && blocked < 0) return;
    const id = stroke?.id;
    stroke = undefined;
    hover = new Set();
    blocked = -1;
    if (id !== undefined && stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
    recolor();
  }

  function sweep(x, y) {
    const rect = stage.getBoundingClientRect(), renderRect = canvas.getBoundingClientRect();
    const { x: fromX, y: fromY, selected, step, radius, single } = stroke;
    const steps = Math.max(1, Math.ceil(Math.hypot(x - fromX, y - fromY) / 4));
    const size = selected.size, previousBlocked = blocked;
    for (let i = 1; i <= steps; i++) {
      const id = pick(fromX + (x - fromX) * i / steps, fromY + (y - fromY) * i / steps, rect, renderRect);
      if (id === stroke.anchor) continue;
      stroke.anchor = id;
      const cells = footprint(id, radius, single, step);
      blocked = id >= 0 && !cells.length ? id : -1;
      for (const target of cells) selected.add(target);
    }
    stroke.x = x;
    stroke.y = y;
    return size !== selected.size || blocked !== previousBlocked;
  }

  stage.addEventListener('pointerdown', event => {
    if (event.target !== stage || event.button !== 0 || !event.isPrimary || event.shiftKey) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    if (rotation) {
      cancelAnimationFrame(rotation);
      rotation = 0;
    }
    stroke = {
      id: event.pointerId, x: event.clientX, y: event.clientY, step: mode * stepSize, radius: brushRadius,
      single: event.altKey, selected: new Set(),
    };
    stage.setPointerCapture(event.pointerId);
    stage.focus({ preventScroll: true });
    const hadHover = hover.size > 0;
    hover = new Set();
    brushPointer = undefined;
    if (sweep(event.clientX, event.clientY) || hadHover) recolor();
  }, { capture: true, signal });
  stage.addEventListener('pointermove', event => {
    if (stroke?.id === event.pointerId) {
      if (sweep(event.clientX, event.clientY)) recolor();
    } else {
      brushPointer = !rotation && !event.buttons && event.target === stage
        ? { x: event.clientX, y: event.clientY } : undefined;
      if (event.shiftKey) setHover();
      else preview(event.altKey);
    }
  }, { signal });
  stage.addEventListener('pointerup', event => {
    if (stroke?.id !== event.pointerId) return;
    sweep(event.clientX, event.clientY);
    const { selected, step, anchor, radius, single } = stroke;
    stroke = undefined;
    if (selected.size && (step !== 0.5 || blocked < 0)) {
      const field = heights.slice();
      for (const id of selected) field[id] += step;
      const next = buildModel(field);
      if (next) {
        heights.set(field);
        undoStack.push({ selected, step });
        redoStack.length = 0;
        updateHistory();
        rebuild(next);
      } else {
        rejectedModel = { id: anchor, radius, single, step };
      }
    }
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    brushPointer = hit === stage ? { x: event.clientX, y: event.clientY } : undefined;
    if (!event.shiftKey) preview(event.altKey);
  }, { signal });
  stage.addEventListener('pointerleave', () => { if (!stroke) cancelStroke(); }, { signal });
  for (const event of ['pointercancel', 'lostpointercapture']) {
    stage.addEventListener(event, e => { if (stroke?.id === e.pointerId) cancelStroke(); }, { signal });
  }
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && stroke) { event.preventDefault(); cancelStroke(); return; }
    if (!stroke && event.key === 'Alt' && !event.shiftKey) preview(true);
    if (!stroke && event.key === 'Shift') setHover();
    if (!(event.metaKey || event.ctrlKey) || event.altKey ||
      event.target?.closest?.('input, textarea, select, [contenteditable]')) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && (key !== 'y' || !event.ctrlKey)) return;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) restore(redoStack, undoStack, false);
    else restore(undoStack, redoStack, true);
  }, { signal });
  window.addEventListener('keyup', event => {
    if (!stroke && !event.shiftKey && (event.key === 'Alt' || event.key === 'Shift')) preview(event.altKey);
  }, { signal });
  window.addEventListener('blur', cancelStroke, { signal });

  function updateHistory() {
    undo.disabled = !undoStack.length;
    redo.disabled = !redoStack.length;
  }

  function restore(from, to, reverse) {
    cancelStroke();
    const edit = from.pop();
    if (!edit) return;
    const field = heights.slice();
    for (const id of edit.selected) field[id] += reverse ? -edit.step : edit.step;
    const next = buildModel(field);
    if (!next) {
      from.push(edit);
      return;
    }
    heights.set(field);
    to.push(edit);
    updateHistory();
    rebuild(next);
  }

  bindViewportNavigation(stage, {
    signal, zoom, fit,
    pan(dx, dy) {
      if (stroke) return;
      cancelStroke();
      viewport = { ...viewport, x: viewport.x + dx, y: viewport.y + dy };
      pose();
    },
  });
  const resize = () => {
    renderer.setSize(Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight), false);
    pose();
  };
  rebuild();
  resize();
  new ResizeObserver(resize).observe(stage);

  if (import.meta.env.MODE === 'review') {
    const project = (x, y, z) => {
      const point = new THREE.Vector3(x, y, z).project(camera);
      const rect = canvas.getBoundingClientRect();
      return { x: rect.left + (point.x + 1) * rect.width / 2, y: rect.top + (1 - point.y) * rect.height / 2 };
    };
    window.__sculptReview = {
      grid: { vertices: grid.vertices, cells: grid.cells, edges: grid.edges, incident: grid.incident }, footprint: brush,
      snapshot: () => ({ heights: [...heights], selected: [...(stroke?.selected ?? [])], hover: [...hover], azimuth,
        turning: !!rotation, plan, viewport, slopes: model.slopes, blocked, waterline: water.position.y }),
      terrainGeometry(minX, maxX, minZ = -Infinity) {
        const faces = [], guides = [];
        const inRange = ([x, , z]) => minX <= x && x <= maxX && z >= minZ;
        for (let i = 0; i < model.banks.length; i++) {
          if (!model.banks[i]) continue;
          const points = [0, 3, 6].map(offset => model.positions.slice(i * 9 + offset, i * 9 + offset + 3));
          if (points.every(inRange)) faces.push(points.map(p => p.join(':')).sort().join('/'));
        }
        for (let i = 0; i < model.lines.length; i += 6) {
          const p = model.lines.slice(i, i + 3), q = model.lines.slice(i + 3, i + 6);
          if (inRange(p) && inRange(q)) guides.push([p.join(':'), q.join(':')].sort().join('/'));
        }
        return { faces: faces.sort(), guides: guides.sort() };
      },
      framing: () => ({ span: (camera.right - camera.left) * stage.clientWidth / canvas.clientWidth, pivot: project(0, 0, 0) }),
      pick: (x, y) => pick(x, y, stage.getBoundingClientRect(), canvas.getBoundingClientRect()),
      project,
      screen(id) {
        const [x, z] = grid.cells[id].center;
        return project(x, heights[id], z);
      },
    };
  }
}
