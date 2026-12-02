import './viewport-camera.css';
import { bindViewportNavigation, constrainCamera, initialViewportCamera, zoomCamera, type CameraBounds, type ViewportCamera } from './viewport-camera';

export function createStudyNavigation(frame: HTMLElement, canvas: HTMLCanvasElement, signal: AbortSignal, draw: () => void) {
  let camera = initialViewportCamera();
  let bounds: CameraBounds = { width: 1, height: 1, contentWidth: 1, contentHeight: 1 };
  frame.style.overflow = 'hidden';
  frame.style.padding = '0';
  frame.setAttribute('aria-label', 'Island viewport. Drag or two-finger scroll to pan; wheel or pinch to zoom. W A S D pan, plus and minus zoom, 0 fits, left and right arrows rotate.');
  function pan(dx: number, dy: number): void {
    camera = constrainCamera({ ...camera, x: camera.x + dx, y: camera.y + dy }, bounds);
    draw();
  }
  function zoom(factor: number, anchor = { x: 0, y: 0 }): void {
    camera = zoomCamera(camera, camera.zoom * factor, anchor, bounds);
    draw();
  }
  function fit(): void { camera = initialViewportCamera(); draw(); }
  bindViewportNavigation(frame, { signal, pan, zoom, fit });
  return {
    pan, zoom, fit,
    get: (): ViewportCamera => ({ ...camera }),
    set(next: ViewportCamera): void { camera = { zoom: next.zoom, x: next.x, y: next.y }; },
    layout(padding = 0, fitSize: { width: number; height: number } = canvas): number {
      const width = fitSize.width + padding * 2, height = fitSize.height + padding * 2;
      const fit = Math.max(0.01, Math.min((frame.clientWidth - 40) / width, (frame.clientHeight - 40) / height));
      bounds = { width: frame.clientWidth, height: frame.clientHeight, contentWidth: width * fit, contentHeight: height * fit };
      camera = constrainCamera(camera, bounds);
      canvas.style.position = 'absolute';
      canvas.style.left = canvas.style.top = '50%';
      canvas.style.margin = '0';
      canvas.style.transform = `translate(-50%, -50%) translate(${camera.x}px, ${camera.y}px)`;
      canvas.dataset.panX = String(camera.x);
      canvas.dataset.panY = String(camera.y);
      return fit * camera.zoom;
    },
  };
}
