import { existsSync, readFileSync } from 'node:fs';
import { chromium, type Browser, type Page } from '@playwright/test';
import ts from 'typescript';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { defaultLighting, type LightingSettings, type LitSprite } from '../src/character-registration/lighting';
import type { createCharacterOcclusion } from '../src/character-registration/occlusion';

type TestWindow = Window & { createCharacterOcclusion?: typeof createCharacterOcclusion };

// Canvas pixel tests use Chromium when installed (CI installs it before running npm test).
describe.skipIf(!existsSync(chromium.executablePath()))('character occlusion on Canvas 2D', () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = await chromium.launch();
    page = await browser.newPage();
    const source = readFileSync(new URL('../src/character-registration/occlusion.ts', import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
    await page.addScriptTag({ type: 'module', content: `${outputText}\nwindow.createCharacterOcclusion = createCharacterOcclusion;` });
  });
  beforeEach(async () => {
    await page.waitForFunction(() => typeof (window as TestWindow).createCharacterOcclusion === 'function');
  });
  afterAll(async () => { await browser?.close(); });

  it('only darkens where the soft pose silhouette reaches and preserves byte-exact alpha in draft and full quality', async () => {
    const result = await page.evaluate(async settings => {
      const makeCanvas = (width: number, height: number) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        return canvas.getContext('2d')!;
      };
      const art = makeCanvas(150, 100);
      art.fillStyle = '#d6a64d';
      art.fillRect(4, 3, 140, 88);
      art.fillStyle = '#af561778';
      art.fillRect(4, 91, 140, 7);
      art.clearRect(51, 30, 8, 9);
      const pose = makeCanvas(145, 92);
      pose.fillRect(26, 13, 19, 56);
      pose.fillRect(45, 28, 72, 12);
      pose.fillRect(92, 40, 25, 30);
      pose.fillRect(0, 0, 1, 1); // The bounding box is not a silhouette.
      const receiver: LitSprite = { image: await createImageBitmap(art.canvas), root: { x: 0, y: 0, z: 0 },
        depth: 0, anchor: { x: 161.125, y: 6.25 }, pivot: { x: 0, y: 0 }, feet: [], scale: 1, across: -1 };
      const blocker: LitSprite = { ...receiver, image: await createImageBitmap(pose.canvas), root: { x: 0.6, y: 0.2, z: 0 },
        depth: 0.38, anchor: { x: 14.5, y: 17.5 }, across: 1 };
      const ao = (window as TestWindow).createCharacterOcclusion!();

      return [{ density: 1.375, draft: true }, { density: 4.875, draft: false }].map(({ density, draft }) => {
        const width = Math.ceil(166 * density), height = Math.ceil(110 * density);
        const base = makeCanvas(width, height), lit = makeCanvas(width, height);
        for (const ctx of [base, lit]) ctx.setTransform(density, 0, 0, density - 0.125, 0.25, 0.5);
        base.save();
        base.translate(receiver.anchor.x, receiver.anchor.y);
        base.scale(receiver.across, receiver.scale);
        base.drawImage(receiver.image, 0, 0);
        base.restore();
        const rendered = ao(lit, receiver, [receiver, blocker], 68, settings, draft);
        const a = base.getImageData(0, 0, width, height).data;
        const b = lit.getImageData(0, 0, width, height).data;
        const samples = [];
        let alphaDifferences = 0, unlitDifferences = 0, darkened = 0, brightened = 0;
        for (let i = 0; i < a.length; i += 4) {
          const x = (i / 4) % width / density, y = Math.floor(i / 4 / width) / density;
          if (a[i + 3] !== b[i + 3]) {
            alphaDifferences++;
            if (samples.length < 20) samples.push([x, y, a[i + 3], b[i + 3]]);
          }
          if ((x > 150 || y > 105) && (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2])) unlitDifferences++;
          if (b[i] < a[i]) darkened++;
          if (b[i] > a[i]) brightened++;
        }
        return { rendered, alphaDifferences, unlitDifferences, darkened, brightened, transform: lit.getTransform().a, samples };
      });
    }, defaultLighting);
    for (const [i, fixture] of result.entries()) {
      expect(fixture).toMatchObject({ rendered: true, alphaDifferences: 0, unlitDifferences: 0, brightened: 0, samples: [],
        transform: [1.375, 4.875][i] });
      expect(fixture.darkened).toBeGreaterThan(100);
    }
  });

  it('respects world XY, depth ties and signed pose placement without self-occlusion', async () => {
    const result = await page.evaluate(async settings => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 100;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ddd';
      ctx.fillRect(0, 0, 100, 100);
      const image = await createImageBitmap(canvas);
      ctx.clearRect(0, 0, 100, 100);
      ctx.fillRect(15, 30, 18, 30);
      const pose = await createImageBitmap(canvas);
      const receiver: LitSprite = { image, root: { x: 0, y: 0, z: 0 }, depth: 0, pivot: { x: 50, y: 0 },
        anchor: { x: 50, y: 0 }, scale: 1, across: 1, feet: [] };
      const blocker: LitSprite = { ...receiver, image: pose, root: { x: 0.45, y: 0.52, z: 0 } };
      const ao = (window as TestWindow).createCharacterOcclusion!();
      const render = (sprites: LitSprite[], patch?: Partial<LightingSettings['occlusion']>) => {
        ctx.clearRect(0, 0, 100, 100);
        const rendered = ao(ctx, receiver, sprites, 60, { ...settings, occlusion: { ...settings.occlusion, ...patch } }, false);
        const pixels = ctx.getImageData(0, 0, 100, 100).data;
        const red = (x: number, y: number) => pixels[4 * (y * 100 + x)];
        return { rendered, left: red(24, 45), right: red(75, 45), far: red(50, 90), softEdge: red(35, 45) };
      };
      return {
        alone: render([receiver, receiver]),
        disabled: render([receiver, blocker], { enabled: false }),
        outOfRadius: render([receiver, { ...blocker, root: { x: 0.4, y: 2, z: 0 } }]),
        smallerRadius: render([receiver, blocker], { radius: 0.5 }),
        rear: render([receiver, { ...blocker, depth: -1 }]),
        tie: render([receiver, blocker]),
        reversedOrder: render([blocker, receiver]),
        front: render([receiver, { ...blocker, depth: 1 }]),
        mirrored: render([receiver, { ...blocker, across: -1 }]),
        sharp: render([receiver, blocker], { softness: 0 }),
        steeper: render([receiver, blocker], { falloff: 4 }),
      };
    }, defaultLighting);
    for (const value of [result.alone, result.disabled, result.outOfRadius, result.smallerRadius, result.rear]) {
      expect(value).toEqual({ rendered: false, left: 0, right: 0, far: 0, softEdge: 0 });
    }
    expect(result.tie).toEqual(result.reversedOrder);
    expect(result.tie).toMatchObject({ rendered: true, right: 221, far: 221 });
    expect(result.front.left).toBeLessThan(result.tie.left);
    expect(result.tie.left).toBeLessThan(221);
    expect(result.mirrored).toMatchObject({ left: result.tie.right, right: result.tie.left });
    expect(result.tie.softEdge).toBeLessThan(result.sharp.softEdge);
    expect(result.tie.left).toBeLessThan(result.steeper.left);
    expect(result.steeper.left).toBeLessThan(221);
  });
});
