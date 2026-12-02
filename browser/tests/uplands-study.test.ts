import { describe, expect, it } from 'vitest';
import { uplandsStudyParameters, UPLANDS_STUDY_SEED } from '../src/uplands-study/settings';

describe('uplands study starting settings', () => {
  it('starts on the current path-review seed with integration context enabled', () => {
    const parameters = uplandsStudyParameters(new URLSearchParams());
    expect(parameters.get('seed')).toBe(String(UPLANDS_STUDY_SEED));
    for (const key of ['mainRoad', 'clouds', 'cloudReflections', 'cliffMaterial']) expect(parameters.get(key)).toBe('1');
  });

  it('preserves explicit choices, including disabled roads, without modifying its input', () => {
    const source = new URLSearchParams('seed=902498&mainRoad=0&clouds=0&cloudReflections=0&cliffMaterial=0&projection=plan&water=still&view=2');
    const before = source.toString();
    const parameters = uplandsStudyParameters(source);
    expect(parameters.toString()).toBe(before);
    expect(source.toString()).toBe(before);
    expect(uplandsStudyParameters(parameters).toString()).toBe(before);
  });

  it.each(['seed', 'mainRoad', 'clouds', 'cloudReflections', 'cliffMaterial'])('rejects ambiguous duplicate %s settings', key => {
    expect(() => uplandsStudyParameters(new URLSearchParams(`${key}=0&${key}=1`))).toThrow(`Duplicate ${key}.`);
  });
  it.each(['', 'true', '2'])('rejects invalid cliff material setting %j', value => {
    expect(() => uplandsStudyParameters(new URLSearchParams({ cliffMaterial: value }))).toThrow('Cliff material must be 0 or 1.');
  });
});
