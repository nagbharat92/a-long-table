import { describe, expect, it } from 'vitest';
import { constrainCamera, initialViewportCamera, zoomCamera } from '../src/pilot/viewport-camera';

const bounds = { width: 1000, height: 600, contentWidth: 800, contentHeight: 500 };

describe('viewport camera', () => {
  it('starts centered at Fit and clamps magnification relative to Fit', () => {
    expect(initialViewportCamera()).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(constrainCamera({ zoom: 0.1, x: 400, y: -200 }, bounds)).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(zoomCamera(initialViewportCamera(), 99, { x: 0, y: 0 }, bounds).zoom).toBe(6);
  });

  it('lets a lab opt into an overview below Fit without moving the center', () => {
    const overview = { ...bounds, minZoom: .35 };
    expect(zoomCamera(initialViewportCamera(), .8, { x: 120, y: 80 }, overview)).toEqual({ zoom: .8, x: 0, y: 0 });
    expect(constrainCamera({ zoom: .1, x: 400, y: -200 }, overview)).toEqual({ zoom: .35, x: 0, y: 0 });
  });

  it('preserves the world point underneath the zoom anchor in both directions', () => {
    const start = { zoom: 2, x: 40, y: -20 };
    const anchor = { x: 120, y: 80 };
    const closer = zoomCamera(start, 3, anchor, bounds);
    expect((anchor.x - closer.x) / closer.zoom).toBe((anchor.x - start.x) / start.zoom);
    expect((anchor.y - closer.y) / closer.zoom).toBe((anchor.y - start.y) / start.zoom);
    expect(zoomCamera(closer, 2, anchor, bounds)).toEqual(start);
  });

  it('bounds panning and gradually recenters near minimum without a Fit snap', () => {
    const far = constrainCamera({ zoom: 2, x: 99999, y: -99999 }, bounds);
    expect(far.x).toBeLessThan(1300);
    expect(far.y).toBeGreaterThan(-800);
    const near = constrainCamera({ zoom: 1.01, x: far.x, y: far.y }, bounds);
    expect(near.x).toBeGreaterThan(0);
    expect(near.x).toBeLessThan(far.x / 20);
    expect(constrainCamera({ ...near, zoom: 1 }, bounds)).toEqual(initialViewportCamera());
  });
});
