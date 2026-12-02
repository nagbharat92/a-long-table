export interface ViewportCamera {
  /** Magnification relative to Fit, independent of the viewport's size. */
  zoom: number;
  x: number;
  y: number;
}

export interface CameraBounds {
  width: number;
  height: number;
  contentWidth: number;
  contentHeight: number;
  minZoom?: number;
}

export const initialViewportCamera = (): ViewportCamera => ({ zoom: 1, x: 0, y: 0 });

const clampZoom = (zoom: number, bounds: CameraBounds) => Math.max(bounds.minZoom ?? 1, Math.min(6, zoom));

export function constrainCamera(camera: ViewportCamera, bounds: CameraBounds): ViewportCamera {
  const zoom = clampZoom(camera.zoom, bounds);
  // Near Fit, smoothly reduce the available pan rather than suddenly recentering.
  const freedom = Math.max(0, Math.min(1, (zoom - 1) / 0.75));
  const limitX = Math.max(0, (bounds.contentWidth * zoom + bounds.width) / 2 - Math.min(bounds.contentWidth * zoom * 0.3, bounds.width * 0.4)) * freedom;
  const limitY = Math.max(0, (bounds.contentHeight * zoom + bounds.height) / 2 - Math.min(bounds.contentHeight * zoom * 0.3, bounds.height * 0.4)) * freedom;
  return { zoom, x: Math.max(-limitX, Math.min(limitX, camera.x)) || 0, y: Math.max(-limitY, Math.min(limitY, camera.y)) || 0 };
}

export function zoomCamera(camera: ViewportCamera, zoom: number, anchor: { x: number; y: number }, bounds: CameraBounds): ViewportCamera {
  const nextZoom = clampZoom(zoom, bounds);
  const ratio = nextZoom / camera.zoom;
  return constrainCamera({
    zoom: nextZoom,
    x: anchor.x - (anchor.x - camera.x) * ratio,
    y: anchor.y - (anchor.y - camera.y) * ratio,
  }, bounds);
}

export function bindViewportNavigation(
  viewport: HTMLElement,
  options: {
    signal: AbortSignal;
    pan(dx: number, dy: number): void;
    zoom(factor: number, anchor?: { x: number; y: number }): void;
    fit(): void;
  },
): () => void {
  const { signal } = options;
  viewport.classList.add('p-map-navigation');
  viewport.setAttribute('aria-keyshortcuts', 'W A S D + - 0');
  let drag: { id: number; x: number; y: number } | undefined;
  let lastTrackpad = -Infinity;
  const interactive = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('button, input, select, textarea, a'));
  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || interactive(event.target)) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    viewport.setPointerCapture(event.pointerId);
    viewport.dataset.dragging = 'true';
    viewport.focus({ preventScroll: true });
    event.preventDefault();
  }, { signal });
  viewport.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    options.pan(event.clientX - drag.x, event.clientY - drag.y);
    drag.x = event.clientX;
    drag.y = event.clientY;
  }, { signal });
  const release = () => { drag = undefined; delete viewport.dataset.dragging; };
  viewport.addEventListener('pointerup', release, { signal });
  viewport.addEventListener('pointercancel', release, { signal });
  viewport.addEventListener('lostpointercapture', release, { signal });
  const anchor = (clientX: number, clientY: number) => {
    const rect = viewport.getBoundingClientRect();
    return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 };
  };
  viewport.addEventListener('wheel', event => {
    if (interactive(event.target)) return;
    event.preventDefault();
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? viewport.clientHeight : 1;
    const dx = event.deltaX * unit, dy = event.deltaY * unit;
    // Browsers expose pinch as ctrl+wheel. Fine, two-axis pixel streams are
    // trackpads; coarse/line-mode detents are mouse wheels. No browser exposes
    // an authoritative device type, so retain a short trackpad gesture window.
    const fine = event.deltaMode === 0 && (event.deltaX !== 0 || Math.abs(event.deltaY) < 50 || !Number.isInteger(event.deltaY));
    const detent = event.deltaMode !== 0 || (dx === 0 && dy !== 0 && (Math.abs(dy) % 100 === 0 || Math.abs(dy) % 120 === 0));
    if (!event.ctrlKey && !detent && (fine || performance.now() - lastTrackpad < 180)) {
      lastTrackpad = performance.now();
      options.pan(-dx, -dy);
    } else {
      options.zoom(Math.exp(-Math.max(-240, Math.min(240, dy)) * (event.ctrlKey ? 0.01 : 0.0025)), anchor(event.clientX, event.clientY));
    }
  }, { signal, passive: false });
  viewport.addEventListener('keydown', event => {
    if (interactive(event.target) || event.altKey || event.ctrlKey || event.metaKey) return;
    const pans: Record<string, [number, number]> = { a: [40, 0], d: [-40, 0], w: [0, 40], s: [0, -40] };
    const pan = pans[event.key.toLowerCase()];
    if (pan) options.pan(...pan);
    else if (event.key === '+' || event.key === '=') options.zoom(1.25);
    else if (event.key === '-') options.zoom(0.8);
    else if (event.key === '0' || event.key === 'Home') options.fit();
    else return;
    event.preventDefault();
  }, { signal });
  let gestureScale = 1;
  viewport.addEventListener('gesturestart', event => {
    event.preventDefault();
    gestureScale = 1;
  }, { signal, passive: false });
  viewport.addEventListener('gesturechange', event => {
    const gesture = event as Event & { scale: number; clientX: number; clientY: number };
    if (!Number.isFinite(gesture.scale) || gesture.scale <= 0) return;
    event.preventDefault();
    options.zoom(gesture.scale / gestureScale, anchor(gesture.clientX, gesture.clientY));
    gestureScale = gesture.scale;
  }, { signal, passive: false });
  return release;
}
