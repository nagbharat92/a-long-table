import { describe, expect, it } from 'vitest';
import { studyTitle } from '../src/pilot/title';
import { routeTitle } from '../src/pilot/directory';

describe('short study titles', () => {
  it.each([
    ['water', 'Water'], ['uplands', 'Uplands'], ['textures', 'Textures'], ['style', 'Style'],
  ])('names %s without project branding', (route, title) => {
    expect(studyTitle(route)).toBe(title);
  });
  it('preserves directory names and has a readable future-demo fallback', () => {
    expect(routeTitle('island')).toBe('Island Explorer');
    expect(routeTitle('home')).toBe('a long table');
    expect(studyTitle('new-material_demo')).toBe('New Material Demo');
    expect(studyTitle('future', 'Terrain Lab')).toBe('Terrain Lab');
    expect(studyTitle('play')).toBe('Play');
    expect(studyTitle('constructor')).toBe('Constructor');
  });
});
