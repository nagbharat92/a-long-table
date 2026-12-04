import { describe, expect, it } from 'vitest';
import { getHex } from '../src/gameplay/board';
import { islandFacingTarget, mirrorToward } from '../src/gameplay/facing';
import { gameplayView } from '../src/gameplay/scene';

describe('island centerline facing', () => {
  it('aims at the nearest point on the centerline without changing depth or height', () => {
    expect(islandFacingTarget({ x: 2, y: 7, z: 0.5 }, 12)).toEqual({ x: 12, y: 7, z: 0.5 });
  });

  it('mirrors guards and landed Warriors on opposite sides, reversing with the camera', () => {
    const opening = gameplayView(1440, 960, 0);
    const reversed = gameplayView(1440, 960, Math.PI);
    const westGuard = getHex('2,7')!, eastGuard = getHex('11,7')!, eastBeach = getHex('12,7')!;
    expect([westGuard, eastGuard, eastBeach].map(hex => opening.facesInland(hex))).toEqual([false, true, true]);
    expect([westGuard, eastGuard, eastBeach].map(hex => reversed.facesInland(hex))).toEqual([true, false, false]);
    expect(opening.facesInland(westGuard, 'left')).toBe(true);
  });

  it('keeps the authored pose on the line and when facing directly into or away from the view', () => {
    const anchor = { x: 2, y: 7, z: 0.5 };
    const target = islandFacingTarget(anchor, 12);
    expect(mirrorToward(anchor, anchor, point => point)).toBe(false);
    expect(mirrorToward(anchor, target, point => ({ x: point.y }), 'left')).toBe(false);
  });
});
