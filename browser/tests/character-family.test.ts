import { describe, expect, it } from 'vitest';
import { buildCharacterArtwork, originalCharacterAppearance } from '../src/core/character-definition';
import { createCharacterRig, RIG_WIDTH } from '../src/core/character-rig';
import { originalBearAppearance, originalCatAppearance } from '../src/core/character-species';
import { approvedRabbitSource } from './helpers/rabbit-source';

const alpha = (pixels: Uint8ClampedArray) => pixels.filter((_, index) => index % 4 === 3);

describe('Bunny-led family proportions', () => {
  const source = approvedRabbitSource();
  const bunny = buildCharacterArtwork(source, originalCharacterAppearance());
  const bunnyRig = createCharacterRig();

  for (const species of ['bear', 'cat'] as const) {
    it(`${species} shares Bunny's head silhouette, torso width, joints and visible leg proportions`, () => {
      const appearance = species === 'bear' ? originalBearAppearance() : originalCatAppearance();
      const art = buildCharacterArtwork(source, appearance);
      const rig = createCharacterRig(species);
      const head = art.layers.find(layer => layer.id === 'head')!;
      const referenceHead = bunny.layers.find(layer => layer.id === 'head')!;
      expect(head.bounds).toEqual(referenceHead.bounds);
      expect(alpha(head.pixels)).toEqual(alpha(referenceHead.pixels));
      expect(art.layers.find(layer => layer.id === 'body')!.bounds.width)
        .toBe(bunny.layers.find(layer => layer.id === 'body')!.bounds.width);
      for (const id of ['body', 'head', 'left-arm', 'right-arm', 'left-foot', 'right-foot'] as const) {
        expect(rig.parts[id].pivot).toEqual(bunnyRig.parts[id].pivot);
      }
      for (const id of ['left-arm', 'right-arm'] as const) {
        const bounds = art.layers.find(layer => layer.id === id)!.bounds;
        expect(bounds.y).toBe(20);
        expect(bounds.height).toBe(6);
        expect(bounds.width).toBe(id === 'left-arm' ? 3 : 4);
      }
      const legsStart = 26 * RIG_WIDTH;
      const sourceAlpha = alpha(source), artAlpha = alpha(art.source);
      // Cat's tail is separate from the shared legs.
      for (let i = legsStart; i < sourceAlpha.length; i++) {
        if (species === 'cat' && Math.floor(i / RIG_WIDTH) === 26 && i % RIG_WIDTH >= 14) continue;
        expect(artAlpha[i]).toBe(sourceAlpha[i]);
      }
    });
  }

  it('uses identical body and limb silhouettes for Bear and Cat, with independently owned buffers', () => {
    const bear = buildCharacterArtwork(source, originalBearAppearance());
    const cat = buildCharacterArtwork(source, originalCatAppearance());
    for (const id of ['body', 'left-arm', 'right-arm', 'left-foot', 'right-foot']) {
      const a = bear.layers.find(layer => layer.id === id)!;
      const b = cat.layers.find(layer => layer.id === id)!;
      expect(alpha(a.pixels)).toEqual(alpha(b.pixels));
      expect(a.bounds).toEqual(b.bounds);
      expect(a.pixels).not.toBe(b.pixels);
      expect(a.padding).not.toBe(b.padding);
    }
    expect(buildCharacterArtwork(source, originalCharacterAppearance()).source).toEqual(source);
  });
});
