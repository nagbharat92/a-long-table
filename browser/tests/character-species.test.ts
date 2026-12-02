import { describe, expect, it } from 'vitest';
import { approvedRabbitSource } from './helpers/rabbit-source';
import { buildCharacterArtwork, characterDefinitionRecipe } from '../src/core/character-definition';
import { characterSpecies, generateSpeciesAppearance, originalBearAppearance } from '../src/core/character-species';
import { generateAppearance } from '../src/core/character-appearance';
import { auditRig, createCharacterRig, rigPoint, transformRig, validateRigState } from '../src/core/character-rig';
import { sampleCharacterMotion, sampleRabbitMotion } from '../src/core/character-motion';
import type { CharacterState } from '../src/core/contracts';

function character(phase: number, weight: number, speed: number, facing: -1 | 1): CharacterState {
  return {
    position: { x: 20, y: 30 }, direction: { x: facing, y: 0 }, route: [], routeIndex: 0, selected: false,
    gaitDistance: 0, animationTime: phase * 5, motionWeight: weight, facing, facingDirection: facing,
    hop: { phase, speed, active: weight > 0 },
  };
}

describe('shared upright character species', () => {
  it('preserves the existing rabbit generation and sampler output', () => {
    for (const seed of [0, 42, 123, 4294967295]) {
      expect(generateSpeciesAppearance(seed, 'rabbit')).toEqual(generateAppearance(seed));
    }
    expect(characterSpecies(null)).toBe('rabbit');
    expect(characterSpecies('bear')).toBe('bear');
    expect(() => characterSpecies('fox')).toThrow('Choose Bunny, Bear or Cat');
    const state = character(0.35, 1, 22, 1);
    expect(sampleCharacterMotion(state)).toEqual(sampleRabbitMotion(state));
    expect(createCharacterRig()).not.toHaveProperty('species');
  });

  it('builds a separate registered bear through the common artwork and recipe APIs', () => {
    const source = approvedRabbitSource(), before = source.slice();
    const appearance = originalBearAppearance(), rig = createCharacterRig('bear');
    const artwork = buildCharacterArtwork(source, appearance);
    expect(appearance).toMatchObject({ species: 'bear', version: 9, parameters: { pattern: { type: 'solid' } } });
    expect(artwork.source).not.toEqual(source);
    expect(auditRig(rig, artwork.layers, artwork.source)).toMatchObject({
      restDifferencePixels: 0, jointCount: 7, uncoveredJoints: [],
    });
    expect(characterDefinitionRecipe(appearance, rig)).toMatchObject({
      species: 'bear', rig: { species: 'bear', source: { generator: 'bear-artwork-v3' }, setup: { species: 'bear' } },
    });
    expect(() => characterDefinitionRecipe(appearance, createCharacterRig())).toThrow('same species');
    expect(source).toEqual(before);
  });

  it('uses the same contact solver for the entire bear hop at both facings and different cadences', () => {
    const setup = createCharacterRig('bear'), before = structuredClone(setup);
    for (const facing of [-1, 1] as const) {
      for (const speed of [0, 9.9, 22, 44]) {
        for (const weight of [0, 0.5, 1]) {
          for (let frame = 0; frame < 100; frame++) {
            const pose = sampleCharacterMotion(character(frame / 100, weight, speed, facing), setup);
            expect(() => validateRigState(pose.rig)).not.toThrow();
            expect(pose.rig.species).toBe('bear');
            const transforms = transformRig(pose.rig);
            for (const [id, x] of [['left-foot', 5], ['right-foot', 13]] as const) {
              const sole = rigPoint(pose.rig, transforms, id, { x, y: 29 });
              expect(sole.y - pose.hop * 29 / 12).toBeLessThanOrEqual(29 + 1e-8);
              if (pose.hop === 0) {
                expect(sole.x).toBeCloseTo(x, 8);
                expect(sole.y).toBeCloseTo(29, 8);
              }
            }
          }
        }
      }
    }
    expect(setup).toEqual(before);
  });

  it('keeps the bear short-eared response restrained without a separate animation function', () => {
    const state = character(0.3, 1, 22, 1);
    const rabbit = sampleCharacterMotion(state), bear = sampleCharacterMotion(state, createCharacterRig('bear'));
    expect(bear.hop).toBeCloseTo(rabbit.hop * 0.8);
    expect(bear.rig.parts.body.angle).toBeCloseTo(rabbit.rig.parts.body.angle * 0.72);
    expect(Math.abs(bear.rig.parts['left-ear'].angle)).toBeLessThan(Math.abs(rabbit.rig.parts['left-ear'].angle));
  });
});
