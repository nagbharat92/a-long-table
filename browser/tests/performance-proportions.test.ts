import { describe, expect, it } from 'vitest';
import { adjustProportions, hopProportions, neutralProportions, placePerformanceSprite, sampleProportions,
  travelProportions } from '../src/components/performance-proportions';

describe('performance proportions', () => {
  it('uses the experimental targets and returns to exact neutral', () => {
    expect(travelProportions).toEqual({
      anticipation: { horizontal: 1 / 0.90, vertical: 0.90, preserveArea: true },
      movement: { horizontal: 1 / 1.02, vertical: 1.02, preserveArea: true },
      settle: { horizontal: 1 / 0.85, vertical: 0.85, preserveArea: true },
    });
    expect(hopProportions.movement).toEqual({ horizontal: 0.95, vertical: 1.05, preserveArea: false });
    expect(sampleProportions(hopProportions.anticipation, 0)).toEqual(neutralProportions);
    expect(hopProportions.anticipation).toEqual({ horizontal: 1 / 0.85, vertical: 0.85, preserveArea: true });
    expect(hopProportions.settle).toEqual({ horizontal: 1 / 0.80, vertical: 0.80, preserveArea: true });
    const midpoint = sampleProportions(hopProportions.anticipation, 0.5);
    expect(midpoint.horizontal).toBeCloseTo((1 + 1 / 0.85) / 2);
    expect(midpoint.horizontal * midpoint.vertical).toBeCloseTo(1);
  });

  it.each(['horizontal', 'vertical'] as const)('links %s across the input range without losing reciprocal precision', axis => {
    const linked = { ...neutralProportions, preserveArea: true };
    expect(adjustProportions({ ...linked, preserveArea: false }, axis, 0.75)[axis]).toBe(0.75);
    for (let hundredths = 75; hundredths <= 130; hundredths++) {
      const target = adjustProportions(linked, axis, hundredths / 100);
      expect(target[axis]).toBeCloseTo(Math.max(0.77, hundredths / 100), 12);
      for (const weight of [0, 0.125, 0.5, 1]) {
        const { horizontal, vertical } = sampleProportions(target, weight);
        expect(horizontal).toBeGreaterThanOrEqual(0.75);
        expect(vertical).toBeLessThanOrEqual(1.30);
        expect(horizontal * vertical).toBeCloseTo(1, 13);
      }
    }
  });

  it.each([false, true])('scales in local axes around the ground pivot (mirrored=%s)', mirrored => {
    const anchor = { x: 371.5, y: 502.25 }, pivot = { x: 260, y: 780 };
    const tilt = Math.PI / 6, scale = 0.5;
    const transform = placePerformanceSprite(anchor, pivot, scale, mirrored, tilt, { horizontal: 1.3, vertical: 0.75 });
    expect(transform.project(pivot)).toEqual(anchor);
    const side = transform.project({ x: pivot.x + 100, y: pivot.y });
    const above = transform.project({ x: pivot.x, y: pivot.y - 100 });
    expect(side.x - anchor.x).toBeCloseTo((mirrored ? -65 : 65) * Math.cos(tilt), 12);
    expect(side.y - anchor.y).toBeCloseTo((mirrored ? -65 : 65) * Math.sin(tilt), 12);
    expect(above.x - anchor.x).toBeCloseTo(37.5 * Math.sin(tilt), 12);
    expect(above.y - anchor.y).toBeCloseTo(-37.5 * Math.cos(tilt), 12);
    const sideLocal = transform.unproject(side), aboveLocal = transform.unproject(above);
    expect(sideLocal.x).toBeCloseTo(pivot.x + 100, 12);
    expect(sideLocal.y).toBeCloseTo(pivot.y, 12);
    expect(aboveLocal.x).toBeCloseTo(pivot.x, 12);
    expect(aboveLocal.y).toBeCloseTo(pivot.y - 100, 12);
  });
});
