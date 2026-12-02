import { describe, expect, it } from 'vitest';
import * as sharedContour from '../src/render/island-contour-field';
import * as worldContour from '../src/world-family/render/island-contour-field';
import * as characterContour from '../src/character-family/render/island-contour-field';
import * as sharedSteps from '../src/render/island-steps';
import * as worldSteps from '../src/world-family/render/island-steps';
import * as characterSteps from '../src/character-family/render/island-steps';
import { drawSandySteps } from '../src/render/sandy-steps';
import { drawSandySteps as worldSandySteps } from '../src/world-family/render/sandy-steps';
import { drawSandySteps as characterSandySteps } from '../src/character-family/render/sandy-steps';
import { ISLAND_GRASS_COLORS } from '../src/render/island-ground';
import { ISLAND_GRASS_COLORS as worldGrass } from '../src/world-family/render/island-ground';
import { ISLAND_GRASS_COLORS as characterGrass } from '../src/character-family/render/island-ground';
import { ISLAND_STEP_PALETTES } from '../src/render/island-step-palette';
import { ISLAND_STEP_PALETTES as worldPalettes } from '../src/world-family/render/island-step-palette';
import { ISLAND_STEP_PALETTES as characterPalettes } from '../src/character-family/render/island-step-palette';

describe.each([
  ['world', worldContour, worldSteps, worldSandySteps, worldGrass, worldPalettes],
  ['character', characterContour, characterSteps, characterSandySteps, characterGrass, characterPalettes],
] as const)('%s shared terrain renderers', (_, contour, steps, sandySteps, grass, palettes) => {
  it('reuses one implementation without changing the family export contracts', () => {
    expect(contour).toEqual(sharedContour);
    expect(steps).toEqual(sharedSteps);
    expect(sandySteps).toBe(drawSandySteps);
  });

  it('retains the exact palettes used by the original step renderers', () => {
    expect(grass).toEqual(ISLAND_GRASS_COLORS);
    expect(palettes).toEqual(ISLAND_STEP_PALETTES);
  });
});
