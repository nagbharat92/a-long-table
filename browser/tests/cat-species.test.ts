import { describe, expect, it } from 'vitest';
import { approvedRabbitSource } from './helpers/rabbit-source';
import { buildCharacterArtwork, characterDefinitionRecipe } from '../src/core/character-definition';
import { CAT_COLOR_PALETTES, characterSpecies, generateSpeciesAppearance, originalCatAppearance, speciesPalettes } from '../src/core/character-species';
import { auditRig, createCharacterRig, rigParts, rigPoint, rigPose, rigTransform, transformRig, validateRigState } from '../src/core/character-rig';
import { motionSourceBounds, RABBIT_MOTION_FRAME, sampleCharacterMotion } from '../src/core/character-motion';
import type { CharacterState } from '../src/core/contracts';

function character(phase: number, weight: number, speed: number, facing: -1 | 1, seconds = phase * 5): CharacterState {
  return {
    position: { x: 20, y: 30 }, direction: { x: facing, y: 0 }, route: [], routeIndex: 0, selected: false,
    gaitDistance: 0, animationTime: seconds, motionWeight: weight, facing, facingDirection: facing,
    hop: { phase, speed, active: weight > 0 },
  };
}

describe('cat in the shared upright family', () => {
  it('registers a deterministic solid cat with eight palettes and no rabbit ear shapes', () => {
    expect(characterSpecies('cat')).toBe('cat');
    expect(speciesPalettes('cat')).toBe(CAT_COLOR_PALETTES);
    for (const seed of [0, 1, 42, 123, 4294967295]) {
      expect(generateSpeciesAppearance(seed, 'cat')).toEqual(generateSpeciesAppearance(seed, 'cat'));
      expect(generateSpeciesAppearance(seed, 'cat')).toMatchObject({
        version: 9, species: 'cat',
        parameters: { pattern: { type: 'solid' }, ears: { shape: 'upright', type: 'inner' }, accessory: { type: 'none' } },
      });
    }
    expect(new Set(Array.from({ length: 8 }, (_, seed) =>
      generateSpeciesAppearance(seed, 'cat').parameters.color.coat)).size).toBe(8);
  });

  it('adds only an optional tail node and exports its registration and manual setup', () => {
    const rabbit = createCharacterRig(), bear = createCharacterRig('bear'), cat = createCharacterRig('cat');
    expect(rabbit.parts).not.toHaveProperty('tail');
    expect(bear.parts).not.toHaveProperty('tail');
    expect(rigParts(rabbit)).toHaveLength(8);
    expect(rigParts(bear)).toHaveLength(8);
    expect(rigParts(cat)).toHaveLength(9);
    const appearance = originalCatAppearance(), source = approvedRabbitSource(), before = source.slice();
    const artwork = buildCharacterArtwork(source, appearance);
    for (const layer of artwork.layers) {
      if (layer.attachment) continue;
      const registration = rigParts(cat).find(part => part.id === layer.id)!;
      for (let y = 0; y < 29; y++) {
        for (let x = 0; x < 18; x++) {
          if (!layer.pixels[(y * 18 + x) * 4 + 3]) continue;
          expect(registration.regions.some(region =>
            x >= region.x && x < region.x + region.width && y >= region.y && y < region.y + region.height)).toBe(true);
        }
      }
    }
    expect(auditRig(cat, artwork.layers, artwork.source)).toEqual({
      restDifferencePixels: 0, jointCount: 8, uncoveredJoints: [],
    });
    rigPose(cat, 'tail').angle = 6;
    rigPose(cat, 'tail').offset.x = 0.5;
    cat.selected = 'tail';
    const recipe = characterDefinitionRecipe(appearance, cat);
    expect(recipe).toMatchObject({
      version: 9, species: 'cat',
      rig: {
        source: { generator: 'cat-artwork-v3', width: 18, height: 29 },
        setup: { species: 'cat', parts: { tail: { angle: 6, offset: { x: 0.5 } } } },
      },
    });
    expect(recipe.rig.layers.find(part => part.id === 'tail')).toMatchObject({ parent: 'body', pivot: { x: 13, y: 24 } });
    expect(() => characterDefinitionRecipe(appearance, bear)).toThrow('same species');
    expect(() => rigPose(rabbit, 'tail')).toThrow('not registered');
    expect(() => rigTransform(transformRig(rabbit), 'tail')).toThrow('not been resolved');
    expect(source).toEqual(before);
  });

  it('keeps contacts seated and every node valid across the shared hop and both facings', () => {
    const setup = createCharacterRig('cat'), before = structuredClone(setup);
    const frame = RABBIT_MOTION_FRAME;
    for (const facing of [-1, 1] as const) {
      for (const speed of [0, 9.9, 22, 44]) {
        for (const weight of [0, 0.5, 1]) {
          for (let index = 0; index < 100; index++) {
            const pose = sampleCharacterMotion(character(index / 100, weight, speed, facing), setup);
            validateRigState(pose.rig);
            const transforms = transformRig(pose.rig);
            for (const [id, x] of [['left-foot', 5], ['right-foot', 13]] as const) {
              const sole = rigPoint(pose.rig, transforms, id, { x, y: 29 });
              expect(sole.y - pose.hop * 29 / 12).toBeLessThanOrEqual(29 + 1e-8);
              if (pose.hop === 0) {
                expect(sole.x).toBeCloseTo(x, 8);
                expect(sole.y).toBeCloseTo(29, 8);
              }
            }
            expect(Math.abs(rigPose(pose.rig, 'tail').angle)).toBeLessThan(12);
            const bounds = motionSourceBounds(pose);
            expect(bounds.x).toBeGreaterThanOrEqual(frame.x);
            expect(bounds.y).toBeGreaterThanOrEqual(frame.y);
            expect(bounds.x + bounds.width).toBeLessThanOrEqual(frame.x + frame.width);
            expect(bounds.y + bounds.height).toBeLessThanOrEqual(frame.y + frame.height);
          }
        }
      }
    }
    expect(setup).toEqual(before);
  });

  it('gives the tail continuous idle lag, a seamless hop loop and editable setup without changing other nodes', () => {
    const setup = createCharacterRig('cat');
    const rest = sampleCharacterMotion(character(0, 0, 0, 1, 0), setup);
    const idle = sampleCharacterMotion(character(0, 0, 0, 1, 0.4), setup);
    expect(rigPose(rest.rig, 'tail').angle).toBe(0);
    expect(Math.abs(rigPose(idle.rig, 'tail').angle)).toBeGreaterThan(0.1);
    const start = sampleCharacterMotion(character(0, 1, 22, 1), setup);
    const end = sampleCharacterMotion(character(0.999999, 1, 22, 1), setup);
    expect(rigPose(end.rig, 'tail').angle).toBeCloseTo(rigPose(start.rig, 'tail').angle, 7);
    rigPose(setup, 'tail').angle = 5;
    const edited = sampleCharacterMotion(character(0.4, 1, 22, 1), setup);
    const unedited = sampleCharacterMotion(character(0.4, 1, 22, 1), createCharacterRig('cat'));
    expect(rigPose(edited.rig, 'tail').angle - rigPose(unedited.rig, 'tail').angle).toBeCloseTo(5);
    expect(edited.rig.parts.head).toEqual(unedited.rig.parts.head);
    expect(edited.rig.parts['left-foot']).toEqual(unedited.rig.parts['left-foot']);
  });
});
