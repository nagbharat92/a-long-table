import { describe, expect, it } from 'vitest';
import type { PerformanceRoot } from '../src/components/performance-displacement';
import { hopProportions, neutralProportions, relaxedHopProportions } from '../src/components/performance-proportions';
import { defaultPerformanceEasing } from '../src/components/performance-easing';
import { createTileHop, defaultCrossHopPreset, defaultDescendHopPreset, defaultHopPreset,
  type HopPreset } from '../src/components/tile-hop-performance';

const low = Object.freeze({ x: -1.5, y: 3, z: -0.25 });
const high = Object.freeze({ x: 0.5, y: 2, z: 0.75 });
const edge = 0.43;
const zeroDisplacement = { ...defaultHopPreset, ...defaultPerformanceEasing, pullbackDistance: 0, slideDistance: 0 };
const timingFixture = { ...zeroDisplacement, verticalMotion: 'legacy', airborneDeformation: 'constant',
  preparationMs: 80, anticipationMs: 120, anticipationTilt: 15, airborneMs: 300, height: 0.45 } as const;

function assertEnvelope(hop: ReturnType<typeof createTileHop>, boundary: number, reach: number) {
  const top = Math.max(hop.point(0).z, hop.point(1).z);
  const distance = Math.hypot(high.x - low.x, high.y - low.y);
  const enter = boundary - reach / distance, exit = boundary + reach / distance;
  const forward = hop.point(1).x > hop.point(0).x;
  const from = forward ? low.x : high.x, to = forward ? high.x : low.x;
  for (let i = 0; i <= 20; i++) {
    const along = enter + (exit - enter) * i / 20;
    let a = 0, b = 1;
    for (let n = 0; n < 48; n++) {
      const t = (a + b) / 2;
      const { x } = hop.point(t);
      if ((x - from) / (to - from) < along) a = t;
      else b = t;
    }
    expect(hop.point((a + b) / 2).z - top + 1e-10).toBeGreaterThanOrEqual(0.05);
  }
}

describe('tile hop performance', () => {
  it.each([1, -1])('crosses one lower water tile at level land anchors in direction %s', direction => {
    const source = { x: -2 * direction, y: 0.25, z: 0 }, destination = { ...source, x: -source.x };
    const gap = { entry: 0.25, exit: 0.75, z: -0.5 };
    const hop = createTileHop(defaultCrossHopPreset, source, destination, direction, gap);
    expect(hop).toMatchObject({ durationMs: 730, landingMs: 550, adjusted: false, height: 1.5, apex: 0.5 });
    expect(hop.sample(99)).toMatchObject({ stage: 'preparation', root: source, pose: 'idle' });
    expect(hop.sample(175)).toMatchObject({ stage: 'anticipation',
      root: { ...source, x: source.x - 0.075 * direction }, tilt: -7.5 * direction });
    expect(hop.sample(250)).toMatchObject({ stage: 'airborne', root: hop.point(0), pose: 'running', clearance: 0 });
    expect(hop.sample(290).groundZ).toBe(0);
    expect(hop.sample(400)).toMatchObject({ root: { y: source.y, z: 1.5 }, tilt: 10 * direction,
      groundZ: -0.5, clearance: 2 });
    expect(hop.sample(400).root.x).toBeCloseTo(-0.05 * direction, 12);
    expect(hop.sample(520).groundZ).toBe(0);
    expect(hop.sample(550)).toMatchObject({ stage: 'settle', pose: 'idle',
      root: destination, tilt: 15 * direction });
    expect(hop.sample(600).tilt).toBe(15 * direction / 4);
    expect(hop.sample(650)).toMatchObject({ stage: 'recovery', tilt: 0, clearance: 0 });
    expect(hop.sample(730)).toMatchObject({ stage: 'complete', root: destination, tilt: 0 });
  });

  it('uses the calibrated ascending and descending defaults', () => {
    expect(defaultHopPreset).toEqual({
      ...defaultPerformanceEasing, verticalMotion: 'ballistic', airborneDeformation: 'velocity',
      anticipationEasing: 'ease-out', movementEasing: 'ease-out', settlingEasing: 'ease-out',
      launchStretch: 0.15, descentStretch: 0.15, preserveAirborneArea: true,
      proportions: hopProportions,
      preparationMs: 100, anticipationMs: 100, anticipationTilt: 5, airborneMs: 280, height: 0.6,
      ascendApex: 0.35, descendApex: 0.5, airborneTilt: 10, pose: 'running',
      blurEnabled: true, blurIntensity: 0.20, landingTilt: 15, settleMs: 100, recoveryMs: 80,
      pullbackDistance: 0.10, slideDistance: 0,
    });
    expect(defaultDescendHopPreset).toEqual({
      ...defaultHopPreset, proportions: relaxedHopProportions, anticipationMs: 50, pullbackDistance: 0.05,
      airborneMs: 240, airborneTilt: 5, movementEasing: 'ease-in',
    });
    expect(createTileHop(defaultHopPreset, low, high, 1, edge))
      .toMatchObject({ durationMs: 660, landingMs: 480, height: 0.6, apex: 0.35 });
    expect(createTileHop(defaultDescendHopPreset, high, low, -1, 1 - edge))
      .toMatchObject({ durationMs: 570, landingMs: 390, height: 0.6, apex: 0.5 });
  });

  it.each([
    ['Ascend', defaultHopPreset, low, high, edge, 0.35],
    ['Descend', defaultDescendHopPreset, high, low, 1 - edge, 0.50],
    ['Cross', defaultCrossHopPreset, low, { ...high, z: low.z }, { entry: 0.25, exit: 0.75, z: low.z - 0.5 }, 0.50],
  ] as const)('ends %s flight on the anchor without a slide', (_name, preset, from, to, boundary, apex) => {
    const hop = createTileHop(preset, from, to, Math.sign(to.x - from.x), boundary);
    expect(hop.apex).toBe(apex);
    expect(hop.point(1)).toEqual(to);
    const before = hop.sample(hop.landingMs - 0.001);
    expect(before.stage).toBe('airborne');
    expect(Math.hypot(before.root.x - to.x, before.root.y - to.y, before.root.z - to.z)).toBeLessThan(1e-4);
    expect(hop.sample(hop.landingMs)).toMatchObject({ stage: 'settle', root: to, clearance: 0 });
    expect(hop.sample(hop.landingMs + 50).root).toEqual(to);
    expect(hop.sample(hop.durationMs)).toMatchObject({ stage: 'complete', root: to, proportions: neutralProportions });
  });

  it.each([true, false])('joins the displaced hop poses continuously and lands above the bank (ascending=%s)', ascending => {
    const from = ascending ? low : high, to = ascending ? high : low;
    const boundary = ascending ? edge : 1 - edge;
    const preset = { ...(ascending ? defaultHopPreset : defaultDescendHopPreset), pullbackDistance: 0.30, slideDistance: 0.40 };
    const hop = createTileHop(preset, from, to, ascending ? 1 : -1, boundary);
    const launch = preset.preparationMs + preset.anticipationMs;
    const takeoff = hop.point(0), touchdown = hop.point(1);
    const distance = (a: PerformanceRoot, b: PerformanceRoot) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    expect(distance(takeoff, from)).toBeCloseTo(0.30, 12);
    expect(distance(touchdown, to)).toBeCloseTo(0.40, 12);
    expect(hop.sample(launch).root).toEqual(takeoff);
    expect(distance(hop.sample(launch - 0.001).root, takeoff)).toBeLessThan(1e-8);
    expect(distance(hop.sample(hop.landingMs - 0.001).root, touchdown)).toBeLessThan(0.0001);
    expect(hop.sample(hop.landingMs)).toMatchObject({ stage: 'settle', root: touchdown, groundZ: to.z, clearance: 0 });
    expect(distance(hop.sample(hop.landingMs + preset.settleMs / 2).root, to)).toBeCloseTo(0.10, 12);
    for (let time = hop.landingMs; time < hop.durationMs; time++) expect(hop.sample(time).root.z).toBe(to.z);
    expect(hop.sample(hop.durationMs)).toMatchObject({ root: to, tilt: 0 });
    assertEnvelope(hop, boundary, 0.16);
  });

  it('switches on exact phase boundaries for an authored preset', () => {
    const hop = createTileHop(timingFixture, low, high, 1, edge);
    expect(hop).toMatchObject({ durationMs: 680, landingMs: 500, adjusted: false, height: 0.45, apex: 0.35 });
    const planted = { root: low, pose: 'idle', tilt: 0, mirrored: false, blur: 0, groundZ: low.z, clearance: 0, progress: 0,
      proportions: neutralProportions };
    expect(hop.sample(-1)).toEqual({ ...planted, stage: 'ready' });
    expect(hop.sample(0)).toEqual({ ...planted, stage: 'preparation' });
    expect(hop.sample(79.999)).toEqual({ ...planted, stage: 'preparation' });
    expect(hop.sample(80)).toEqual({ ...planted, stage: 'anticipation' });
    const horizontal = 1 + (1 / 0.85 - 1) * 0.5;
    expect(hop.sample(140)).toEqual({ ...planted, stage: 'anticipation', tilt: -7.5,
      proportions: { horizontal, vertical: 1 / horizontal } });
    expect(hop.sample(200)).toEqual({ ...planted, stage: 'airborne', pose: 'running', tilt: -15,
      proportions: { horizontal: 0.95, vertical: 1.05 } });
    expect(hop.sample(499.999)).toMatchObject({ stage: 'airborne', pose: 'running', tilt: 10, blur: 0.2 });
    expect(hop.sample(500)).toEqual({ ...planted, stage: 'settle', root: high, groundZ: high.z, progress: 1, tilt: 15,
      proportions: { horizontal: 1 / 0.80, vertical: 0.80 } });
    expect(hop.sample(600)).toEqual({ ...planted, stage: 'recovery', root: high, groundZ: high.z, progress: 1 });
    expect(hop.sample(680)).toEqual({ ...planted, stage: 'complete', root: high, groundZ: high.z, progress: 1 });
    expect(hop.sample(Infinity)).toEqual(hop.sample(680));
  });

  it.each([true, false])('keeps XY monotone, one smooth peak, and terrain clearance when ascending=%s', ascending => {
    const from = ascending ? low : high, to = ascending ? high : low;
    const boundary = ascending ? edge : 1 - edge;
    const hop = createTileHop(timingFixture, from, to, ascending ? 1 : -1, boundary);
    expect(hop.point(0)).toEqual(from);
    expect(hop.point(1)).toEqual(to);
    const peak = hop.point(hop.apex);
    expect(peak.z).toBeCloseTo(high.z + hop.height, 12);
    expect(hop.apex).toBe(ascending ? 0.35 : 0.5);
    for (const sign of [-1, 1]) {
      expect(Math.abs((peak.z - hop.point(hop.apex + sign * 1e-5).z) / 1e-5)).toBeLessThan(0.001);
    }
    let previous = -1;
    for (let ms = 200; ms < 500; ms++) {
      const sample = hop.sample(ms), t = (ms - 200) / 300;
      expect(sample.root).toEqual(hop.point(t));
      expect(sample.progress).toBeGreaterThan(previous);
      expect(sample.progress).toBeCloseTo((sample.root.x - from.x) / (to.x - from.x), 12);
      expect(sample.progress).toBeCloseTo((sample.root.y - from.y) / (to.y - from.y), 12);
      expect(sample.groundZ).toBe(sample.progress < boundary ? from.z : to.z);
      expect(sample.clearance).toBe(sample.root.z - sample.groundZ);
      expect(sample.clearance).toBeGreaterThanOrEqual(0);
      if (ms > 200 && t < hop.apex) expect(sample.root.z).toBeGreaterThan(hop.sample(ms - 1).root.z);
      if (t - 1 / 300 > hop.apex) expect(sample.root.z).toBeLessThan(hop.sample(ms - 1).root.z);
      previous = sample.progress;
    }
    expect(hop.sample(275).progress).toBeLessThan(0.25); // Flight time and horizontal progress are different.
    assertEnvelope(hop, boundary, 0.16);
  });

  it.each([true, false])('retimes an unsafe authored apex before adding height when ascending=%s', ascending => {
    const preset = { ...zeroDisplacement, verticalMotion: 'legacy', ascendApex: 0.85, descendApex: 0.15, height: 0.11 } as const;
    const boundary = ascending ? 0.21 : 0.79;
    const hop = createTileHop(preset, ascending ? low : high, ascending ? high : low, 1, boundary);
    expect(hop.adjusted).toBe(true);
    expect(hop.height).toBeCloseTo(preset.height, 12);
    if (ascending) expect(hop.apex).toBeLessThan(preset.ascendApex);
    else expect(hop.apex).toBeGreaterThan(preset.descendApex);
    assertEnvelope(hop, boundary, 0.16);
  });

  it.each([true, false])('keeps ballistic Z independent of horizontal easing while clearing the step (ascending=%s)', ascending => {
    const preset = { ...zeroDisplacement, ascendApex: 0.85, descendApex: 0.15, height: 0.11 };
    const from = ascending ? low : high, to = ascending ? high : low, boundary = ascending ? 0.21 : 0.79;
    const legacy = createTileHop(preset, from, to, 1, boundary);
    const eased = createTileHop({ ...preset, movementEasing: ascending ? 'ease-out' : 'ease-in' }, from, to, 1, boundary);
    expect(eased.horizontalLimited).toBe(true);
    expect(eased.apex).toBe(ascending ? 0.85 : 0.15);
    expect(eased.height).toBeGreaterThan(preset.height);
    for (let i = 0; i <= 100; i++) expect(eased.point(i / 100).z).toBe(legacy.point(i / 100).z);
    assertEnvelope(eased, boundary, 0.16);
  });

  it('uses independent launch and descent stretch without changing the hop arc', () => {
    const preset = { ...defaultHopPreset, launchStretch: 0.30, descentStretch: 0.20 };
    const hop = createTileHop(preset, low, high, 1, edge);
    const constant = createTileHop({ ...preset, airborneDeformation: 'constant' }, low, high, 1, edge);
    const takeoff = preset.preparationMs + preset.anticipationMs, apex = takeoff + preset.airborneMs * hop.apex;
    expect(hop.sample(takeoff).proportions).toEqual({ horizontal: 1 / 1.3, vertical: 1.3 });
    expect(hop.sample(apex).proportions).toEqual(neutralProportions);
    expect(hop.sample(hop.landingMs - 1).proportions.vertical).toBeGreaterThan(1.19);
    expect(hop.sample(hop.landingMs).proportions).toEqual({ horizontal: 1 / 0.80, vertical: 0.80 });
    expect(hop.sample(hop.durationMs).proportions).toEqual(neutralProportions);
    for (const ms of [takeoff, apex, hop.landingMs, hop.durationMs]) expect(hop.sample(ms).root).toEqual(constant.sample(ms).root);
  });

  it.each([true, false])('raises a zero-height arc to clear a wide envelope and tall step when ascending=%s', ascending => {
    const tall = { ...high, z: 2.75 };
    const preset = { ...zeroDisplacement, height: 0 };
    const hop = createTileHop(preset, ascending ? low : tall, ascending ? tall : low, 1, 0.5, 1.08);
    expect(hop.adjusted).toBe(true);
    expect(hop.height).toBeGreaterThan(0.05);
    expect(hop.point(hop.apex).z).toBeCloseTo(tall.z + hop.height, 12);
    assertEnvelope(hop, 0.5, 1.08);
  });

  it('mirrors tilt in screen space without changing the route, and settles only once from full tilt', () => {
    const right = createTileHop(timingFixture, low, high, 10, edge);
    const left = createTileHop(timingFixture, low, high, -10, edge);
    const centered = createTileHop(timingFixture, low, high, 0, edge);
    for (const ms of [0, 140, 200, 201, 275, 499, 500, 525, 550, 599, 600, 650, 680]) {
      const sample = right.sample(ms);
      expect(left.sample(ms)).toEqual({ ...sample, tilt: -sample.tilt || 0, mirrored: true });
      expect(centered.sample(ms)).toEqual({ ...sample, tilt: 0 });
    }
    expect(right.sample(500).tilt).toBe(15);
    for (let ms = 501; ms < 600; ms++) {
      const sample = right.sample(ms);
      expect(sample).toMatchObject({ stage: 'settle', root: high, pose: 'idle', blur: 0, clearance: 0 });
      expect(sample.tilt).toBeGreaterThan(0);
      expect(sample.tilt).toBeLessThan(right.sample(ms - 1).tilt);
    }
  });

  it('honors the airborne pose and only blurs during moving flight', () => {
    const make = (patch: Partial<HopPreset> = {}, to: { x: number; y: number; z: number } = high) =>
      createTileHop({ ...timingFixture, ...patch }, low, to, 1, edge);
    expect(make({ pose: 'walking' }).sample(300)).toMatchObject({ pose: 'walking', blur: 0.2 });
    expect(make({ pose: 'idle', blurIntensity: 2 }).sample(300)).toMatchObject({ pose: 'idle', blur: 1 });
    expect(make({ blurEnabled: false }).sample(300).blur).toBe(0);
    expect(make({ blurIntensity: -1 }).sample(300).blur).toBe(0);
    expect(make({ blurIntensity: NaN }).sample(300).blur).toBe(0);
    expect(make({}, low).sample(300).blur).toBe(0);
    for (const ms of [0, 199, 200, 500, 599, 600, 680]) expect(make().sample(ms).blur).toBe(0);
  });

  it('skips zero or invalid beats and still samples a preview arc', () => {
    const timing = { ...defaultHopPreset, preparationMs: -1, anticipationMs: NaN, airborneMs: 0, settleMs: Infinity, recoveryMs: 0 };
    const hop = createTileHop(timing, low, high, 1, edge);
    expect(hop).toMatchObject({ durationMs: 0, landingMs: 0 });
    expect(hop.sample(NaN)).toMatchObject({ stage: 'ready', root: low, tilt: 0 });
    expect(hop.sample(0)).toMatchObject({ stage: 'complete', root: high, tilt: 0, blur: 0 });
    expect(hop.point(0.5).z).toBeGreaterThan(high.z);
    for (const f of [-Infinity, -1, NaN]) expect(hop.point(f)).toEqual(low);
    for (const f of [2, Infinity]) expect(hop.point(f)).toEqual(high);
    const justLand = createTileHop({ ...timing, settleMs: 50, recoveryMs: 20 }, low, high, 1, edge);
    expect(justLand.sample(0)).toMatchObject({ stage: 'settle', root: high, tilt: 15 });
    expect(justLand.sample(50)).toMatchObject({ stage: 'recovery', root: high, tilt: 0 });
    const justFly = createTileHop({ ...timing, airborneMs: 50, recoveryMs: 20 }, low, high, 1, edge);
    expect(justFly.sample(0)).toMatchObject({ stage: 'airborne', root: low, tilt: 0 });
    expect(justFly.sample(50)).toMatchObject({ stage: 'recovery', root: high, tilt: 0 });
  });

  it('corrects malformed arc settings and reports clipping an impossible foot envelope', () => {
    const narrow = createTileHop(zeroDisplacement, low, high, 1, 0.03);
    expect(narrow.adjusted).toBe(true);
    expect(narrow.point(0)).toEqual(low);
    expect(narrow.point(1)).toEqual(high);
    for (let ms = 200; ms < 500; ms++) expect(narrow.sample(ms).clearance).toBeGreaterThanOrEqual(0);

    const invalid = createTileHop({ ...zeroDisplacement, height: -1, ascendApex: NaN, airborneTilt: Infinity,
      landingTilt: -1, anticipationTilt: -1 }, low, high, Infinity, NaN, -1);
    expect(invalid.adjusted).toBe(true);
    expect(invalid.apex).toBeGreaterThan(0);
    expect(invalid.apex).toBeLessThan(1);
    expect(invalid.sample(370)).toMatchObject({ groundZ: high.z, mirrored: false, tilt: 0 });
    assertEnvelope(invalid, 0.5, 0);
    expect(() => createTileHop(defaultHopPreset, { ...low, x: NaN }, high, 1, edge)).toThrow(RangeError);
  });

  it('clears a flat tile seam with an extreme authored apex and zero height', () => {
    const level = { ...high, z: low.z };
    const hop = createTileHop({ ...defaultHopPreset, movementEasing: 'legacy', ascendApex: 1, height: 0 }, low, level, 1, 0.67);
    expect(hop.adjusted).toBe(true);
    expect(hop.apex).toBeGreaterThan(0);
    expect(hop.apex).toBeLessThan(1);
    expect(hop.sample(300).groundZ).toBe(low.z);
    expect(hop.sample(490).groundZ).toBe(low.z);
    assertEnvelope(hop, 0.67, 0.16);
  });

  it('can sample in place and snapshots its inputs for deterministic seeking', () => {
    const from = { ...low }, to = { ...high }, preset = { ...defaultHopPreset };
    const hop = createTileHop(preset, from, to, -1, edge);
    const times = [-1, 0, 100, 240, 475, 500, 555, 600, 680];
    const initial = times.map(hop.sample);
    from.x++;
    to.z++;
    preset.pose = 'walking';
    hop.point(0).y++;
    hop.sample(680).root.z++;
    expect(times.slice().reverse().map(hop.sample).reverse()).toEqual(initial);
    const inplace = createTileHop({ ...defaultHopPreset, height: 0 }, low, low, 0, 0.5);
    expect(inplace.sample(350)).toMatchObject({ stage: 'airborne', root: low, clearance: 0, blur: 0 });
    expect(inplace.adjusted).toBe(false);
  });
});
