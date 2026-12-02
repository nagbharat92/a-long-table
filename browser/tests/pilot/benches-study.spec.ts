import { expect, test } from '@playwright/test';

test('Benches shares the island and viewport toolbar while tabs switch the editing controls', async ({ page }) => {
  await page.goto('/#/benches?coastSplit=1');
  await expect(page).toHaveTitle('Benches');
  const lowlands = page.getByRole('tab', { name: 'Lowlands' });
  const benches = page.getByRole('tab', { name: 'Benches' });
  const relief = page.getByRole('slider', { name: 'Relief height' });
  const canvas = page.getByRole('img', { name: 'Island coastline' });
  const zoomIn = page.getByRole('button', { name: 'Zoom in' });
  const sidebar = page.getByRole('complementary', { name: 'Study controls' });
  const tablist = sidebar.getByRole('tablist');
  const header = sidebar.locator('.p-panel-header');
  const seed = header.getByRole('textbox', { name: 'Seed', exact: true });
  const random = header.getByRole('button', { name: 'Generate random island', exact: true });
  await expect(sidebar.locator('.p-panel-header + [role=tablist]')).toBeVisible();
  await expect(tablist.getByRole('tab')).toHaveText(['Benches', 'Lowlands']);
  await expect(benches).toHaveAttribute('aria-selected', 'true');
  await expect(seed).toBeVisible();
  await expect(random).toBeEnabled();
  const benchPanel = sidebar.getByRole('tabpanel', { name: 'Benches' });
  const limit = benchPanel.getByRole('slider', { name: 'Maximum benches' });
  const rise = benchPanel.getByRole('slider', { name: 'Bench rise' });
  const variation = benchPanel.getByRole('slider', { name: 'Height variation' });
  const inset = benchPanel.getByRole('slider', { name: 'Bench inset' });
  await expect(benchPanel).toBeVisible();
  await expect(limit).toHaveValue('2');
  await expect(canvas).toHaveAttribute('data-bench-count', /^[12]$/);
  await expect(canvas).toHaveAttribute('data-view', '1');
  await expect(rise).toHaveValue('5');
  await expect(rise).toHaveAttribute('min', '1');
  await expect(rise).toHaveAttribute('max', '32');
  await expect(inset).toHaveValue('8');
  await expect(inset).toHaveAttribute('aria-valuetext', '8 world units');
  const renderPixels = () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  const rendered = await renderPixels();
  const uploads = await canvas.getAttribute('data-source-uploads');
  await expect(variation).toHaveValue('16');
  await variation.press('Home');
  await expect(variation).toHaveAttribute('aria-valuetext', 'Off');
  await expect(page).toHaveURL(/[?&]benchHeightVariation=0(?:&|$)/);
  expect(await renderPixels()).not.toBe(rendered);
  await variation.fill('16');
  await expect(page).toHaveURL(/[?&]benchHeightVariation=16(?:&|$)/);
  expect(await renderPixels()).toBe(rendered);
  await expect(inset).toHaveValue('8');
  await inset.press('Home');
  await expect(inset).toHaveValue('0');
  await expect(page).toHaveURL(/[?&]benchInset=0(?:&|$)/);
  const zeroInset = await renderPixels();
  expect(zeroInset).not.toBe(rendered);
  await inset.press('End');
  await expect(inset).toHaveValue('12');
  await expect(page).toHaveURL(/[?&]benchInset=12(?:&|$)/);
  const fullInset = await renderPixels();
  expect(fullInset).not.toBe(zeroInset);
  expect(fullInset).not.toBe(rendered);
  await inset.fill('8');
  await expect(page).toHaveURL(/[?&]benchInset=8(?:&|$)/);
  expect(await renderPixels()).toBe(rendered);
  expect(await canvas.getAttribute('data-source-uploads')).toBe(uploads);
  await limit.fill('0');
  await expect(canvas).toHaveAttribute('data-bench-count', '0');
  await expect(page).toHaveURL(/[?&]benchLimit=0(?:&|$)/);
  expect(await renderPixels()).not.toBe(rendered);
  const flat = await renderPixels();
  await limit.fill('2');
  await expect(canvas).toHaveAttribute('data-bench-count', /^[12]$/);
  expect(await renderPixels()).toBe(rendered);
  const gapsInLowlands = await canvas.evaluate(async (element: HTMLCanvasElement, lowlandsPixels) => {
    const snapshot = document.createElement('canvas');
    snapshot.width = element.width;
    snapshot.height = element.height;
    const context = snapshot.getContext('2d')!;
    context.drawImage(element, 0, 0);
    const raised = context.getImageData(0, 0, snapshot.width, snapshot.height).data;
    const image = new Image();
    image.src = lowlandsPixels;
    await image.decode();
    context.drawImage(image, 0, 0);
    const low = context.getImageData(0, 0, snapshot.width, snapshot.height).data;
    let gaps = 0;
    for (let i = 0; i < low.length; i += 4) {
      if ((low[i] || low[i + 1] || low[i + 2]) && !(raised[i] || raised[i + 1] || raised[i + 2])) gaps++;
    }
    return gaps;
  }, flat);
  expect(gapsInLowlands).toBe(0);
  await rise.press('Home');
  await expect(rise).toHaveValue('1');
  await expect(page).toHaveURL(/[?&]benchRise=1(?:&|$)/);
  expect(await renderPixels()).not.toBe(rendered);
  await expect(canvas).toHaveAttribute('data-bench-count', /^[12]$/);
  await rise.press('End');
  await expect(page).toHaveURL(/[?&]benchRise=32(?:&|$)/);
  expect(await renderPixels()).not.toBe(rendered);
  await rise.fill('5');
  await expect(page).toHaveURL(/[?&]benchRise=5(?:&|$)/);
  expect(await renderPixels()).toBe(rendered);

  await benchPanel.getByText('Cliff shape', { exact: true }).click();
  const taper = benchPanel.getByRole('slider', { name: 'Cliff taper' });
  await expect(taper).toHaveValue('2.25');
  await taper.fill('4');
  await expect(page).toHaveURL(/[?&]benchCliffTaper=4(?:&|$)/);
  expect(await renderPixels()).not.toBe(rendered);
  await taper.fill('2.25');
  await expect(page).toHaveURL(/[?&]benchCliffTaper=2\.25(?:&|$)/);
  expect(await renderPixels()).toBe(rendered);
  await benchPanel.getByText('Seabed', { exact: true }).click();
  const shelfDepth = benchPanel.getByRole('slider', { name: 'Shelf depth' });
  const shelfWidth = benchPanel.getByRole('slider', { name: 'Shelf width' });
  const shelfCount = benchPanel.getByRole('slider', { name: 'Shelf count' });
  await expect(shelfDepth).toHaveValue('1');
  await shelfDepth.fill('3.75');
  await expect(page).toHaveURL(/[?&]benchShelfDepth=3.75(?:&|$)/);
  const withShelves = await renderPixels();
  expect(withShelves).not.toBe(rendered);
  await shelfCount.fill('6');
  await expect(page).toHaveURL(/[?&]benchShelfCount=6(?:&|$)/);
  expect(await renderPixels()).not.toBe(withShelves);
  await shelfCount.fill('2');
  await expect(page).toHaveURL(/[?&]benchShelfCount=2(?:&|$)/);
  expect(await renderPixels()).toBe(withShelves);
  await shelfWidth.fill('24');
  await expect(page).toHaveURL(/[?&]benchShelfWidth=24(?:&|$)/);
  expect(await renderPixels()).not.toBe(withShelves);
  await shelfWidth.fill('18');
  await expect(page).toHaveURL(/[?&]benchShelfWidth=18(?:&|$)/);
  expect(await renderPixels()).toBe(withShelves);
  await shelfWidth.fill('24');
  await expect(page).toHaveURL(/[?&]benchShelfWidth=24(?:&|$)/);
  await limit.fill('0');
  await expect(page).toHaveURL(/[?&]benchLimit=0(?:&|$)/);
  expect(await renderPixels()).toBe(flat);
  await limit.fill('2');
  await expect(page).toHaveURL(/[?&]benchLimit=2(?:&|$)/);

  await expect(relief).toBeHidden();
  await expect(zoomIn).toBeVisible();
  await expect(canvas).toBeVisible();
  await expect(page.locator('.base-coast-label')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Split view' })).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]coastSplit=/);
  const viewport = await page.locator('.p-stage').boundingBox();

  await benches.press('ArrowRight');
  await expect(lowlands).toBeFocused();
  await expect(lowlands).toHaveAttribute('aria-selected', 'true');
  await expect(seed).toBeVisible();
  await expect(random).toBeEnabled();
  expect(await page.locator('.p-stage').boundingBox()).toEqual(viewport);
  await expect(relief).toHaveValue('8');
  const lowlandsPanel = sidebar.getByRole('tabpanel', { name: 'Lowlands' });
  await lowlandsPanel.getByText('Seabed', { exact: true }).click();
  await expect(lowlandsPanel.getByRole('slider', { name: 'Shelf width' })).toHaveValue('18');
  await relief.fill('9');
  await expect(page).toHaveURL(/[?&]coastRelief=9(?:&|$)/);
  await zoomIn.click();
  const scene = await canvas.elementHandle();
  const before = await page.evaluate(() => window.__pilot?.snapshot());

  await benches.click();
  await expect(benches).toHaveAttribute('aria-selected', 'true');
  await expect(limit).toBeVisible();
  await expect(sidebar).toBeVisible();
  await expect(page.getByRole('tabpanel', { name: 'Lowlands' })).toBeHidden();
  await expect(zoomIn).toBeVisible();
  await expect(canvas).toBeVisible();
  expect(await canvas.evaluate((current, original) => current === original, scene)).toBe(true);
  expect(await page.evaluate(() => window.__pilot?.snapshot())).toEqual(before);
  await benches.press('End');
  await expect(lowlands).toBeFocused();
  await expect(lowlands).toHaveAttribute('aria-selected', 'true');
  await expect(relief).toHaveValue('9');
  await expect(zoomIn).toBeVisible();

  await page.goto('/#/lowlands?coastSplit=1');
  await expect(page.getByRole('button', { name: 'Split view' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.base-coast-label')).toHaveText(['Current', 'Proposed']);
  await expect(page.locator('[data-bench-count]')).toHaveCount(0);

  await page.goto('/#/lowlands?view=1');
  const standalone = page.getByRole('img', { name: 'Proposed coastline' });
  await expect(standalone).toHaveAttribute('data-view', '1');
  expect(await standalone.evaluate((element: HTMLCanvasElement) => element.toDataURL())).toBe(flat);
});

test('Bench height variation has no effect when Lowlands relief is off', async ({ page }) => {
  await page.goto('/#/benches?coastRelief=0');
  const canvas = page.getByRole('img', { name: 'Island coastline' });
  const variation = page.getByRole('slider', { name: 'Height variation' });
  const renderPixels = () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  await expect(canvas).toHaveAttribute('data-bench-count', /^[12]$/);
  await expect(variation).toHaveValue('16');
  const varied = await renderPixels();
  await variation.press('Home');
  await expect(page).toHaveURL(/[?&]benchHeightVariation=0(?:&|$)/);
  expect(await renderPixels()).toBe(varied);
});

test('Benches renders without an access cut even when opened from old trial links', async ({ page }) => {
  const route = '/#/benches?seed=902479';
  const canvas = page.getByRole('img', { name: 'Island coastline' });
  const pixels = () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  await page.goto(route);
  await expect(canvas).toHaveAttribute('data-bench-count', /^[12]$/);
  const uncarved = await pixels();
  for (const param of ['benchGully', 'benchTrail']) {
    await page.goto(`${route}&${param}=1`);
    await expect(canvas).toHaveAttribute('data-bench-count', /^[12]$/);
    await expect(page).not.toHaveURL(/[?&](benchGully|benchTrail)=/);
    await expect(page.getByRole('checkbox', { name: /Bench (gully|trail)/i })).toHaveCount(0);
    expect(await pixels()).toBe(uncarved);
  }
});

test('Bench defaults follow the seed without forcing benches onto an unsuitable island', async ({ page }) => {
  await page.goto('/#/benches?seed=7');
  const canvas = page.getByRole('img', { name: 'Island coastline' });
  const pixels = (surface = canvas) => surface.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  const controls = page.getByRole('tabpanel', { name: 'Benches' });
  await expect(canvas).toHaveAttribute('data-bench-count', '1');
  await controls.getByText('Cliff shape', { exact: true }).click();
  await controls.getByText('Seabed', { exact: true }).click();
  for (const [name, value] of [
    ['Maximum benches', '2'], ['Target raised land', '37'], ['Bench rise', '5'],
    ['Height variation', '16'], ['Bench inset', '8'], ['Edge variation', '45'], ['Edge noise scale', '18'],
    ['Cliff taper', '2.25'], ['Ledge depth', '2'], ['Shelf width', '18'], ['Shelf depth', '1'],
    ['Shelf count', '2'], ['Shelf flow', '100'], ['Edge breakup', '100'], ['Reef coverage', '0'], ['Reef gap', '1'],
  ]) {
    await expect(controls.getByRole('slider', { name, exact: true })).toHaveValue(value);
  }
  const raised = await pixels();
  const seed = page.getByRole('textbox', { name: 'Seed', exact: true });
  await seed.fill('902480');
  await seed.press('Enter');
  await expect(canvas).toHaveAttribute('data-bench-count', '0');
  await expect(controls.getByText('No suitable bench sites')).toBeVisible();
  const skipped = await pixels();
  await seed.fill('7');
  await seed.press('Enter');
  await expect(canvas).toHaveAttribute('data-bench-count', '1');
  expect(await pixels()).toBe(raised);

  await page.goto('/#/lowlands?seed=902480&view=1');
  const standalone = page.getByRole('img', { name: 'Proposed coastline' });
  await expect(standalone).toHaveAttribute('data-view', '1');
  expect(await pixels(standalone)).toBe(skipped);
});
