import { describe, expect, it } from 'vitest';
import { DEFAULT_GROUND_COLOR, ditherFromParameters, groundColorFromParameters, groundColorRgb, lightingFromParameters } from '../src/texture-study/settings';
import { resolveRoute } from '../src/pilot/directory';
import { DEFAULT_CLIFF_SETTINGS, MAX_CLIFF_BANDS, cliffBands, cliffEdgeAccentsFromParameters, cliffParameters, cliffSettingsFromParameters } from '../src/texture-study/cliff-settings';
import { DEFAULT_SEABED_SETTINGS, persistSeabedSettings, seabedSettingsFromParameters } from '../src/texture-study/seabed-settings';
import { BEACH_FIELDS, DEFAULT_BEACH_SETTINGS, SIMPLE_SAND_COLOR, beachSettingsFromParameters, beachStyleFromParameters, persistBeachSettings } from '../src/texture-study/beach-settings';
import { createBeachFrontage } from '../src/texture-study/lowlands/coast-beaches';
import { BEACH_PALETTE } from '../src/texture-study/palettes';

describe('isolated texture baseline', () => {
  it('resolves separately without changing island or water routes', () => {
    for (const route of ['island', 'water', 'textures']) expect(resolveRoute(`/${route}`, new URLSearchParams())).toBe(route);
  });
  it('ignores legacy recipes and shape overrides', () => {
    expect(groundColorFromParameters(new URLSearchParams('textureRecipeVersion=2&texturePatchStrength=1&textureSand=invalid&seed=11')))
      .toBe(DEFAULT_GROUND_COLOR);
  });
  it('accepts one six-digit color and decodes it in sRGB bytes', () => {
    const color = groundColorFromParameters(new URLSearchParams('textureColor=%2312ABFE'));
    expect(color).toBe('#12abfe');
    expect(groundColorRgb(color)).toEqual([18, 171, 254]);
  });
  it('rejects invalid and duplicate color parameters', () => {
    for (const color of ['', '#abc', 'red', '#xyz012', '#11223344']) {
      expect(() => groundColorFromParameters(new URLSearchParams({ textureColor: color }))).toThrow('Invalid textureColor.');
    }
    expect(() => groundColorFromParameters(new URLSearchParams('textureColor=%23ffffff&textureColor=%23000000')))
      .toThrow('Duplicate textureColor.');
  });
  it('defaults to no island dither and validates the URL override', () => {
    expect(ditherFromParameters(new URLSearchParams())).toBe(false);
    expect(ditherFromParameters(new URLSearchParams('textureDither=1'))).toBe(true);
    expect(ditherFromParameters(new URLSearchParams('textureDither=0'))).toBe(false);
    expect(() => ditherFromParameters(new URLSearchParams('textureDither=yes'))).toThrow('Invalid textureDither.');
    expect(() => ditherFromParameters(new URLSearchParams('textureDither=1&textureDither=0'))).toThrow('Duplicate textureDither.');
  });
  it('keeps reference lighting as the default and validates comparison modes', () => {
    expect(lightingFromParameters(new URLSearchParams())).toBe('current');
    for (const mode of ['unlit', 'daylight']) expect(lightingFromParameters(new URLSearchParams({ textureLighting: mode }))).toBe(mode);
    for (const query of ['textureLighting=bright', 'textureLighting=unlit&textureLighting=current']) {
      expect(() => lightingFromParameters(new URLSearchParams(query))).toThrow(/textureLighting/);
    }
  });
  it('accepts and round-trips the Uplands cliff material settings independently', () => {
    const settings = cliffSettingsFromParameters(new URLSearchParams('rockMode=tile&rockScale=4.5&rockWarp=0.4&rockPatternSeed=42'));
    expect(settings).toEqual({ ...DEFAULT_CLIFF_SETTINGS, mode: 'tile', scale: 4.5, warp: 0.4, patternSeed: 42 });
    expect(cliffSettingsFromParameters(cliffParameters(settings))).toEqual(settings);
    for (const invalid of ['rockMode=bad', 'rockScale=0', 'rockWarp=NaN', 'rockPatternSeed=0.1', 'rockScale=2&rockScale=3']) {
      expect(() => cliffSettingsFromParameters(new URLSearchParams(invalid))).toThrow();
    }
  });
  it('defaults to the reference world-space volume preset and still opens saved layer recipes', () => {
    const approved = {
      mode: 'volume', layers: {
        baseColor: '#C8C2BC', count: 2, seed: 74, contrast: 39, bandNoise: 0,
        darkeningHeight: 1.1, darkeningOpacity: 16,
      }, patternSeed: 52788, scale: 8.75, stretch: 1.5, warp: 0,
      height: 0.189076834862385, fractures: 0, crackWidth: 0.01, erosion: 0,
      detail: 0, dirt: 0, capDepth: 3.6, capOpacity: 40, stain: 0.27,
      waterlineHeight: 0.4, waterlineDistortion: 99, waterlineOpacity: 14,
      colorVariation: 0.57, warmth: 0.38, pixelSize: 0,
      tileSize: 32, blendSharpness: 4, rotation: -8, offsetX: 0, offsetY: 0,
      rimReach: 1, rimNoise: 0,
    } as const;
    expect(cliffSettingsFromParameters(new URLSearchParams())).toEqual(approved);
    expect(cliffSettingsFromParameters(new URLSearchParams('rockEdgeAccents=1'))).toEqual(approved);
    expect(cliffSettingsFromParameters(cliffParameters(approved))).toEqual(approved);
    expect(cliffSettingsFromParameters(new URLSearchParams('rockBandSeed=35')).mode).toBe('layers');
    expect(cliffSettingsFromParameters(new URLSearchParams('rockMode=volume&rockBandSeed=35')).mode).toBe('volume');
  });
  it('round-trips soil cap opacity and volume waterline settings independently of the layers', () => {
    const settings = cliffSettingsFromParameters(new URLSearchParams('rockCapOpacity=45&rockWaterlineHeight=-1.5&rockWaterlineDistortion=0&rockWaterlineOpacity=32'));
    expect(settings).toMatchObject({ capDepth: 3.6, capOpacity: 45, waterlineHeight: -1.5,
      waterlineDistortion: 0, waterlineOpacity: 32 });
    expect(settings.layers).toEqual(DEFAULT_CLIFF_SETTINGS.layers);
    expect(cliffSettingsFromParameters(cliffParameters(settings))).toEqual(settings);
    for (const invalid of ['rockCapOpacity=-1', 'rockCapOpacity=1000', 'rockWaterlineHeight=13',
      'rockWaterlineHeight=-6', 'rockWaterlineDistortion=-1', 'rockWaterlineDistortion=101',
      'rockWaterlineDistortion=0&rockWaterlineDistortion=60', 'rockWaterlineOpacity=NaN',
      'rockWaterlineOpacity=0&rockWaterlineOpacity=1']) {
      expect(() => cliffSettingsFromParameters(new URLSearchParams(invalid))).toThrow();
    }
  });
  it('round-trips the simplified controls and migrates legacy darkening settings', () => {
    const params = new URLSearchParams('rockBaseColor=%23ff3344&rockBandCount=6&rockBandSeed=34&rockBandContrast=75&rockBandNoise=62&rockDarkeningHeight=11.5&rockDarkeningOpacity=55');
    const settings = cliffSettingsFromParameters(params);
    expect(settings.layers).toEqual({ baseColor: '#FF3344', count: 6, seed: 34, contrast: 75, bandNoise: 62,
      darkeningHeight: 11.5, darkeningOpacity: 55 });
    expect(cliffSettingsFromParameters(cliffParameters(settings))).toEqual(settings);
    const legacy = cliffSettingsFromParameters(new URLSearchParams('rockBaseColor=%23ff3344&rockBand1Width=0&rockBandBend=50&rockWaterlineBreakup=30&rockDarkeningOffset=-6&rockUnderwaterDarkening=55'));
    expect(legacy.layers).toEqual({ ...DEFAULT_CLIFF_SETTINGS.layers, baseColor: '#FF3344', darkeningHeight: -5, darkeningOpacity: 55 });
    expect(cliffParameters(legacy).toString()).not.toMatch(/rockUnderwaterDarkening|rockDarkeningOffset|rockBandBend|rockWaterlineBreakup/);
    expect(cliffSettingsFromParameters(new URLSearchParams('rockDarkeningOffset=2.5')).layers.darkeningHeight).toBe(2.5);
    expect(cliffSettingsFromParameters(new URLSearchParams('rockDarkeningOffset=2.5&rockDarkeningHeight=8')).layers.darkeningHeight).toBe(8);
    for (const invalid of ['rockBaseColor=red', 'rockBandCount=9', 'rockBandCount=0.1', 'rockBandSeed=-1',
      'rockBandSeed=65536', 'rockBandContrast=101', 'rockBandNoise=-1', 'rockBandNoise=101', 'rockBandNoise=0.1',
      'rockBandNoise=1&rockBandNoise=2', 'rockDarkeningHeight=-5.1', 'rockDarkeningHeight=12.1',
      'rockDarkeningHeight=0&rockDarkeningHeight=1', 'rockDarkeningOffset=-6.1',
      'rockDarkeningOpacity=0.5', 'rockBandSeed=1&rockBandSeed=2']) {
      expect(() => cliffSettingsFromParameters(new URLSearchParams(invalid))).toThrow(/rock/);
    }
  });
  it('seeds widths and gaps without changing palette or overlapping bands', () => {
    const layers = DEFAULT_CLIFF_SETTINGS.layers;
    for (let count = 0; count <= MAX_CLIFF_BANDS; count++) {
      const bands = cliffBands({ ...layers, count });
      expect(bands).toHaveLength(count);
      expect(bands).toEqual(cliffBands({ ...layers, count }));
      expect(bands.map(band => band.color)).toEqual(cliffBands({ ...layers, count, seed: layers.seed + 1 }).map(band => band.color));
      for (const [i, { bounds: [start, end] }] of bands.entries()) {
        expect(end).toBeGreaterThan(start);
        if (i > 0) expect(start).toBeGreaterThan(bands[i - 1].bounds[1]);
      }
    }
    const retuned = cliffBands({ ...layers, seed: layers.seed + 1 });
    const bands = cliffBands(layers);
    expect(retuned[0].bounds[1] - retuned[0].bounds[0]).not.toBeCloseTo(bands[0].bounds[1] - bands[0].bounds[0]);
    expect(retuned[1].bounds[0] - retuned[0].bounds[1]).not.toBeCloseTo(bands[1].bounds[0] - bands[0].bounds[1]);
  });
  it('round-trips rim settings and rejects values outside the slider bounds', () => {
    const settings = cliffSettingsFromParameters(new URLSearchParams('rockRimReach=7.25&rockRimNoise=84'));
    expect(settings).toMatchObject({ rimReach: 7.25, rimNoise: 84 });
    expect(cliffSettingsFromParameters(cliffParameters(settings))).toEqual(settings);
    expect(cliffSettingsFromParameters(new URLSearchParams('rockRimReach=7.25&rockRimCoverage=0')).rimReach).toBe(0);
    for (const query of ['rockRimReach=13', 'rockRimNoise=-1', 'rockRimNoise=0&rockRimNoise=1']) {
      expect(() => cliffSettingsFromParameters(new URLSearchParams(query))).toThrow();
    }
  });
  it('keeps cliff ledge accents opt-in and rejects invalid flags', () => {
    expect(cliffEdgeAccentsFromParameters(new URLSearchParams())).toBe(false);
    expect(cliffEdgeAccentsFromParameters(new URLSearchParams('rockEdgeAccents=0'))).toBe(false);
    expect(cliffEdgeAccentsFromParameters(new URLSearchParams('rockEdgeAccents=1'))).toBe(true);
    for (const query of ['rockEdgeAccents=yes', 'rockEdgeAccents=0&rockEdgeAccents=1']) {
      expect(() => cliffEdgeAccentsFromParameters(new URLSearchParams(query))).toThrow(/rockEdgeAccents/);
    }
  });
  it('validates and round-trips independent seabed overrides', () => {
    expect(seabedSettingsFromParameters(new URLSearchParams())).toEqual(DEFAULT_SEABED_SETTINGS);
    const settings = seabedSettingsFromParameters(new URLSearchParams('seaMiddle=%23aabbcc&seaStepShade=180&seaDither=0'));
    expect(settings.colors[3]).toBe('#AABBCC');
    expect(settings.riserShade).toBe(180);
    expect(settings.dither).toBe(0);
    const params = new URLSearchParams('view=2');
    persistSeabedSettings(params, settings);
    expect(seabedSettingsFromParameters(params)).toEqual(settings);
    persistSeabedSettings(params, DEFAULT_SEABED_SETTINGS);
    expect(params.toString()).toBe('view=2');
    for (const invalid of ['seaDeep=red', 'seaOuter=%23123', 'seaStepShade=201', 'seaStepShade=-1', 'seaDither=0.5', 'seaDither=0&seaDither=1']) {
      expect(() => seabedSettingsFromParameters(new URLSearchParams(invalid))).toThrow();
    }
  });
  it('keeps one beach reach control and resets it independently of other materials', () => {
    expect(BEACH_FIELDS.map(([field, , , min, max]) => [field, min, max]))
      .toEqual([['reach', 0, 100]]);
    expect(beachSettingsFromParameters(new URLSearchParams())).toEqual(DEFAULT_BEACH_SETTINGS);
    const params = new URLSearchParams('view=2&seaDither=50&beachWet=%23746251&beachColor=%2312abef&beachReach=85');
    const settings = beachSettingsFromParameters(params);
    expect(settings).toEqual({
      colors: ['#746251', BEACH_PALETTE[1], BEACH_PALETTE[2], '#12ABEF', BEACH_PALETTE[4], SIMPLE_SAND_COLOR], reach: 85,
    });
    expect(beachStyleFromParameters(params)).toBe('banded');
    persistBeachSettings(params, settings, 'simple');
    expect(beachStyleFromParameters(params)).toBe('simple');
    expect(beachSettingsFromParameters(params)).toEqual(settings);
    persistBeachSettings(params, DEFAULT_BEACH_SETTINGS, 'simple');
    expect(params.toString()).toBe('view=2&seaDither=50');
    for (const invalid of ['beachColor=red', 'beachPale=%23abcd', 'beachColor=%23abcdef&beachColor=%23123456',
      'beachReach=0.5', 'beachReach=0&beachReach=1', 'beachMinReach=80&beachMaxReach=20']) {
      expect(() => beachSettingsFromParameters(new URLSearchParams(invalid))).toThrow();
    }
    for (const [, , key, min, max] of BEACH_FIELDS) {
      for (const value of [min - 1, max + 1]) {
        expect(() => beachSettingsFromParameters(new URLSearchParams({ [key]: String(value) }))).toThrow(`Invalid ${key}.`);
      }
    }
  });
  it('defaults to one-color sand and preserves the original reference on request', () => {
    expect(beachStyleFromParameters(new URLSearchParams())).toBe('simple');
    const params = new URLSearchParams('beachSand=%23f4dfb6');
    const settings = beachSettingsFromParameters(params);
    expect(settings.colors.at(-1)).toBe('#F4DFB6');
    persistBeachSettings(params, settings, 'banded');
    expect(beachStyleFromParameters(params)).toBe('banded');
    expect(beachSettingsFromParameters(params)).toEqual(settings);
    for (const query of ['beachStyle=plain', 'beachStyle=simple&beachStyle=banded']) {
      expect(() => beachStyleFromParameters(new URLSearchParams(query))).toThrow(/beachStyle/);
    }
  });
  it('ignores retired beach recipe parameters, even alongside a zero reach', () => {
    const params = new URLSearchParams('beachReach=0&beachEdgeOffset=-8&textureWarp=9&textureDetail=3.5&beachDry=red');
    expect(beachSettingsFromParameters(params)).toEqual({ ...DEFAULT_BEACH_SETTINGS, reach: 0 });
  });
  it('migrates saved reach ranges to one percentage without overriding newer links', () => {
    const params = new URLSearchParams('beachMinReach=20&beachMaxReach=85');
    const settings = beachSettingsFromParameters(params);
    expect(settings.reach).toBe(85);
    persistBeachSettings(params, settings, 'simple');
    expect(params.toString()).toBe('beachReach=85');
    expect(beachSettingsFromParameters(new URLSearchParams('beachMaxReach=0')).reach).toBe(0);
    expect(beachSettingsFromParameters(new URLSearchParams('beachMinReach=40')).reach).toBe(40);
    expect(beachSettingsFromParameters(new URLSearchParams('beachMaxReach=70&beachReach=50')).reach).toBe(50);
  });
  it('uses only authored shore-connected sand at full reach', () => {
    const width = 36, height = 25, outline = new Uint8Array(width * height * 4);
    const offset = (x: number, y: number) => (y * width + x) * 4;
    for (let y = 2; y < 23; y++) for (let x = 2; x < 34; x++) {
      outline[offset(x, y)] = 255;
      if (x >= 6 && x <= 26 && y < (x >= 9 && x <= 24 ? 7 : 3)) outline[offset(x, y) + 1] = 255;
    }
    outline[offset(30, 10) + 1] = 255;
    const { pixels } = createBeachFrontage(outline, width, height, 2);
    for (let i = 0; i < outline.length; i += 4) {
      const expected = outline[i + 1] && i !== offset(30, 10) ? 255 : 0;
      expect(pixels[i + 3]).toBe(expected);
    }
    expect(pixels[offset(6, 2) + 1]).toBeLessThan(pixels[offset(16, 2) + 1]);
    expect(pixels[offset(26, 2) + 1]).toBe(pixels[offset(6, 2) + 1]);
  });
  it('measures reach against the local depth of equally long beaches', () => {
    const width = 52, height = 24, outline = new Uint8Array(width * height * 4);
    const offset = (x: number, y: number) => (y * width + x) * 4;
    for (let y = 2; y < 22; y++) for (let x = 1; x < 51; x++) {
      const i = offset(x, y);
      outline[i] = 255;
      if ((x >= 4 && x < 22 && y < 4) || (x >= 29 && x < 47 && y < 8)) outline[i + 1] = 255;
    }
    outline[offset(12, 8) + 1] = 255;
    const { pixels, range } = createBeachFrontage(outline, width, height, 2);
    const depth = (x: number) => (pixels[offset(x, 2)] + pixels[offset(x, 2) + 1]) / 255 * range - 1;
    expect(depth(12)).toBeCloseTo(4, 1);
    expect(depth(37)).toBeCloseTo(12, 1);
    expect(pixels[offset(25, 2) + 3]).toBe(0);
    const fractionAt = (x: number, y: number) => {
      const i = offset(x, y);
      const fromWater = pixels[i] / 255 * range - 1;
      const toGrass = pixels[i + 1] / 255 * range;
      return fromWater / (fromWater + toGrass);
    };
    expect(fractionAt(12, 3)).toBeGreaterThan(0.5);
    expect(fractionAt(37, 3)).toBeLessThan(0.5);
    expect(fractionAt(37, 6)).toBeGreaterThan(0.5);
  });
  it('keeps water and inland grass out of a one-cell-wide beach', () => {
    const width = 40, height = 40, outline = new Uint8Array(width * height * 4);
    for (let y = 1; y < 39; y++) for (let x = 1; x < 39; x++) {
      const i = (y * width + x) * 4;
      outline[i] = 255;
      if (y === 1) outline[i + 1] = 255;
    }
    const { pixels: field } = createBeachFrontage(outline, width, height, 2);
    const offset = (x: number, y: number) => (y * width + x) * 4;
    expect(field[offset(20, 0) + 3]).toBe(0);
    expect(field[offset(20, 1) + 3]).toBe(255);
    expect(field[offset(20, 2) + 3]).toBe(0);
    expect(field[offset(20, 4) + 3]).toBe(0);
  });
});
