import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('outline toggles every tree preview, supports both colors and exports the choice', async ({ page }) => {
  await page.goto('/#/foliage?tab=trees&treeSeed=9');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', { name: 'Pause wind' }).click();
  const toggle = page.getByRole('checkbox', { name: 'Outline', exact: true });
  const darker = page.getByRole('button', { name: 'Darker color', exact: true });
  const black = page.getByRole('button', { name: 'Black', exact: true });
  const read = () => page.locator('.foliage-family canvas').evaluateAll(canvases => canvases.map(node => {
    const canvas = node as HTMLCanvasElement;
    return [...canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data];
  }));
  await expect(toggle).not.toBeChecked();
  await expect(darker).toBeDisabled();
  await expect(black).toBeDisabled();
  const original = await read();
  await toggle.check();
  await expect(darker).toBeEnabled();
  await expect(darker).toHaveAttribute('aria-pressed', 'true');
  const colored = await read();
  expect(colored).toHaveLength(5);
  colored.forEach((pixels, index) => expect(pixels).not.toEqual(original[index]));
  await black.click();
  const outlined = await read();
  outlined.forEach((pixels, index) => expect(pixels).not.toEqual(colored[index]));
  await page.getByRole('checkbox', { name: 'Cast on ground and trees' }).uncheck();
  const unshadowed = await read();
  unshadowed.forEach(pixels => {
    let blackPixels = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index] === 0 && pixels[index + 1] === 0 && pixels[index + 2] === 0 && pixels[index + 3] === 255) blackPixels++;
    }
    expect(blackPixels).toBeGreaterThan(0);
  });
  const recipeDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download recipe', exact: true }).click();
  const recipe = await recipeDownload;
  expect(JSON.parse(await readFile((await recipe.path())!, 'utf8'))).toMatchObject({ outline: true, outlineColor: 1 });
  const pngDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG', exact: true }).click();
  const png = await pngDownload;
  const encoded = (await readFile((await png.path())!)).toString('base64');
  const exported = await page.evaluate(async data => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let black = 0, transparent = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (!pixels[index + 3]) transparent++;
      else if (!pixels[index] && !pixels[index + 1] && !pixels[index + 2]) black++;
    }
    return { width: canvas.width, height: canvas.height, black, transparent };
  }, encoded);
  expect(exported).toMatchObject({ width: 80, height: 176 });
  expect(exported.black).toBeGreaterThan(0);
  expect(exported.transparent).toBeGreaterThan(0);
  await page.getByRole('checkbox', { name: 'Cast on ground and trees' }).check();
  await toggle.uncheck();
  expect(await read()).toEqual(original);
  await page.goto('/#/foliage?tab=bush');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('checkbox', { name: 'Outline', exact: true })).toHaveCount(0);
});
