import { expect, test } from 'vitest';
import { gameplayCamera } from '../src/gameplay/camera';

test('docking eases from the live cruise frame even when new bounds require a large adjustment', () => {
  const camera = gameplayCamera();
  const neutral = { x: 0, y: 0, scale: 1 };
  const route = [{ x: -40, y: -40 }, { x: 40, y: 40 }];
  const arrival = [...route, { x: 160, y: 60 }];
  camera.frame(neutral, route, undefined, 200, 200, 0, false);
  const cruise = camera.frame(neutral, route, undefined, 200, 200, 16, false, false, true);
  const docked = camera.frame(neutral, arrival, { x: 90, y: 20 }, 200, 200, 16, false);
  expect(docked).toEqual(cruise);
  const next = camera.frame(neutral, arrival, { x: 90, y: 20 }, 200, 200, 32, false);
  expect(next.x - docked.x).toBeGreaterThan(0);
  expect(next.x - docked.x).toBeLessThan(4);
  expect(Math.abs(next.scale - docked.scale)).toBeLessThan(.02);
});
