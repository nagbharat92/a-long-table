import { describe, expect, it } from 'vitest';
import { sampleVelocityStretch, sampleVerticalArc } from '../src/components/performance-ballistics';
import { ease, settlingWeights, type Easing } from '../src/components/performance-easing';
import { neutralProportions } from '../src/components/performance-proportions';

describe('ballistic performance', () => {
  it.each([[0, 1, 0.35], [1, 0, 0.5], [0, 0, 0.5]])('joins both vertical lobes at rest (%s to %s)', (start, end, apex) => {
    const sample = (t: number) => sampleVerticalArc(start, end, 2, apex, t, 'ballistic');
    expect(sample(0)).toMatchObject({ z: start, normalizedSpeed: 1 });
    expect(sample(1)).toMatchObject({ z: end, normalizedSpeed: 1 });
    expect(sample(apex)).toMatchObject({ z: 2, velocity: 0, normalizedSpeed: 0 });
    expect(sample(0).velocity).toBeGreaterThan(sample(apex / 2).velocity);
    expect(sample(1).velocity).toBeLessThan(sample((apex + 1) / 2).velocity);
    for (const sign of [-1, 1]) {
      expect(sample(apex + sign * 1e-6).z).toBeCloseTo(2, 10);
      expect(Math.abs(sample(apex + sign * 1e-6).velocity)).toBeLessThan(1e-4);
    }
    for (const t of [0, 0.12, apex, 0.72, 1]) expect(sample(t).z).toBeCloseTo(sampleVerticalArc(start, end, 2, apex, t, 'legacy').z, 14);
  });

  it('keeps linked velocity stretch reciprocal and returns to neutral at zero speed or strength', () => {
    expect(sampleVelocityStretch(0, 0.14, true)).toEqual(neutralProportions);
    expect(sampleVelocityStretch(1, 0, true)).toEqual(neutralProportions);
    expect(sampleVelocityStretch(0.5, 0.20, true)).toEqual({ horizontal: 1 / 1.10, vertical: 1.10 });
    expect(sampleVelocityStretch(1, 0.20, false)).toEqual({ horizontal: 1, vertical: 1.20 });
  });
});

describe('phase easing', () => {
  it.each(['legacy', 'linear', 'ease-in', 'ease-out', 'ease-in-out'] satisfies Easing[])('has fixed endpoints and one isolated rebound lobe (%s)', easing => {
    expect(ease(easing, 0)).toBe(0);
    expect(ease(easing, 1)).toBe(1);
    expect(settlingWeights(0, easing, 1)).toEqual({ position: 1, visual: 1 });
    expect(settlingWeights(1, easing, 1)).toEqual({ position: 0, visual: 0 });
    let turns = 0, negative = false;
    for (let i = 1; i < 100; i++) {
      const { position, visual } = settlingWeights(i / 100, easing, 1);
      expect(position).toBe(settlingWeights(i / 100, easing, 0).visual);
      if (visual < 0 && !negative) turns++;
      negative = visual < 0;
    }
    expect(turns).toBe(1);
    expect(settlingWeights(0.875, easing, 1).visual).toBe(-0.25);
  });
});
