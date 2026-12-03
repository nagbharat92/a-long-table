import { action, el } from '../pilot/ui';
import { viewBar, viewZoomButtons } from '../pilot/view-hud';
import { bindViewportNavigation, constrainCamera, initialViewportCamera, zoomCamera } from '../pilot/viewport-camera';
import '../pilot/viewport-camera.css';
import type { Point } from './geometry';
import type { LandmarkMesh } from './landmarks';
import './landmark-editor.css';

export interface LandmarkEditorOptions {
  signal: AbortSignal;
  source: ImageData;
  landmarks: readonly { id: string; label: string; kind?: 'top' | 'base' }[];
  edges: readonly (readonly [number, number])[];
  points: () => readonly Point[];
  move: (index: number, point: Point) => boolean;
  done: () => void;
  annotation?: {
    material(): readonly { id: string; point: Point }[];
    addMaterial(point: Point): void;
    removeMaterial(id: string): void;
    visible(): boolean;
  };
}

const svgNS = 'http://www.w3.org/2000/svg';
const arrowSteps: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};
let editorCount = 0;

function mark(element: HTMLElement, state: string, value: boolean) {
  if (value) element.setAttribute(`data-${state}`, 'true');
  else element.removeAttribute(`data-${state}`);
}

function pane(label: string, side: 'source' | 'destination', id: string) {
  const element = el('section', 'geometry-landmark-pane');
  element.dataset.landmarkPane = side;
  const heading = el('h3', '', label);
  heading.id = id;
  element.setAttribute('aria-labelledby', id);
  const header = el('div', 'geometry-landmark-pane-header');
  header.append(heading);
  const viewport = el('div', 'geometry-landmark-viewport');
  viewport.dataset.landmarkViewport = side;
  element.append(header, viewport);
  return { element, header, viewport };
}

export function meshEdges(triangles: LandmarkMesh['triangles']) {
  const edges = new Map<string, [number, number]>();
  for (const [a, b, c] of triangles) {
    for (const [i, j] of [[a, b], [b, c], [c, a]]) {
      if (i < j) edges.set(`${i}:${j}`, [i, j]);
      else edges.set(`${j}:${i}`, [j, i]);
    }
  }
  return [...edges.values()];
}

export function createLandmarkEditor(options: LandmarkEditorOptions) {
  const { source, landmarks, edges, points, move, done, annotation } = options;
  const sourcePoints = () => [...points(), ...(annotation?.material().map(({ point }) => point) ?? [])];
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const id = `geometry-landmarks-${++editorCount}`;
  const element = el('div', 'geometry-landmark-editor');
  element.dataset.landmarkEditor = '';
  if (annotation) element.dataset.registrationOnly = '';
  element.setAttribute('role', 'group');
  element.setAttribute('aria-labelledby', `${id}-title`);

  const header = el('div', 'geometry-landmark-editor-header');
  const title = el('h2', '', annotation ? 'Register artwork landmarks' : 'Adjust landmarks');
  title.id = `${id}-title`;
  const help = el('p', '', annotation
    ? 'Drag a corner or nudge it with the arrow keys. To trace the material boundary, turn on Add transition points and click along it.'
    : 'Drag a source landmark or use the arrow keys (Shift: 10 px). Drag the background to pan when zoomed.');
  help.id = `${id}-help`;
  const instructions = el('div');
  instructions.append(title, help);
  const actions = el('div', 'p-lab-control-row');
  const trace = annotation && action('Add transition points', () => {
    tracing = !tracing;
    renderState();
  }, signal);
  if (trace) actions.append(trace);
  actions.append(action('Done', done, signal));
  header.append(instructions, actions);

  const leftPane = pane('Source', 'source', `${id}-source`);
  const rightPane = pane(annotation ? 'Canonical geometry' : 'Corrected', 'destination', `${id}-destination`);
  const left = leftPane.viewport;
  const right = rightPane.viewport;
  left.tabIndex = 0;
  left.setAttribute('role', 'group');
  left.setAttribute('aria-labelledby', `${id}-source`);
  left.setAttribute('aria-describedby', help.id);
  const lock = el('span', 'geometry-landmark-lock', annotation ? 'Reference only' : 'Landmarks locked');
  rightPane.header.append(lock);
  const status = el('p', 'geometry-landmark-status');
  status.dataset.landmarkStatus = '';
  status.setAttribute('role', 'status');
  leftPane.element.append(status);
  const views = el('div', 'geometry-landmark-views');
  views.append(leftPane.element, rightPane.element);
  element.append(header, views);

  const image = el('div', 'geometry-landmark-image');
  const canvas = el('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `Original PNG, ${source.width} by ${source.height} pixels`);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is unavailable.');
  context.putImageData(source, 0, 0);
  image.append(canvas);
  left.append(image);

  function overlay(viewport: HTMLElement, side: 'source' | 'destination') {
    const layer = el('div', 'geometry-landmark-overlay');
    const lines = document.createElementNS(svgNS, 'svg');
    const outline = document.createElementNS(svgNS, 'path');
    const stroke = document.createElementNS(svgNS, 'path');
    const materialPath = document.createElementNS(svgNS, 'path');
    materialPath.setAttribute('class', 'geometry-landmark-material-path');
    lines.setAttribute('aria-hidden', 'true');
    lines.append(outline, stroke);
    if (annotation && side === 'source') lines.append(materialPath);
    layer.append(lines);
    if (side === 'destination') {
      // Hover is derived from viewport pointer movement; the renderer keeps every hit target.
      layer.setAttribute('aria-hidden', 'true');
      mark(layer, 'locked', true);
    }
    const markers: HTMLElement[] = [];
    function markerAt(index: number) {
      if (markers[index]) return markers[index];
      const editable = side === 'source';
      const marker = editable ? el('button', 'geometry-landmark-marker') : el('span', 'geometry-landmark-marker');
      marker.dataset.landmarkIndex = String(index);
      marker.dataset.landmarkSide = side;
      marker.append(el('span', 'geometry-landmark-dot'), el('span', 'geometry-landmark-label'));
      marker.hidden = true;
      if (marker instanceof HTMLButtonElement) {
        marker.type = 'button';
        marker.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight');
        bindHandle(marker, index);
      } else {
        mark(marker, 'locked', true);
      }
      layer.append(marker);
      markers[index] = marker;
      return marker;
    }
    viewport.append(layer);
    return {
      markers,
      place(positions: readonly Point[]) {
        const material = side === 'source' ? annotation?.material() ?? [] : [];
        const entries = [...landmarks, ...material.map(({ id }, index) => ({ id, label: `Transition point ${index + 1}`, kind: 'material' as const }))];
        const visible = annotation?.visible() ?? true;
        const valid = entries.map((_, index) => {
          const point = positions[index];
          return visible && point && Number.isFinite(point.x) && Number.isFinite(point.y) ? point : undefined;
        });
        const path = edges.map(([a, b]) => {
          const p = valid[a], q = valid[b];
          return p && q ? `M${p.x} ${p.y}L${q.x} ${q.y}` : '';
        }).join('');
        outline.setAttribute('d', path);
        stroke.setAttribute('d', path);
        materialPath.setAttribute('d', valid.slice(landmarks.length).map((point, index) =>
          point ? `${index ? 'L' : 'M'}${point.x} ${point.y}` : '').join(''));
        const midpoint = viewport.clientWidth / 2;
        entries.forEach(({ id, label, kind }, index) => {
          const marker = markerAt(index);
          marker.dataset.landmarkId = id;
          if (kind) marker.dataset.landmarkKind = kind;
          if (annotation) marker.setAttribute('aria-label', label);
          const text = marker.lastElementChild!;
          if (text.textContent !== label) text.textContent = label;
          const point = valid[index];
          marker.hidden = !point;
          if (!point) return;
          marker.style.left = `${point.x}px`;
          marker.style.top = `${point.y}px`;
          const labelLeft = point.x > midpoint;
          mark(marker, 'label-left', labelLeft);
          const neighbor = valid.findIndex((other, j) => other && j !== index &&
            (other.x > midpoint) === labelLeft && Math.abs(other.x - point.x) < 48 && Math.abs(other.y - point.y) < 17);
          const peer = valid[neighbor];
          const offset = peer ? (peer.y > point.y || (peer.y === point.y && neighbor > index) ? -8 : 8) : 0;
          marker.style.setProperty('--landmark-label-offset', `${offset}px`);
        });
        for (const marker of markers.slice(entries.length)) marker.hidden = true;
      },
    };
  }

  let camera = initialViewportCamera();
  let tracing = false;
  let tracePress: Point | undefined;
  let selected: number | undefined, sourceHover: number | undefined, invalid: number | undefined;
  let destination: readonly Point[] = [];
  let destinationPointer: Point | undefined;
  let drag: { id: number; index: number; handle: HTMLButtonElement; offset: Point; last: Point } | undefined;
  const sourceOverlay = overlay(left, 'source');
  const destinationOverlay = overlay(right, 'destination');
  let extent = fitExtent();

  function fitExtent() {
    // Aspect-fit landmarks can start beyond the PNG. Fit both without stretching the image.
    let minX = 0, minY = 0, maxX = source.width, maxY = source.height;
    for (const { x, y } of sourcePoints()) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, width: maxX - minX, height: maxY - minY };
  }

  function fitBounds() {
    const width = left.clientWidth, height = left.clientHeight;
    const padding = Math.min(42, width * .12, height * .16);
    const scale = Math.min((width - 2 * padding) / extent.width, (height - 2 * padding) / extent.height);
    return { width, height, contentWidth: extent.width * scale, contentHeight: extent.height * scale, scale };
  }

  function transform(bounds = fitBounds()) {
    const scale = bounds.scale * camera.zoom;
    return {
      x: bounds.width / 2 + camera.x - extent.x * scale,
      y: bounds.height / 2 + camera.y - extent.y * scale,
      scale,
    };
  }

  function renderSource() {
    const bounds = fitBounds();
    if (!bounds.width || !bounds.height) return;
    camera = constrainCamera(camera, bounds);
    const { x, y, scale } = transform(bounds);
    image.style.transform = `translate(${x}px, ${y}px)`;
    image.style.width = `${source.width * scale}px`;
    image.style.height = `${source.height * scale}px`;
    sourceOverlay.place(sourcePoints().map(point => ({ x: x + point.x * scale, y: y + point.y * scale })));
  }

  function destinationHover() {
    if (!destinationPointer || annotation?.visible() === false) return undefined;
    const rect = right.getBoundingClientRect();
    const x = destinationPointer.x - rect.left, y = destinationPointer.y - rect.top;
    if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return undefined;
    let hit: number | undefined;
    let distance = 14;
    destination.forEach((point, index) => {
      const next = Math.hypot(x - point.x, y - point.y);
      if (next < distance) { hit = index; distance = next; }
    });
    return hit;
  }

  function renderState() {
    const visible = annotation?.visible() ?? true;
    if (trace) {
      trace.disabled = !visible;
      trace.setAttribute('aria-pressed', String(tracing && visible));
      mark(left, 'tracing', tracing && visible);
    }
    const hovered = drag?.index ?? sourceHover ?? destinationHover();
    for (const side of [sourceOverlay, destinationOverlay]) {
      side.markers.forEach((marker, index) => {
        mark(marker, 'active', index === hovered || index === selected);
        mark(marker, 'hovered', index === hovered);
        mark(marker, 'selected', index === selected);
        if (side === sourceOverlay) {
          mark(marker, 'invalid', index === invalid);
          mark(marker, 'dragging', index === drag?.index);
          marker.setAttribute('aria-pressed', String(index === selected));
        }
      });
    }
    mark(element, 'invalid', invalid !== undefined);
    const message = invalid === undefined
      ? annotation && tracing && visible ? 'Click to add. Turn off tracing to drag corners.' : ''
      : annotation ? 'Move rejected. Keep the point in or near the image.' : 'Move rejected. Last valid position kept.';
    if (status.textContent !== message) status.textContent = message;
  }

  function refresh() {
    if (signal.aborted) return;
    renderSource();
    destinationOverlay.place(destination);
    renderState();
  }

  function setDestination(next: readonly Point[]) {
    if (signal.aborted) return;
    destination = next;
    destinationOverlay.place(destination);
    renderState();
  }

  function select(index: number) {
    if (selected !== index) invalid = undefined;
    selected = index;
    renderState();
  }

  function tryMove(index: number, point: Point) {
    invalid = move(index, point) ? undefined : index;
    renderSource();
    renderState();
  }

  function toImagePoint(clientX: number, clientY: number): Point {
    const rect = left.getBoundingClientRect();
    const { x, y, scale } = transform();
    return { x: (clientX - rect.left - x) / scale, y: (clientY - rect.top - y) / scale };
  }

  function nearestSource(at: Point) {
    let nearest: number | undefined;
    let distance = 14 / transform().scale;
    if (annotation?.visible() === false) return undefined;
    sourcePoints().forEach((point, index) => {
      const next = Math.hypot(at.x - point.x, at.y - point.y);
      if (next < distance) { nearest = index; distance = next; }
    });
    return nearest;
  }

  function revealHandle(index: number) {
    const point = sourcePoints()[index];
    if (!point || drag) return;
    const bounds = fitBounds();
    const { x, y, scale } = transform(bounds);
    const px = x + point.x * scale, py = y + point.y * scale;
    if (px < 14 || py < 14 || px > bounds.width - 14 || py > bounds.height - 14) fit();
  }

  function bindHandle(handle: HTMLButtonElement, index: number) {
    handle.addEventListener('focus', () => { select(index); revealHandle(index); }, { signal });
    handle.addEventListener('click', () => select(index), { signal });
    handle.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || drag) return;
      const at = toImagePoint(event.clientX, event.clientY);
      // Neighboring hit targets can overlap at Fit; use the nearest visible dot.
      const nearest = nearestSource(at) ?? index;
      const current = sourcePoints()[nearest];
      const captured = sourceOverlay.markers[nearest];
      if (!current || !(captured instanceof HTMLButtonElement)) return;
      event.preventDefault();
      event.stopPropagation();
      drag = {
        id: event.pointerId, index: nearest, handle: captured,
        offset: { x: current.x - at.x, y: current.y - at.y },
        last: { x: event.clientX, y: event.clientY },
      };
      invalid = undefined;
      sourceHover = undefined;
      captured.setPointerCapture(event.pointerId);
      captured.focus({ preventScroll: true });
      select(nearest);
    }, { signal });
    function dragTo(event: PointerEvent) {
      if (!drag || drag.id !== event.pointerId || drag.index !== index) return;
      if (event.clientX === drag.last.x && event.clientY === drag.last.y) return;
      drag.last = { x: event.clientX, y: event.clientY };
      const at = toImagePoint(event.clientX, event.clientY);
      tryMove(index, { x: at.x + drag.offset.x, y: at.y + drag.offset.y });
    }
    handle.addEventListener('pointermove', dragTo, { signal });
    function release(event: PointerEvent) {
      if (drag?.id !== event.pointerId || drag.index !== index) return;
      if (event.type === 'pointerup') dragTo(event);
      drag = undefined;
      renderState();
    }
    handle.addEventListener('pointerup', release, { signal });
    handle.addEventListener('pointercancel', release, { signal });
    handle.addEventListener('lostpointercapture', release, { signal });
    handle.addEventListener('keydown', event => {
      const material = annotation?.material()[index - landmarks.length];
      if (material && (event.key === 'Delete' || event.key === 'Backspace')) {
        event.preventDefault();
        annotation?.removeMaterial(material.id);
        selected = sourceHover = undefined;
        refresh();
        (sourceOverlay.markers[index]?.hidden ? sourceOverlay.markers[index - 1] ?? trace : handle)?.focus();
        return;
      }
      const step = arrowSteps[event.key];
      if (!step || event.altKey || event.ctrlKey || event.metaKey || drag) return;
      const current = sourcePoints()[index];
      if (!current) return;
      event.preventDefault();
      event.stopPropagation();
      selected = index;
      const pixels = event.shiftKey ? 10 : 1;
      tryMove(index, { x: current.x + pixels * step.x, y: current.y + pixels * step.y });
      revealHandle(index);
    }, { signal });
  }

  function fit() {
    if (drag) return;
    extent = fitExtent();
    camera = initialViewportCamera();
    renderSource();
  }

  function zoom(factor: number, anchor: Point = { x: 0, y: 0 }) {
    if (drag) return;
    camera = zoomCamera(camera, camera.zoom * factor, anchor, fitBounds());
    renderSource();
  }

  const controls = viewBar('Source PNG camera controls');
  controls.classList.add('geometry-landmark-controls');
  controls.append(...viewZoomButtons(() => zoom(.8), () => zoom(1.25), fit, signal));
  leftPane.header.append(controls);
  const releaseNavigation = bindViewportNavigation(left, {
    signal, zoom, fit,
    pan(dx, dy) {
      if (drag) return;
      camera = { ...camera, x: camera.x + dx, y: camera.y + dy };
      renderSource();
    },
  });
  if (annotation) {
    left.addEventListener('pointerdown', event => {
      tracePress = tracing && annotation.visible() && event.isPrimary && event.button === 0 &&
        !(event.target instanceof Element && event.target.closest('button')) ? { x: event.clientX, y: event.clientY } : undefined;
    }, { signal });
    left.addEventListener('pointerup', event => {
      const start = tracePress;
      tracePress = undefined;
      if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return;
      const point = toImagePoint(event.clientX, event.clientY);
      if (point.x < 0 || point.y < 0 || point.x > source.width || point.y > source.height) return;
      annotation.addMaterial(point);
      selected = landmarks.length + annotation.material().length - 1;
      invalid = undefined;
      refresh();
    }, { signal });
    left.addEventListener('pointercancel', () => { tracePress = undefined; }, { signal });
  }
  left.addEventListener('pointermove', event => {
    if (drag) return;
    const next = event.pointerType === 'touch' || event.buttons
      ? undefined : nearestSource(toImagePoint(event.clientX, event.clientY));
    if (sourceHover === next) return;
    sourceHover = next;
    renderState();
  }, { signal });
  left.addEventListener('pointerleave', () => {
    sourceHover = undefined;
    renderState();
  }, { signal });
  right.addEventListener('pointermove', event => {
    destinationPointer = event.pointerType === 'touch' || event.buttons
      ? undefined : { x: event.clientX, y: event.clientY };
    renderState();
  }, { signal });
  function clearDestinationHover() {
    if (!destinationPointer) return;
    destinationPointer = undefined;
    renderState();
  }
  right.addEventListener('pointerleave', clearDestinationHover, { signal });
  right.addEventListener('pointerdown', clearDestinationHover, { signal });

  const resize = new ResizeObserver(refresh);
  resize.observe(left);
  resize.observe(right);
  function destroy() {
    if (signal.aborted) return;
    lifetime.abort();
    resize.disconnect();
    releaseNavigation();
    if (drag?.handle.hasPointerCapture(drag.id)) drag.handle.releasePointerCapture(drag.id);
    drag = undefined;
    canvas.width = canvas.height = 0;
  }
  if (options.signal.aborted) destroy();
  else options.signal.addEventListener('abort', destroy, { once: true, signal });
  refresh();

  // The host mounts its existing renderer in right and supplies matching viewport-local CSS coordinates.
  return { element, right, refresh, setDestination, destroy };
}
