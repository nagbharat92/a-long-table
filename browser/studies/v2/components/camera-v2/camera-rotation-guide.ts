import type { LandCamera, LandPoint, LandTriangle } from '../../world-family/core/landform-study';
import { obliquePitch } from '../../texture-study/lowlands/oblique-pitch';
import './camera-rotation-guide.css';

type Frame = { origin: LandPoint };
type Size = { width: number; height: number };
type Raster = { x: number; y: number; stride: number };
type Square = { x: number; y: number; side: number };
const islandSquares = new WeakMap<readonly LandTriangle[], Square>();

export function usableCameraViewport(frame: HTMLElement, toolbar?: HTMLElement) {
  const bounds = frame.getBoundingClientRect();
  const dock = toolbar?.getBoundingClientRect();
  const bottom = dock?.height && dock.top > bounds.top ? Math.min(bounds.bottom, dock.top) : bounds.bottom;
  return { width: bounds.width, height: bottom - bounds.top };
}

export function centeredCameraPan(target: LandPoint | undefined, viewport: Frame,
  frame: Size, usable: Size, raster: Size, bufferScale: number, scale: number, pan: LandPoint): LandPoint {
  if (!target) return pan;
  return {
    x: pan.x + (usable.width - frame.width) / 2 + (raster.width / 2 - (target.x + viewport.origin.x) * bufferScale) * scale,
    y: pan.y + (usable.height - frame.height) / 2 + (raster.height / 2 - (target.y + viewport.origin.y) * bufferScale) * scale,
  };
}

export function createCameraViewportGuide(frame: HTMLElement) {
  const overlay = document.createElement('div');
  overlay.className = 'camera-viewport-outline';
  const label = document.createElement('span');
  label.className = 'camera-viewport-size';
  overlay.append(label);
  frame.append(overlay);
  overlay.hidden = true;
  return { draw(visible: boolean, size?: { width: number; height: number }) {
    overlay.hidden = !visible || !size;
    if (!visible || !size) return;
    overlay.style.width = `${size.width}px`;
    overlay.style.height = `${size.height}px`;
    label.textContent = `${Math.round(size.width)} × ${Math.round(size.height)} CSS px`;
  } };
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, className: string) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  node.setAttribute('class', className);
  return node;
}

function islandSquare(triangles: readonly LandTriangle[]): Square {
  const cached = islandSquares.get(triangles);
  if (cached) return cached;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const { vertices } of triangles) for (const { x, y } of vertices) {
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  const square = { x: (left + right) / 2, y: (top + bottom) / 2, side: Math.max(right - left, bottom - top) + 32 };
  islandSquares.set(triangles, square);
  return square;
}

function corners(box: Square): LandPoint[] {
  const half = box.side / 2;
  return [
    { x: box.x - half, y: box.y - half }, { x: box.x + half, y: box.y - half },
    { x: box.x + half, y: box.y + half }, { x: box.x - half, y: box.y + half },
  ];
}

function viewAxes(camera: LandCamera) {
  const [ground, height] = obliquePitch(camera.tilt);
  const norm = Math.hypot(Math.SQRT2 * ground, height);
  return { ground, norm, down: Math.SQRT2 * ground / norm, along: height / norm };
}

function rotate(x: number, y: number, yaw: number): LandPoint {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: x * c - y * s, y: x * s + y * c };
}

function projectGuidePoint(point: LandPoint, camera: LandCamera, plan: boolean): LandPoint | undefined {
  const { center, yaw, perspective, offset } = camera;
  const p = rotate(point.x - center.x, point.y - center.y, yaw);
  if (plan) return { x: center.x + p.x, y: center.y + p.y };
  const { ground, norm, down, along } = viewAxes(camera);
  const horizontal = (p.x - p.y) * Math.SQRT1_2 - (offset?.x ?? 0);
  const forward = (p.x + p.y) * Math.SQRT1_2;
  const x = 0.85 * (center.x - center.y), y = 0.425 * (center.x + center.y);
  if (!perspective) return {
    x: x + 0.85 * Math.SQRT2 * horizontal,
    y: y + ground * Math.SQRT2 * forward + norm * (offset?.y ?? 0),
  };
  const depth = perspective.distance - along * forward;
  if (depth <= 0.001) return;
  const factor = perspective.focal / depth;
  return { x: x + horizontal * factor, y: y + (down * forward + (offset?.y ?? 0)) * factor };
}

export function rotationRestCenter(triangles: readonly LandTriangle[], camera: LandCamera, plan: boolean) {
  // The square repeats every quarter-turn. Use one stop for framing, not the live yaw.
  const stop = { ...camera, yaw: 0 };
  const points = corners(islandSquare(triangles)).map(point => projectGuidePoint(point, stop, plan));
  if (!points.every(point => point !== undefined)) return projectGuidePoint(stop.center, stop, plan);
  const xs = points.map(point => point.x), ys = points.map(point => point.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

function rotationEnvelope(radius: number, camera: LandCamera, plan: boolean): (Size & { offset: LandPoint }) | undefined {
  const diameter = 2 * radius;
  const zero = { x: 0, y: 0 };
  if (plan) return { width: diameter, height: diameter, offset: zero };
  const { ground, down, along } = viewAxes(camera);
  if (!camera.perspective) return { width: diameter * 0.85 * Math.SQRT2, height: diameter * ground * Math.SQRT2, offset: zero };
  const { distance, focal } = camera.perspective;
  const nearest = distance - radius * Math.abs(along);
  if (nearest <= 0.001) return;
  // Bound every yaw by projecting the circle traced by a corner. The two
  // horizontal extrema are tangent rays; the vertical extrema are the near and far points.
  const depthProduct = nearest * (distance + radius * Math.abs(along));
  const eyeX = camera.offset?.x ?? 0, eyeY = camera.offset?.y ?? 0;
  const vertical = down * distance + along * eyeY;
  const centerFactor = focal * along * radius ** 2 / (distance * depthProduct);
  return {
    width: diameter * focal * Math.sqrt(depthProduct + (along * eyeX) ** 2) / depthProduct,
    height: diameter * focal * Math.abs(vertical) / depthProduct,
    offset: { x: -eyeX * along * centerFactor, y: vertical * centerFactor },
  };
}

export function rotationFitScale(triangles: readonly LandTriangle[], camera: LandCamera, plan: boolean,
  target: LandPoint | undefined, usable: Size, bufferScale: number, baseScale: number) {
  const envelope = rotationEnvelope(islandSquare(triangles).side * Math.SQRT1_2, camera, plan);
  const pivot = projectGuidePoint(camera.center, camera, plan);
  if (!target || !pivot || !envelope || usable.width <= 0 || usable.height <= 0) return baseScale;
  // Budget both sides of the fixed framing center, not just the envelope's size.
  const width = envelope.width + 2 * Math.abs(pivot.x + envelope.offset.x - target.x);
  const height = envelope.height + 2 * Math.abs(pivot.y + envelope.offset.y - target.y);
  const padding = Math.min(24, usable.width / 4, usable.height / 4);
  return Math.min(baseScale, (usable.width - 2 * padding) / (width * bufferScale),
    (usable.height - 2 * padding) / (height * bufferScale));
}

function cameraPosition(camera: LandCamera, box: Square, plan: boolean): LandPoint {
  if (plan) return camera.center;
  const { down, along } = viewAxes(camera);
  const forward = (camera.perspective?.distance ?? box.side * 1.65) * along - (camera.offset?.y ?? 0) * down;
  const right = camera.offset?.x ?? 0;
  const fromCenter = rotate((forward + right) * Math.SQRT1_2, (forward - right) * Math.SQRT1_2, -camera.yaw);
  return { x: camera.center.x + fromCenter.x, y: camera.center.y + fromCenter.y };
}

export function createCameraRotationGuide(frame: HTMLElement, canvas: HTMLCanvasElement) {
  const overlay = svg('svg', 'camera-rotation-outline');
  overlay.setAttribute('aria-hidden', 'true');
  const square = svg('polygon', 'camera-guide-square');
  const center = svg('circle', 'camera-guide-center');
  center.setAttribute('r', '4');
  overlay.append(square, center);

  const map = svg('svg', 'camera-rotation-map');
  map.setAttribute('role', 'img');
  map.setAttribute('viewBox', '0 0 160 132');
  const title = svg('title', '');
  const backdrop = svg('rect', 'camera-guide-backdrop');
  backdrop.setAttribute('width', '160'); backdrop.setAttribute('height', '132');
  const mapSquare = svg('rect', 'camera-guide-square');
  const line = svg('line', 'camera-guide-ray');
  const eye = svg('circle', 'camera-guide-eye');
  eye.setAttribute('r', '3');
  const target = svg('circle', 'camera-guide-center');
  target.setAttribute('r', '2.5');
  const caption = svg('text', 'camera-guide-caption');
  caption.setAttribute('x', '9'); caption.setAttribute('y', '17');
  map.append(title, backdrop, mapSquare, line, target, eye, caption);
  frame.append(overlay, map);

  let source: readonly LandTriangle[] | undefined;
  let key = '';
  function show(visible: boolean) {
    overlay.style.display = map.style.display = visible ? '' : 'none';
    if (!visible) key = '';
  }
  show(false);
  return { show, draw(triangles: readonly LandTriangle[], camera: LandCamera, plan: boolean, viewport: Frame,
    raster: Raster | undefined, bufferScale: number) {
    if (source !== triangles) { source = triangles; key = ''; }
    if (!triangles.length || !canvas.width || !canvas.height) { show(false); return; }
    show(true);
    const box = islandSquare(triangles);
    const stamp = [camera.yaw, camera.tilt, camera.center.x, camera.center.y, camera.offset?.x, camera.offset?.y,
      camera.perspective?.focal, camera.perspective?.distance, plan, viewport.origin.x, viewport.origin.y,
      raster?.x, raster?.y, raster?.stride, canvas.style.cssText, canvas.width, canvas.height,
      frame.clientWidth, frame.clientHeight].join('/');
    if (stamp === key) return;
    key = stamp;

    const fr = frame.getBoundingClientRect(), cr = canvas.getBoundingClientRect();
    overlay.setAttribute('viewBox', `0 0 ${fr.width} ${fr.height}`);
    const screen = (point: LandPoint) => {
      const p = projectGuidePoint(point, camera, plan);
      if (!p) return;
      const x = ((p.x + viewport.origin.x) * bufferScale - (raster?.x ?? 0)) / (raster?.stride ?? 1);
      const y = ((p.y + viewport.origin.y) * bufferScale - (raster?.y ?? 0)) / (raster?.stride ?? 1);
      return { x: cr.left - fr.left + x * cr.width / canvas.width, y: cr.top - fr.top + y * cr.height / canvas.height };
    };
    const projected = corners(box).map(screen);
    square.style.display = projected.every(Boolean) ? '' : 'none';
    square.setAttribute('points', projected.map(point => point ? `${point.x},${point.y}` : '').join(' '));
    const midpoint = screen(box);
    center.style.display = midpoint ? '' : 'none';
    if (midpoint) {
      center.setAttribute('cx', String(midpoint.x)); center.setAttribute('cy', String(midpoint.y));
    }

    const eyePosition = cameraPosition(camera, box, plan);
    const half = box.side / 2;
    const left = Math.min(box.x - half, eyePosition.x), right = Math.max(box.x + half, eyePosition.x);
    const top = Math.min(box.y - half, eyePosition.y), bottom = Math.max(box.y + half, eyePosition.y);
    const scale = Math.min(136 / (right - left), 94 / (bottom - top));
    const mapX = (x: number) => 80 + (x - (left + right) / 2) * scale;
    const mapY = (y: number) => 75 + (y - (top + bottom) / 2) * scale;
    const side = String(box.side * scale);
    mapSquare.setAttribute('width', side); mapSquare.setAttribute('height', side);
    mapSquare.setAttribute('x', String(mapX(box.x - half))); mapSquare.setAttribute('y', String(mapY(box.y - half)));
    line.setAttribute('x1', String(mapX(eyePosition.x))); line.setAttribute('y1', String(mapY(eyePosition.y)));
    line.setAttribute('x2', String(mapX(box.x))); line.setAttribute('y2', String(mapY(box.y)));
    target.setAttribute('cx', String(mapX(box.x))); target.setAttribute('cy', String(mapY(box.y)));
    eye.setAttribute('cx', String(mapX(eyePosition.x))); eye.setAttribute('cy', String(mapY(eyePosition.y)));
    const label = plan ? 'Camera above island' : camera.perspective ? 'Camera to center' : 'Viewing direction';
    caption.textContent = label;
    title.textContent = `Top-down rotation guide: ${label.toLowerCase()}`;
    map.setAttribute('aria-label', title.textContent);
    map.dataset.squareSide = String(box.side);
  } };
}
