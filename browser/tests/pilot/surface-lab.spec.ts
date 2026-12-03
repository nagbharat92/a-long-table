import { expect, test, type Page } from '@playwright/test';

type SurfaceState = {
  settings: { seed: number; enabled: boolean; brightness: number; saturation: number; hue: number };
  colours: unknown[];
  tileCount: number;
  blockCount: number;
  mode: string;
  experiment: { showMask: boolean; noise?: { seed: number; type: string; frequency: number; octaves: number } };
  render: { draft: boolean; version: number; maskReady: boolean };
};
const state = (page: Page) => page.evaluate(() => window.__pilot?.snapshot() as SurfaceState | undefined);

test('isolates deterministic colour variation on the registered flat grass grid', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, deviceScaleFactor: 2, viewport: { width: 1440, height: 960 } });
  try {
    const page = await context.newPage();
    await page.goto('./#/surface-lab');
    const canvas = page.getByRole('img', { name: /49 grass tiles/ });
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    const brightness = inspector.getByRole('slider', { name: 'Brightness' });
    const saturation = inspector.getByRole('slider', { name: 'Saturation' });
    const hue = inspector.getByRole('slider', { name: 'Hue' });
    const toggle = inspector.getByRole('checkbox', { name: 'Enable colour modulation' });
    const reset = inspector.getByRole('button', { name: 'Reset', exact: true });
    const fullAfter = async (version: number) => expect.poll(async () => {
      const render = (await state(page))?.render;
      return !!render && render.version > version && !render.draft;
    }).toBe(true);
    const image = () => canvas.evaluate(async (el: HTMLCanvasElement) => {
      const pixels = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data;
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', pixels));
      return `${el.width}×${el.height}:${digest.join('.')}`;
    });
    await fullAfter(0);
    await expect(page.getByRole('tab')).toHaveCount(3);
    await expect(inspector.getByRole('slider')).toHaveCount(3);
    const baseline = (await state(page))!;
    expect(baseline).toMatchObject({ tileCount: 49, blockCount: 49,
      settings: { seed: 902479, enabled: true, brightness: 11, saturation: 9, hue: 3 } });
    expect(await canvas.evaluate((el: HTMLCanvasElement) => el.width / el.clientWidth)).toBe(2);
    const defaultImage = await image();
    let version = (await state(page))!.render.version;
    await toggle.uncheck();
    await fullAfter(version);
    const original = await image();
    expect(original).not.toBe(defaultImage);
    await expect(brightness).toBeDisabled();
    await expect(brightness).toHaveValue('11');
    version = (await state(page))!.render.version;
    await toggle.check();
    await fullAfter(version);
    expect(await image()).toBe(defaultImage);
    version = (await state(page))!.render.version;
    await brightness.press('Home');
    await saturation.press('Home');
    await hue.press('Home');
    await fullAfter(version);
    expect(await image()).toBe(original);
    version = (await state(page))!.render.version;
    await saturation.press('End');
    await fullAfter(version);
    const saturated = await image();
    expect(saturated).not.toBe(original);
    version = (await state(page))!.render.version;
    await saturation.press('Home');
    await hue.press('End');
    await fullAfter(version);
    const shifted = await image();
    expect(shifted).not.toBe(original);
    expect(shifted).not.toBe(saturated);
    version = (await state(page))!.render.version;
    await brightness.press('End');
    await saturation.press('End');
    await fullAfter(version);
    expect(await image()).not.toBe(shifted);
    await page.getByRole('button', { name: 'Shuffle variation' }).click();
    const shuffled = (await state(page))!;
    expect(shuffled.settings.seed).toBe(902480);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await fullAfter(shuffled.render.version);
    expect((await state(page))!.colours).toEqual(shuffled.colours);
    version = (await state(page))!.render.version;
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    await fullAfter(version);
    await reset.click();
    expect((await state(page))!.settings).toEqual(baseline.settings);
    expect((await state(page))!.colours).toEqual(baseline.colours);
    await expect.poll(image).toBe(defaultImage);
  } finally { await context.close(); }
});

test('keeps Tile Noise and World Noise independent and shows the sampled top-only mask', async ({ page }) => {
  await page.goto('./#/surface-lab');
  const canvas = page.getByRole('img', { name: /49 grass tiles/ });
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  const panel = () => page.getByRole('tabpanel');
  const toggle = () => panel().getByRole('checkbox', { name: 'Enable effect' });
  const bitmap = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const settle = (mode: string, maskReady: boolean, after = 0) => expect.poll(async () => {
    const actual = await state(page);
    return !!actual && actual.mode === mode && actual.render.maskReady === maskReady &&
      actual.render.version > after && !actual.render.draft;
  }).toBe(true);
  await settle('uniform', false);
  await panel().getByRole('checkbox', { name: 'Enable colour modulation' }).uncheck();
  const original = await bitmap();
  await tab('Tile Noise').click();
  await settle('tile', true);
  const tile = await bitmap();
  expect(tile === original).toBe(false);
  await panel().getByRole('checkbox', { name: 'Show mask' }).check();
  await settle('tile', true);
  const mask = await bitmap();
  expect(mask === tile).toBe(false);
  expect(await canvas.evaluate((el: HTMLCanvasElement) => {
    const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height);
    let grey = 0, coloured = 0;
    for (let p = 0; p < data.length; p += 4) {
      if (!data[p + 3]) continue;
      if (data[p] === data[p + 1] && data[p] === data[p + 2]) grey++;
      else coloured++;
    }
    return grey > coloured && coloured > 0;
  })).toBe(true);
  const seed = await state(page);
  await panel().getByRole('button', { name: 'Shuffle Seed' }).click();
  await settle('tile', true, seed!.render.version);
  const shuffled = (await state(page))!;
  expect(shuffled.experiment.noise).toEqual({ ...seed!.experiment.noise, seed: seed!.experiment.noise!.seed + 1 });
  expect(await bitmap() === mask).toBe(false);
  await panel().getByRole('combobox', { name: 'Noise type' }).selectOption('perlin');
  await expect(panel().getByRole('slider', { name: 'Octaves' })).toHaveCount(0);
  await panel().getByRole('combobox', { name: 'Noise type' }).selectOption('warp');
  await expect(panel().getByRole('slider', { name: 'Warp strength' })).toBeVisible();
  await panel().getByRole('button', { name: 'Shuffle Noise' }).click();
  const changed = (await state(page))!;
  expect(changed.experiment.noise!.type).not.toBe('warp');
  expect(changed.experiment.noise!.seed).toBe(shuffled.experiment.noise!.seed);
  expect(changed.settings).toEqual(shuffled.settings);
  await toggle().uncheck();
  await settle('tile', false);
  expect(await bitmap() === original).toBe(true);
  await tab('World Noise').click();
  await settle('world', true);
  const world = (await state(page))!;
  expect(world.experiment).toMatchObject({ noise: { seed: 902479, type: 'fractal', octaves: 3, frequency: .16 }, showMask: false });
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await settle('world', true, world.render.version);
  expect((await state(page))!.experiment).toEqual(world.experiment);
  await tab('Tile Noise').click();
  await settle('tile', false);
  await expect(toggle()).not.toBeChecked();
  await expect(panel().getByRole('checkbox', { name: 'Show mask' })).toBeChecked();
  expect((await state(page))!.experiment.noise).toEqual(changed.experiment.noise);
  await panel().getByRole('button', { name: 'Reset', exact: true }).click();
  await settle('tile', true);
  expect((await state(page))!.experiment.noise).toMatchObject({ type: 'fractal', octaves: 3, frequency: .45, seed: 902479 });
  await tab('Uniform').click();
  await settle('uniform', false);
  await expect(panel().getByRole('checkbox', { name: 'Enable colour modulation' })).not.toBeChecked();
});

test('keeps the actions in place when settings scroll or the noise family changes', async ({ page }) => {
  await page.goto('./#/surface-lab');
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 700 }]) {
    await page.setViewportSize(viewport);
    await page.getByRole('tab', { name: 'Uniform', exact: true }).click();
    const panel = page.getByRole('tabpanel');
    await expect(panel.getByRole('button', { name: 'Shuffle variation' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Reset', exact: true })).toBeInViewport();

    for (const tab of ['Tile Noise', 'World Noise']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      const family = panel.getByRole('combobox', { name: 'Noise type' });
      const shuffle = panel.getByRole('button', { name: 'Shuffle Noise' });
      const shuffleAll = panel.getByRole('button', { name: 'Shuffle All' });
      const reset = panel.getByRole('button', { name: 'Reset', exact: true });
      await family.selectOption('warp');
      await expect(panel.getByRole('slider', { name: 'Warp strength' })).toBeVisible();
      await expect(shuffle).toBeInViewport();
      await expect(reset).toBeInViewport();
      const box = (await shuffle.boundingBox())!;
      const resetBox = (await reset.boundingBox())!;
      const allBox = (await shuffleAll.boundingBox())!;
      await panel.getByRole('checkbox', { name: 'Show mask' }).evaluate(el => el.scrollIntoView({ block: 'nearest' }));
      expect(await shuffle.boundingBox()).toEqual(box);
      expect(await reset.boundingBox()).toEqual(resetBox);
      expect(await shuffleAll.boundingBox()).toEqual(allBox);
      const clickPoint = [box.x + box.width / 2, box.y + box.height / 2] as const;
      for (let i = 0; i < 3; i++) {
        const previous = await family.inputValue();
        await page.mouse.click(...clickPoint);
        await expect(family).not.toHaveValue(previous);
        expect(await shuffle.boundingBox()).toEqual(box);
        expect(await reset.boundingBox()).toEqual(resetBox);
      }
      const before = (await state(page))!;
      await page.mouse.click(allBox.x + allBox.width / 2, allBox.y + allBox.height / 2);
      const after = (await state(page))!;
      expect(after.experiment.noise!.seed).toBe(before.experiment.noise!.seed + 1);
      expect(after.experiment.noise!.type).not.toBe(before.experiment.noise!.type);
      expect(after.experiment.showMask).toBe(before.experiment.showMask);
      for (const [key, label] of [['brightness', 'Brightness'], ['saturation', 'Saturation'], ['hue', 'Hue']] as const) {
        expect(after.settings[key]).not.toBe(before.settings[key]);
        await expect(panel.getByRole('slider', { name: label, exact: true })).toHaveValue(String(after.settings[key]));
      }
      expect(await shuffleAll.boundingBox()).toEqual(allBox);
    }
  }
});
