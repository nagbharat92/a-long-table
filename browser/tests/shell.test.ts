import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('retired standalone shell', () => {
  it('does not retain UI implementation or frozen deployments', () => {
    for (const path of [
      'src/main.ts', 'src/debug.ts', 'src/destinations.ts',
      'src/character-creation.ts', 'src/character-customization.ts',
      'src/island-landform.ts', 'src/island-versions.ts', 'src/island-versions.css',
      'src/landform-study.ts', 'src/landform-study.css', 'src/styles.css',
      'public/versions', 'public/previews', 'tests/capture-previews.mjs',
      'playwright.config.ts', 'playwright.production.config.ts', 'vite.config.ts',
    ]) {
      expect(existsSync(new URL(`../${path}`, import.meta.url)), path).toBe(false);
    }
  });
});

describe('approved character assets', () => {
  for (const name of ['rabbit', 'rabbit-blink']) {
    it(`preserves ${name} at its native size`, () => {
      const bytes = readFileSync(new URL(`../public/assets/${name}.png`, import.meta.url));
      expect(bytes.subarray(1, 4).toString()).toBe('PNG');
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([18, 29]);
    });
  }
});
