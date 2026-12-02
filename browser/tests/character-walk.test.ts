import { describe, expect, it } from 'vitest';
import {
  advanceWalk, createWalkPreview, sampleCharacterWalk, seekWalk, setWalkSpeed, stopWalk,
  validateWalkSetup, WALK_FEET, WALK_STRIDE, WALK_SUPPORT, WALK_FOOT_LIFT, WALK_TRANSITION_SECONDS, WalkRangeError,
} from '../src/core/character-walk';
import { createCharacterRig, rigPoint, rigPose, transformRig, validateRigState } from '../src/core/character-rig';
import { createCharacter } from '../src/core/game';
import { sampleRabbitMotion } from '../src/core/character-motion';

describe('Explorer springy walk', () => {
  it('alternates lifted feet with continuous ground support without breaking the floor or original limits', () => {
    validateWalkSetup();
    const state = createWalkPreview();
    let leftSwing = false, rightSwing = false, doubleSupport = false;
    for (let frame = 0; frame < 400; frame++) {
      seekWalk(state, frame / 400);
      const pose = sampleCharacterWalk(state, 1);
      const transforms = transformRig(pose.rig);
      validateRigState(pose.rig);
      expect(pose.hop).toBe(0);
      expect(pose.walk.contacts.some(foot => foot.support)).toBe(true);
      if (pose.walk.contacts.every(foot => foot.support)) doubleSupport = true;
      for (const foot of pose.walk.contacts) {
        const registration = WALK_FEET.find(candidate => candidate.id === foot.id)!;
        for (const x of registration.edge) {
          expect(rigPoint(pose.rig, transforms, foot.id, { x, y: 29 }).y - pose.hop * 29 / 12)
            .toBeLessThanOrEqual(29 + 1e-8);
        }
        if (foot.support) expect(foot.sole.y).toBeCloseTo(29, 9);
        else {
          expect(foot.sole.y).toBeLessThan(29);
          expect(foot.sole.y).toBeGreaterThanOrEqual(29 - WALK_FOOT_LIFT - 1e-8);
          if (foot.id === 'left-foot') leftSwing = true;
          else rightSwing = true;
        }
      }
    }
    expect(leftSwing && rightSwing && doubleSupport).toBe(true);
  });

  it('bounces on each alternating step with opposing arms and delayed head and ears, not lateral sway', () => {
    const at = (phase: number) => {
      const state = createWalkPreview();
      seekWalk(state, phase);
      return sampleCharacterWalk(state, 1);
    };
    const compressed = at(0.075), rise = at(0.325);
    expect(compressed.rig.parts.body.squashStretch).toBeCloseTo(-0.065);
    expect(rise.rig.parts.body.squashStretch).toBeCloseTo(0.03);
    expect(rise.rig.parts.body.offset.y).toBeCloseTo(-0.85);
    expect(compressed.hop).toBe(0);
    expect(rise.hop).toBe(0);
    expect(at(0.14).rig.parts.head.offset.y).toBeGreaterThan(compressed.rig.parts.head.offset.y);
    expect(at(0.195).rig.parts['left-ear'].angle).toBeCloseTo(
      (at(0.075).rig.parts.body.angle - at(0.13).rig.parts.body.angle) * 2.8, 10);
    const leftStep = at(0.25), rightStep = at(0.75);
    expect(leftStep.walk.contacts.find(foot => foot.id === 'left-foot')!.support).toBe(true);
    expect(leftStep.walk.contacts.find(foot => foot.id === 'right-foot')!.support).toBe(false);
    expect(rightStep.walk.contacts.find(foot => foot.id === 'left-foot')!.support).toBe(false);
    expect(rightStep.walk.contacts.find(foot => foot.id === 'right-foot')!.support).toBe(true);
    expect(leftStep.rig.parts.body).toEqual(rightStep.rig.parts.body);
    for (let frame = 0; frame < 100; frame++) {
      const { rig } = at(frame / 100);
      expect(rig.parts.body.offset.x).toBe(0);
      expect(rig.parts['left-arm'].angle + rig.parts.body.angle)
        .toBeCloseTo(-(rig.parts['right-arm'].angle + rig.parts.body.angle), 10);
    }
    expect(at(0).rig.parts['left-arm'].angle).toBeLessThan(-10);
    expect(at(0).rig.parts['right-arm'].angle).toBeGreaterThan(10);
    expect(at(0.5).rig.parts['left-arm'].angle).toBeGreaterThan(10);
    expect(at(0.5).rig.parts['right-arm'].angle).toBeLessThan(-10);
  });

  it('pairs each rendered hand with the opposite foot at every travel speed and facing', () => {
    for (const speed of [0.75, 1, 1.25]) {
      for (const facing of [-1, 1] as const) {
        const state = createWalkPreview();
        setWalkSpeed(state, speed);
        for (let frame = 0; frame < 200; frame++) {
          seekWalk(state, frame / 200);
          const pose = sampleCharacterWalk(state, facing);
          const neutral = structuredClone(pose.rig);
          for (const id of ['left-arm', 'right-arm'] as const) {
            neutral.parts[id].angle = -neutral.parts.body.angle;
            neutral.parts[id].offset = { x: 0, y: 0 };
          }
          const transforms = transformRig(pose.rig), rest = transformRig(neutral);
          const hands = (['left-arm', 'right-arm'] as const).map((id, index) => {
            const point = { x: index === 0 ? 4 : 14, y: 25.5 };
            return (rigPoint(pose.rig, transforms, id, point).x
              - rigPoint(neutral, rest, id, point).x) * facing;
          });
          expect(hands[0] * hands[1]).toBeLessThanOrEqual(1e-10);
          const feet = pose.walk.contacts;
          const lead = (feet[1].sole.x - 13 - (feet[0].sole.x - 5)) * facing;
          expect(hands[0] * lead).toBeGreaterThanOrEqual(-1e-10);
          expect(hands[1] * lead).toBeLessThanOrEqual(1e-10);
          expect(pose.rig.parts['left-arm'].offset.x)
            .toBeCloseTo(-pose.rig.parts['right-arm'].offset.x, 10);
        }
      }
    }
  });

  it('holds world contact anchors through each support interval, including across cycle wraps', () => {
    for (const facing of [-1, 1] as const) {
      for (const foot of WALK_FEET) {
        for (const cycle of [0, 1, 10]) {
          const anchors: number[] = [];
          for (let frame = 0; frame < 100; frame++) {
            const state = createWalkPreview();
            state.distance = (cycle + 1 - foot.phase + WALK_SUPPORT * frame / 100) * WALK_STRIDE;
            const pose = sampleCharacterWalk(state, facing);
            const contact = pose.walk.contacts.find(contact => contact.id === foot.id)!;
            expect(contact.support).toBe(true);
            anchors.push(contact.anchor.x * facing);
          }
          expect(Math.max(...anchors) - Math.min(...anchors)).toBeLessThan(0.05);
        }
      }
    }
  });

  it('closes the loop and carries horizontal foot velocity continuously across contact and release', () => {
    const at = (phase: number) => {
      const state = createWalkPreview();
      seekWalk(state, phase);
      return sampleCharacterWalk(state, 1);
    };
    expect(at(0).rig).toEqual(at(1).rig);
    const epsilon = 1e-6;
    for (const phase of [0.5, WALK_SUPPORT, WALK_SUPPORT - WALK_FEET[1].phase]) {
      for (const foot of WALK_FEET) {
        const x = (p: number) => at(p).walk.contacts.find(contact => contact.id === foot.id)!.sole.x;
        expect((x(phase) - x(phase - epsilon)) / epsilon)
          .toBeCloseTo((x(phase + epsilon) - x(phase)) / epsilon, 2);
      }
    }
  });

  it('advances travel by elapsed animation time independently of display cadence and speed changes', () => {
    const slow = createWalkPreview(), fast = createWalkPreview();
    for (let frame = 0; frame < 30; frame++) advanceWalk(slow, 1 / 30);
    for (let frame = 0; frame < 144; frame++) advanceWalk(fast, 1 / 144);
    expect(slow.distance).toBeCloseTo(fast.distance, 10);
    expect(sampleCharacterWalk(slow, 1).phase).toBeCloseTo(sampleCharacterWalk(fast, 1).phase, 10);
    setWalkSpeed(slow, 0.75);
    const before = slow.distance;
    advanceWalk(slow, 0.2);
    expect(slow.distance - before).toBeCloseTo(0.9);
    expect(() => setWalkSpeed(slow, 10)).toThrow(RangeError);
  });

  it('seats soles after compatible setup edits without mutating or exporting inspection controls', () => {
    const setup = createCharacterRig();
    setup.parts.head.offset = { x: 1, y: -0.5 };
    setup.parts.head.angle = 3;
    setup.parts.body.angle = 1;
    setup.parts['left-foot'].pivot.y = 25.5;
    setup.parts['right-foot'].squashStretch = 0.05;
    setup.explode = 1; setup.stress = 1; setup.joints = true; setup.padding = true;
    const before = structuredClone(setup);
    validateWalkSetup(setup);
    const state = createWalkPreview();
    seekWalk(state, 0.27);
    const pose = sampleCharacterWalk(state, -1, setup);
    expect(pose.rig.explode).toBe(0);
    expect(pose.rig.stress).toBe(0);
    expect(pose.rig.joints || pose.rig.padding).toBe(false);
    expect(setup).toEqual(before);
    expect(pose.walk.contacts.find(foot => foot.support)!.sole.y).toBeCloseTo(29, 9);
  });

  it('reports unreachable setups instead of silently clamping a foot', () => {
    const setup = createCharacterRig();
    setup.parts.body.offset.y = 3;
    expect(() => validateWalkSetup(setup)).toThrow(WalkRangeError);
    expect(() => sampleCharacterWalk(createWalkPreview(), 1, createCharacterRig('bear'))).toThrow(WalkRangeError);
  });

  it('settles a lifted step without advancing ground travel', () => {
    const state = createWalkPreview();
    seekWalk(state, 0.8);
    const pose = sampleCharacterWalk(state, 1);
    expect(pose.walk.contacts.some(foot => !foot.support)).toBe(true);
    expect(pose.hop).toBe(0);
    const distance = state.distance;
    stopWalk(state, pose);
    for (let frame = 0; frame < 64; frame++) {
      const next = sampleCharacterWalk(state, 1);
      expect(next.hop).toBeLessThanOrEqual(pose.hop);
      for (const foot of next.walk.contacts) expect(foot.sole.y).toBeLessThanOrEqual(29 + 1e-8);
      advanceWalk(state, WALK_TRANSITION_SECONDS / 64);
    }
    expect(state.status).toBe('rest');
    expect(state.distance).toBe(distance);
    const rest = sampleCharacterWalk(state, 1);
    for (const foot of WALK_FEET) {
      expect(rigPoint(rest.rig, transformRig(rest.rig), foot.id, foot.sole).y).toBeCloseTo(29, 9);
    }
    const entering = createWalkPreview(rest);
    advanceWalk(entering, WALK_TRANSITION_SECONDS + 0.1);
    expect(entering.status).toBe('walking');
    expect(entering.distance).toBeCloseTo(0.6);
  });

  it('keeps entry grounded and completes a continuous landing when stopped anywhere in the cycle', () => {
    for (const seconds of [0, 0.2, 0.4, 0.6]) {
      const character = createCharacter({ x: 0, y: 0 });
      character.animationTime = seconds;
      const state = createWalkPreview(sampleRabbitMotion(character));
      for (let frame = 0; frame < 65; frame++) {
        const pose = sampleCharacterWalk(state, 1);
        expect(pose.walk.contacts.some(foot => foot.support)).toBe(true);
        advanceWalk(state, 0.01);
      }
    }
    for (let phase = 0; phase < 100; phase += 2) {
      const state = createWalkPreview();
      seekWalk(state, phase / 100);
      const before = sampleCharacterWalk(state, 1);
      stopWalk(state, before);
      const first = sampleCharacterWalk(state, 1);
      for (const id of Object.keys(first.rig.parts) as (keyof typeof first.rig.parts)[]) {
        const actual = rigPose(first.rig, id), previous = rigPose(before.rig, id);
        expect(actual.angle).toBeCloseTo(previous.angle, 10);
        expect(actual.offset.x).toBeCloseTo(previous.offset.x, 10);
        expect(actual.offset.y).toBeCloseTo(previous.offset.y, 10);
        expect(actual.squashStretch).toBeCloseTo(previous.squashStretch, 10);
      }
      expect(first.hop).toBe(before.hop);
      for (let frame = 0; frame < 65; frame++) {
        const pose = sampleCharacterWalk(state, 1);
        expect(pose.hop).toBeLessThanOrEqual(before.hop);
        for (const foot of pose.walk.contacts) {
          expect(foot.sole.y, `phase ${phase}, frame ${frame}`).toBeLessThanOrEqual(29 + 1e-8);
        }
        advanceWalk(state, 0.01);
      }
      expect(state.status).toBe('rest');
    }
  });

  it('rejects invalid time and phase and reproduces a seek exactly', () => {
    const state = createWalkPreview();
    expect(() => advanceWalk(state, NaN)).toThrow(RangeError);
    expect(() => seekWalk(state, -0.1)).toThrow(RangeError);
    seekWalk(state, 0.73);
    const first = sampleCharacterWalk(state, 1);
    advanceWalk(state, 1);
    seekWalk(state, 0.73);
    expect(sampleCharacterWalk(state, 1)).toEqual(first);
  });
});
