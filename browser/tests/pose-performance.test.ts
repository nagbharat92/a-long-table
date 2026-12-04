import { describe, expect, it } from 'vitest';
import { createPosePerformance, posePresets } from '../src/components/pose-performance';

const anchor = { x: 2, y: -3, z: 1 };
const neutral = { horizontal: 1, vertical: 1 };

describe('stationary pose performance', () => {
  it.each([
    ['snap', 300], ['pop', 380], ['recoil', 230], ['sink', 400], ['shift', 260],
  ] as const)('plays %s for %i ms and holds the destination at neutral', (id, duration) => {
    const preset = posePresets[id], playback = createPosePerformance(preset, anchor, { x: 1, y: 0 }, 1, 'welcome', 'consider');
    expect(playback.durationMs).toBe(duration);
    expect(playback.sample(-1)).toMatchObject({ stage: 'ready', pose: 'welcome', root: anchor, tilt: 0, proportions: neutral });
    const to = { stage: 'complete', pose: 'consider', root: anchor, tilt: 0, proportions: neutral };
    expect(playback.sample(duration)).toMatchObject(to);
    expect(playback.sample(duration * 2)).toMatchObject(to);
    expect(playback.sample(-1).pose).toBe('welcome');
    const impact = playback.sample(playback.arrivalMs);
    expect(impact).toMatchObject({ stage: 'settle', pose: 'consider', tilt: preset.followThroughTilt, groundZ: 1, clearance: 0 });
    expect(impact.proportions.horizontal * impact.proportions.vertical).toBeCloseTo(1, 12);
  });

  it.each([0, 0.5, 1])('swaps sprites at %s of transition time in either playback direction', switchAt => {
    const preset = { ...posePresets.shift, switchAt, displacement: 0.1 };
    const playback = createPosePerformance(preset, anchor, { x: 0, y: 2 }, -1, 'refuse', 'celebrate');
    const switchMs = preset.anticipationMs + preset.transitionMs * switchAt;
    const before = playback.sample(switchMs - 1e-5), after = playback.sample(switchMs);
    expect(before.pose).toBe('refuse');
    expect(after.pose).toBe('celebrate');
    expect(after.root.y).toBeCloseTo(before.root.y, 6);
    expect(after.root.x).toBe(anchor.x);
    expect(after.root.z).toBe(anchor.z);
    expect(after.mirrored).toBe(true);
    expect(playback.sample(playback.durationMs - switchMs - 0.001, true).pose).toBe('celebrate');
    expect(playback.sample(playback.durationMs - switchMs + 0.001, true).pose).toBe('refuse');
    expect(playback.sample(playback.durationMs, true)).toMatchObject({ pose: 'refuse', root: anchor, stage: 'complete' });
  });

  it('uses the same absolute timeline in reverse and reflects the world-space attention axis', () => {
    const preset = posePresets.recoil;
    const right = createPosePerformance(preset, anchor, { x: 1, y: 0 }, 1, 'idle', 'alert');
    const left = createPosePerformance(preset, anchor, { x: -1, y: 0 }, -1, 'idle', 'alert');
    for (let ms = 1; ms < right.durationMs; ms++) {
      const sample = right.sample(ms), mirrored = left.sample(ms);
      expect(right.sample(right.durationMs - ms, true)).toEqual(sample);
      expect(mirrored.root.x - anchor.x).toBeCloseTo(anchor.x - sample.root.x, 12);
      expect(mirrored.root.z).toBe(sample.root.z);
      expect(mirrored.tilt).toBe(-sample.tilt || 0);
    }
    expect(right.sample(right.arrivalMs).root.x).toBeCloseTo(anchor.x - 0.1);
  });

  it('preserves ground height for shadow projection during a pop and keeps zero height grounded', () => {
    const preset = posePresets.pop;
    const playback = createPosePerformance(preset, anchor, { x: 1, y: 0 }, 1, 'idle', 'celebrate');
    expect(playback.sample(100)).toMatchObject({ root: anchor, proportions: { vertical: 1.15 } });
    expect(playback.sample(190)).toMatchObject({ root: { ...anchor, z: 1.25 }, groundZ: 1, clearance: 0.25, proportions: neutral });
    expect(playback.sample(280)).toMatchObject({ root: anchor, clearance: 0, proportions: { vertical: 0.85 } });
    const grounded = createPosePerformance({ ...preset, popHeight: 0 }, anchor, { x: 1, y: 0 }, 1, 'idle', 'celebrate');
    for (let ms = 0; ms <= grounded.durationMs; ms++) expect(grounded.sample(ms).root.z).toBe(1);
  });
});
