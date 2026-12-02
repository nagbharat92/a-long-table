import { describe, expect, it } from 'vitest';
import { buildCharacterArtwork, originalCharacterAppearance } from '../src/core/character-definition';
import { CHARACTER_EXPRESSIONS } from '../src/core/character-expression';
import { createCharacterRig, rigParts, RIG_WIDTH } from '../src/core/character-rig';
import { originalBearAppearance, originalCatAppearance, speciesPalettes } from '../src/core/character-species';
import { approvedRabbitSource } from './helpers/rabbit-source';

describe('shared three-quarter character direction', () => {
  it('leaves the approved bunny source and its original recipe registration intact', () => {
    const source = approvedRabbitSource();
    expect(buildCharacterArtwork(source, originalCharacterAppearance()).source).toEqual(source);
    expect(createCharacterRig().parts.head.pivot).toEqual({ x: 9, y: 18 });
  });

  for (const species of ['bear', 'cat'] as const) {
    it(`${species} keeps a left-offset muzzle, broader near cheek and foreshortened far-side parts`, () => {
      const source = approvedRabbitSource();
      const appearance = species === 'bear' ? originalBearAppearance() : originalCatAppearance();
      const rig = createCharacterRig(species);
      for (const colors of speciesPalettes(species)) {
        appearance.parameters.color = { coat: colors.coat, shade: colors.shade };
        for (const { type } of CHARACTER_EXPRESSIONS) {
          appearance.parameters.expression = { type };
          const art = buildCharacterArtwork(source, appearance);
          const head = art.layers.find(layer => layer.id === 'head')!;
          const [farEye, nearEye, nose] = art.motion.face.map(layer => layer.feature);
          const headCenter = head.bounds.x + head.bounds.width / 2;
          expect(headCenter - nose.pivot.x).toBeGreaterThanOrEqual(2);
          expect(farEye.pivot.x).toBeLessThan(nose.pivot.x);
          expect(nose.pivot.x).toBeLessThan(nearEye.pivot.x);
          expect(nearEye.pivot.x - nose.pivot.x).toBeGreaterThan(nose.pivot.x - farEye.pivot.x);
          const farMargin = farEye.pivot.x - head.bounds.x;
          const nearMargin = head.bounds.x + head.bounds.width - nearEye.pivot.x;
          expect(nearMargin).toBeGreaterThan(farMargin);
          const underlay = art.motion.layers.find(layer => layer.id === 'head')!;
          const ink = species === 'bear' ? [43, 29, 24, 255] : [39, 43, 53, 255];
          for (const eye of art.motion.face.slice(0, 2)) {
            for (const pixels of [eye.pixels, eye.blink]) {
              for (let i = 3; i < pixels.length; i += 4) {
                if (!pixels[i]) continue;
                for (const offset of [-RIG_WIDTH, -1, 0, 1, RIG_WIDTH]) {
                  const neighbor = i - 3 + offset * 4;
                  expect(Array.from(underlay.pixels.slice(neighbor, neighbor + 4))).not.toEqual(ink);
                }
              }
            }
          }
          for (const name of ['ear', 'arm', 'foot']) {
            const far = art.layers.find(layer => layer.id === `left-${name}`)!;
            const near = art.layers.find(layer => layer.id === `right-${name}`)!;
            expect(far.bounds.width).toBeLessThan(near.bounds.width);
          }
          for (const layer of art.layers) {
            const registration = rigParts(rig).find(part => part.id === layer.id)!;
            for (let i = 3; i < layer.pixels.length; i += 4) {
              if (!layer.pixels[i]) continue;
              const x = (i - 3) / 4 % RIG_WIDTH, y = Math.floor((i - 3) / 4 / RIG_WIDTH);
              expect(registration.regions.some(region =>
                x >= region.x && x < region.x + region.width && y >= region.y && y < region.y + region.height,
              )).toBe(true);
            }
          }
        }
      }
    });
  }
});
