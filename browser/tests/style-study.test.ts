import { describe, expect, it } from 'vitest';
import { resolveRoute, routeTitle } from '../src/pilot/directory';
import { STYLE_STUDY_SEED, styleStudyParameters } from '../src/style-study/settings';

describe('isolated island style study', () => {
  it('resolves separately without changing the existing island route', () => {
    expect(resolveRoute('/style', new URLSearchParams())).toBe('style');
    expect(routeTitle('style')).toBe('Style');
    expect(resolveRoute('/island', new URLSearchParams())).toBe('island');
    expect(resolveRoute('/', new URLSearchParams())).toBe('home');
  });

  it('enables the current environment baseline without changing input parameters', () => {
    const input = new URLSearchParams();
    expect(Object.fromEntries(styleStudyParameters(input))).toEqual({
      seed: String(STYLE_STUDY_SEED), mainRoad: '1', clouds: '1', cloudReflections: '1', foliage: '1',
    });
    expect(input.size).toBe(0);
  });

  it('preserves explicit opt-outs and comparison settings', () => {
    const input = new URLSearchParams('seed=902486&mainRoad=0&clouds=0&cloudReflections=0&foliage=0&view=2&water=still&cloudMotion=still');
    expect(styleStudyParameters(input).toString()).toBe(input.toString());
  });

  it.each(['seed', 'mainRoad', 'clouds', 'cloudReflections', 'foliage'])('rejects duplicate %s settings', key => {
    expect(() => styleStudyParameters(new URLSearchParams(`${key}=1&${key}=0`))).toThrow(`Duplicate ${key}.`);
  });
});
