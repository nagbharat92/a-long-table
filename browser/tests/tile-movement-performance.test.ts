import { describe, expect, it } from 'vitest';
import {
  adaptiveTravelTiming, defaultMovementPreset, movementArrival, movementDuration, movementTimeline,
  samplePathMovement, sampleTileMovement, type MovementPath, type MovementPreset,
} from '../src/components/tile-movement-performance';
import { performancePaths } from '../src/character-registration/performance-paths';
import { neutralProportions, travelProportions } from '../src/components/performance-proportions';
import { defaultPerformanceEasing } from '../src/components/performance-easing';

const source = Object.freeze({ x: -1.5, y: 3, z: 2 });
const destination = Object.freeze({ x: 2.5, y: 1, z: 2 });
const zeroDisplacement = { ...defaultMovementPreset, ...defaultPerformanceEasing, pullbackDistance: 0, slideDistance: 0 };
const timingFixture: MovementPreset = {
  ...zeroDisplacement,
  anticipationMs: 60,
  anticipationTilt: 6,
  travelMs: 160,
  blurIntensity: 0.20,
  followThroughTilt: 5,
  settleMs: 80,
};

function sample(elapsedMs: number, projectedHorizontal = 10, preset = timingFixture) {
  return sampleTileMovement(preset, elapsedMs, source, destination, projectedHorizontal);
}

describe('tile movement performance', () => {
  it('defaults to Adaptive at 0.80 with a 250 ms base tile duration', () => {
    expect(adaptiveTravelTiming).toEqual({ model: 'adaptive', compression: 0.8 });
    expect(defaultMovementPreset.travelMs).toBe(250);
    expect(Math.round(movementTimeline(defaultMovementPreset, 5, adaptiveTravelTiming).travelMs)).toBe(906);
  });

  it.each([[1, 250], [2, 420], [3, 570], [4, 707], [5, 836], [6, 958]])(
    'matches the 0.75 adaptive travel calibration for %i tiles', (tiles, expected) => {
      const linear = movementTimeline(defaultMovementPreset, tiles);
      const adaptive = movementTimeline(defaultMovementPreset, tiles, { model: 'adaptive', compression: 0.75 });
      expect(linear.travelMs).toBe(250 * tiles);
      expect(Math.round(adaptive.travelMs)).toBe(expected);
      expect(adaptive.anticipationMs).toBe(100);
      expect(adaptive.durationMs - adaptive.arrivalMs).toBe(100);
      expect(movementTimeline(defaultMovementPreset, tiles, { model: 'adaptive', compression: 1 })).toEqual(linear);
    },
  );

  it('uses the same single-tile samples in Adaptive and Linear', () => {
    const path: MovementPath = { start: source, edges: [{ end: destination, projectedHorizontal: 10 }] };
    const adaptive = movementTimeline(defaultMovementPreset, 1, adaptiveTravelTiming);
    for (let ms = -1; ms <= 450; ms++) {
      expect(samplePathMovement(defaultMovementPreset, ms, path, adaptive))
        .toEqual(samplePathMovement(defaultMovementPreset, ms, path));
    }
  });

  it('samples the correct segment after arbitrary time jumps, including across turns', () => {
    const start = { x: 0, y: 0, z: 0 };
    const turn: MovementPath = { start, edges: [
      { end: { x: 2, y: 0, z: 0 }, projectedHorizontal: 1 },
      { end: { x: 2, y: 2, z: 0 }, projectedHorizontal: -1 },
      { end: { x: 4, y: 2, z: 0 }, projectedHorizontal: 1 },
    ] };
    const timeline = movementTimeline(defaultMovementPreset, turn.edges.length, adaptiveTravelTiming);
    const at = (fraction: number) => samplePathMovement(defaultMovementPreset,
      timeline.anticipationMs + timeline.travelMs * fraction, turn, timeline);
    expect(at(0.2)).toMatchObject({ segment: 0, mirrored: false, root: { y: 0, z: 0 } });
    expect(at(0.8)).toMatchObject({ segment: 2, mirrored: false, root: { y: 2, z: 0 } });
    expect(at(0.5)).toMatchObject({ segment: 1, mirrored: true, root: { x: 2, z: 0 } });
    expect(at(0.5).root.y).toBeCloseTo(1);
    expect(at(1)).toMatchObject({ stage: 'settle', pose: 'idle', tilt: 10, blur: 0, root: { x: 4, y: 2, z: 0 } });
  });

  it('keeps every sample on the original single-tile curve', () => {
    for (let ms = -1; ms <= 450; ms++) {
      const { stage, root, blur } = sampleTileMovement(zeroDisplacement, ms, source, destination, 10);
      if (ms < 100 || ms >= 350) continue;
      const t = (ms - 100) / 250;
      const distance = t + 0.35 * (t * t * (3 - 2 * t) - t);
      expect(stage).toBe('travel');
      expect(root).toEqual({ x: source.x + (destination.x - source.x) * distance,
        y: source.y + (destination.y - source.y) * distance, z: source.z });
      expect(blur).toBe(ms === 100 ? 0 : 0.30);
    }
  });

  it.each(Object.values(performancePaths))('keeps $label contiguous and follows its edges without extra beats', ({ tiles, size }) => {
    const min = -Math.floor(size / 2);
    const anchors = tiles.map(({ i, j }) => ({ x: i * 2, y: j * 2, z: 0 }));
    for (const { i, j } of tiles) {
      expect(i >= min && i < min + size && j >= min && j < min + size).toBe(true);
    }
    const first = anchors[0];
    const edge = (end: typeof first, i: number) => {
      const dx = end.x - anchors[i].x, dy = end.y - anchors[i].y;
      expect(Math.abs(dx) + Math.abs(dy)).toBe(2);
      return { end, projectedHorizontal: dx - dy };
    };
    const path: MovementPath = { start: first, edges: [edge(anchors[1], 0), ...anchors.slice(2).map((end, i) => edge(end, i + 1))] };
    const arrival = movementArrival(defaultMovementPreset, path.edges.length);
    expect(arrival).toBe(100 + (tiles.length - 1) * 250);
    expect(movementDuration(defaultMovementPreset, path.edges.length)).toBe(arrival + 100);
    const seen = new Set<number>();
    for (let time = 100; time < arrival; time++) {
      const move = samplePathMovement(zeroDisplacement, time, path);
      seen.add(move.segment);
      const from = anchors[move.segment], to = anchors[move.segment + 1];
      expect(move).toMatchObject({ stage: 'travel', pose: 'walking', tilt: 0, root: { z: 0 },
        mirrored: path.edges[move.segment].projectedHorizontal < 0 });
      expect(move.root.x).toBeCloseTo(from.x + (to.x - from.x) * move.segmentProgress);
      expect(move.root.y).toBeCloseTo(from.y + (to.y - from.y) * move.segmentProgress);
    }
    expect(seen.size).toBe(path.edges.length);
    const last = path.edges.at(-1)!;
    expect(samplePathMovement(zeroDisplacement, arrival, path)).toMatchObject({
      stage: 'settle', pose: 'idle', root: last.end, blur: 0, tilt: Math.sign(last.projectedHorizontal) * 10,
    });
  });

  it('maintains speed through a sharp corner and flips at the common anchor', () => {
    const path: MovementPath = { start: { x: 0, y: 0, z: 0 }, edges: [
      { end: { x: 2, y: 0, z: 0 }, projectedHorizontal: 2 },
      { end: { x: 2, y: 2, z: 0 }, projectedHorizontal: -2 },
    ] };
    const before = samplePathMovement(defaultMovementPreset, 349, path);
    const corner = samplePathMovement(defaultMovementPreset, 350, path);
    const after = samplePathMovement(defaultMovementPreset, 351, path);
    expect(corner).toMatchObject({ segment: 1, segmentProgress: 0, mirrored: true, root: { x: 2, y: 0, z: 0 } });
    expect(before).toMatchObject({ segment: 0, mirrored: false, blur: 0.30 });
    expect(after).toMatchObject({ segment: 1, mirrored: true, blur: 0.30 });
    expect(2 - before.root.x).toBeCloseTo(after.root.y, 12);
  });

  it('uses the calibrated 450 ms walking preset by default', () => {
    expect(defaultMovementPreset).toEqual({
      ...defaultPerformanceEasing,
      anticipationEasing: 'ease-out', movementEasing: 'ease-in-out', settlingEasing: 'ease-out',
      proportions: travelProportions,
      anticipationMs: 100, anticipationTilt: 10, travelMs: 250, travelPose: 'walking',
      blurEnabled: true, blurIntensity: 0.30, followThroughTilt: 10, settleMs: 100, pullbackDistance: 0.05, slideDistance: 0,
    });

    expect(movementDuration(defaultMovementPreset)).toBe(450);
    expect(sample(350, 10, defaultMovementPreset)).toMatchObject({ pose: 'idle', tilt: 10, blur: 0 });
  });

  it('approaches the destination continuously and stays there with the default zero slide', () => {
    const preset = defaultMovementPreset;
    for (const [from, to] of [[source, destination], [destination, source]]) {
      const at = (ms: number) => sampleTileMovement(preset, ms, from, to, Math.sign(to.x - from.x));
      const before = at(349.99);
      expect(before.stage).toBe('travel');
      expect(Math.hypot(before.root.x - to.x, before.root.y - to.y)).toBeLessThan(1e-6);
      expect(at(350)).toMatchObject({ stage: 'settle', root: to });
      expect(at(400).root).toEqual(to);
      expect(at(450)).toMatchObject({ stage: 'complete', root: to, proportions: neutralProportions });
    }
  });

  it('eases travel phases independently and rebounds the pose without changing the slide', () => {
    const preset: MovementPreset = { ...defaultMovementPreset,
      anticipationEasing: 'ease-in', movementEasing: 'linear', settlingEasing: 'linear', reboundStrength: 1 };
    const noRebound = { ...preset, reboundStrength: 0 };
    expect(sample(50, 1, preset).tilt).toBe(-2.5);
    expect(sample(350, 1, preset).tilt).toBe(10);
    expect(sample(437.5, 1, preset).tilt).toBe(-2.5);
    expect(sample(437.5, 1, preset).proportions.horizontal).toBeLessThan(1);
    for (let t = 350; t <= 450; t++) expect(sample(t, 1, preset).root).toEqual(sample(t, 1, noRebound).root);
    expect(sample(450, 1, preset)).toMatchObject({ root: destination, tilt: 0, proportions: neutralProportions });
  });

  it.each([false, true])('uses the first and last world headings, without drift or a pose-switch jump (reverse=%s)', reverse => {
    const anchors = [{ x: 0, y: 0, z: 2 }, { x: 2, y: 0, z: 2 }, { x: 2, y: 2, z: 2 }];
    if (reverse) anchors.reverse();
    const [start, corner, end] = anchors;
    const path: MovementPath = { start, edges: [{ end: corner, projectedHorizontal: 1 }, { end, projectedHorizontal: -1 }] };
    const preset = { ...defaultMovementPreset, ...defaultPerformanceEasing, pullbackDistance: 0.30, slideDistance: 0.40 };
    const at = (time: number) => samplePathMovement(preset, time, path);
    const back = reverse ? { ...start, y: 2.3 } : { ...start, x: -0.3 };
    const landing = reverse ? { ...end, x: 0.4 } : { ...end, y: 1.6 };
    expect(at(50)).toMatchObject({ stage: 'anticipation', tilt: -5,
      root: reverse ? { ...start, y: 2.15 } : { ...start, x: -0.15 } });
    expect(at(100)).toMatchObject({ stage: 'travel', root: back });
    expect(Math.hypot(at(99.999).root.x - back.x, at(99.999).root.y - back.y)).toBeLessThan(1e-8);
    expect(at(350)).toMatchObject({ stage: 'travel', root: corner });
    expect(Math.hypot(at(599.999).root.x - landing.x, at(599.999).root.y - landing.y)).toBeLessThan(1e-5);
    expect(at(600)).toMatchObject({ stage: 'settle', pose: 'idle', root: landing, tilt: -10 });
    expect(at(650)).toMatchObject({ stage: 'settle', tilt: -1.25,
      root: reverse ? { ...end, x: 0.05 } : { ...end, y: 1.95 } });
    expect(at(700).root).toEqual(end);
    expect(at(700).root).toEqual(at(1000).root);
    expect(at(-1).root).toEqual(start);
  });

  it('switches on exact beat boundaries and preserves exact source and destination roots', () => {
    expect(movementDuration(timingFixture)).toBe(300);
    const idle = { pose: 'idle', tilt: 0, mirrored: false, blur: 0, proportions: neutralProportions };
    expect(sample(-1)).toEqual({ ...idle, root: source, stage: 'ready' });
    expect(sample(0)).toEqual({ ...idle, root: source, stage: 'anticipation' });
    expect(sample(59.999)).toMatchObject({ root: source, pose: 'idle', stage: 'anticipation' });
    expect(sample(60)).toEqual({ ...idle, root: source, pose: 'walking', stage: 'travel',
      proportions: { horizontal: 1 / 1.02, vertical: 1.02 } });
    expect(sample(219.999)).toMatchObject({ pose: 'walking', stage: 'travel' });
    expect(sample(220)).toEqual({ ...idle, root: destination, tilt: 5, stage: 'settle',
      proportions: { horizontal: 1 / 0.85, vertical: 0.85 } });
    expect(sample(299.999)).toMatchObject({ root: destination, pose: 'idle', stage: 'settle' });
    expect(sample(300)).toEqual({ ...idle, root: destination, stage: 'complete' });
    expect(sample(1000)).toEqual(sample(300));
    expect(sample(60, 10, { ...timingFixture, travelPose: 'running' }).pose).toBe('running');
  });

  it('eases along a flat, monotonic path with no overshoot or lift', () => {
    const elevatedDestination = { ...destination, z: 4 };
    const at = (time: number) => sampleTileMovement(timingFixture, time, source, elevatedDestination, 10).root;
    expect(at(100).x).toBeLessThan(-0.5); // Quarter-time is just behind linear travel.
    expect(at(140)).toEqual({ x: 0.5, y: 2, z: 2 });
    expect(at(180).x).toBeGreaterThan(1.5);
    expect(at(220)).toEqual(destination);
    expect(at(300)).toEqual(destination);
    let previous = at(60);
    for (let time = 61; time <= 220; time++) {
      const { x, y, z } = at(time);
      expect(x).toBeGreaterThan(previous.x);
      expect(x).toBeLessThanOrEqual(destination.x);
      expect(y).toBeLessThan(previous.y);
      expect(y).toBeGreaterThanOrEqual(destination.y);
      expect(z).toBe(source.z);
      expect(y).toBeCloseTo(source.y - (x - source.x) / 2);
      previous = { x, y, z };
    }
  });

  it('leans away before departure and forward on arrival, mirroring in screen space', () => {
    for (const [time, tilt] of [[30, -3], [59.999, -6], [140, 0], [220, 5], [240, 2.109375], [260, 0.625], [300, 0]]) {
      const right = sample(time);
      const left = sample(time, -10);
      expect(right.tilt).toBeCloseTo(tilt);
      expect(right.mirrored).toBe(false);
      expect(left.tilt).toBeCloseTo(-tilt);
      expect(left.mirrored).toBe(true);
      expect(left.root).toEqual(right.root);
      expect(sample(time, 0)).toMatchObject({ tilt: 0, mirrored: false });
    }
  });

  it('switches directly from travel to fully tilted idle and settles monotonically in either direction', () => {
    for (const direction of [-10, 10]) {
      expect(sample(219.999, direction)).toMatchObject({ pose: 'walking', tilt: 0, stage: 'travel' });
      let previous = 6;
      for (let time = 220; time < 300; time++) {
        const { pose, root, tilt, blur } = sample(time, direction);
        expect({ pose, root, blur }).toEqual({ pose: 'idle', root: destination, blur: 0 });
        if (time === 220) expect(tilt).toBe(5 * Math.sign(direction));
        expect(Math.sign(tilt)).toBe(Math.sign(direction));
        expect(Math.abs(tilt)).toBeLessThan(previous);
        previous = Math.abs(tilt);
      }
      expect(sample(300, direction).tilt).toBe(0);
    }
  });

  it('uses the requested blur only on travel frames where the root moves', () => {
    for (const time of [-1, 0, 30, 60, 220, 250, 280, 320, 360]) {
      expect(sample(time).blur).toBe(0);
    }
    expect(sample(60.001).blur).toBe(0.20);
    expect(sample(219.999, -10).blur).toBe(0.20);
    expect(sample(140, 0).blur).toBe(0.20);
    expect(sample(140, 10, { ...defaultMovementPreset, blurEnabled: false }).blur).toBe(0);
    expect(sample(140, 10, { ...defaultMovementPreset, blurIntensity: 0.45 }).blur).toBe(0.45);
    expect(sampleTileMovement(defaultMovementPreset, 140, source, source, 0).blur).toBe(0);
  });

  it('skips zero-duration beats, including a zero-duration move', () => {
    const noBeats: MovementPreset = {
      ...defaultMovementPreset, anticipationMs: 0, travelMs: 0, settleMs: 0,
    };
    expect(movementDuration(noBeats)).toBe(0);
    expect(sample(-1, 10, noBeats)).toMatchObject({ stage: 'ready', root: source, pose: 'idle' });
    expect(sample(0, 10, noBeats)).toMatchObject({ stage: 'complete', root: destination, pose: 'idle', blur: 0, tilt: 0 });

    expect(sample(0, 10, { ...defaultMovementPreset, anticipationMs: 0 })).toMatchObject({
      stage: 'travel', root: source, pose: 'walking', blur: 0,
    });
    expect(sample(60, 10, { ...timingFixture, travelMs: 0 })).toMatchObject({
      stage: 'settle', root: destination, pose: 'idle', blur: 0, tilt: 5,
    });
    expect(sample(220, 10, { ...timingFixture, settleMs: 0 })).toMatchObject({
      stage: 'complete', root: destination, pose: 'idle', tilt: 0,
    });
  });

  it('keeps negative and non-finite beat settings from corrupting the timeline and bounds blur', () => {
    const preset = {
      ...defaultMovementPreset, anticipationMs: -30, travelMs: 100.5, settleMs: Infinity,
    };
    expect(movementDuration(preset)).toBe(100.5);
    expect(sample(0, 10, preset).stage).toBe('travel');
    expect(sample(100.5, 10, preset).stage).toBe('complete');
    for (const [blurIntensity, blur] of [[-0.1, 0], [0, 0], [1, 1], [1.5, 1], [NaN, 0]]) {
      expect(sample(20, 10, { ...preset, blurIntensity }).blur).toBe(blur);
    }
    expect(sample(30, 10, { ...defaultMovementPreset, anticipationTilt: -1 }).tilt).toBe(0);
    expect(sample(280, 10, { ...defaultMovementPreset, followThroughTilt: NaN }).tilt).toBe(0);
  });

  it('honors short and long authored presets without imposing the default timing or tilt', () => {
    const short = {
      ...defaultMovementPreset, anticipationMs: 0, travelMs: 50, settleMs: 0, blurIntensity: 0,
    };
    expect(movementDuration(short)).toBe(50);
    expect(sample(25, 10, short)).toMatchObject({ stage: 'travel', blur: 0, root: { x: 0.5, y: 2, z: 2 } });
    expect(sample(50, 10, short)).toMatchObject({ stage: 'complete', root: destination });

    const long = {
      ...defaultMovementPreset, ...defaultPerformanceEasing, anticipationMs: 200, travelMs: 600, settleMs: 300,
      anticipationTilt: 15, followThroughTilt: 15, blurIntensity: 1,
    };
    expect(movementDuration(long)).toBe(1100);
    expect(sample(100, -10, long)).toMatchObject({ stage: 'anticipation', tilt: 7.5 });
    expect(sample(500, -10, long)).toMatchObject({ stage: 'travel', blur: 1 });
    expect(sample(800, -10, long)).toMatchObject({ stage: 'settle', tilt: -15 });
    expect(sample(1100, -10, long)).toMatchObject({ stage: 'complete', tilt: 0 });
  });

  it('replays deterministically from the same world roots even when sampled out of order', () => {
    const times = [-1, 0, 30, 60, 70, 180, 220, 267, 300, 360];
    const first = times.map(time => sample(time, -10));
    expect([...times].reverse().map(time => sample(time, -10)).reverse()).toEqual(first);
    const end = sample(360, -10);
    expect(end.root).not.toBe(destination);
    end.root.x += 1;
    expect(sample(360, -10).root).toEqual(destination);
    expect(sampleTileMovement(timingFixture, 360, destination, source, 10).root).toEqual(source);
    expect(times.map(time => sample(time, -10))).toEqual(first);
  });
});
