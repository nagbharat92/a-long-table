import { expect, test } from '@playwright/test';

test('Random keeps the normal Island Explorer coastline for a Base shapes channel seed', async ({ page }) => {
  const seed = 381452;
  await page.addInitScript(() => {
    let pending = true;
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = array => {
      if (pending && array instanceof Uint32Array && array.length === 1) {
        pending = false;
        array[0] = 381452;
        return array;
      }
      return random(array);
    };
  });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const settings = '&projection=plan&water=still';
  await page.goto(`/#/island?seed=${seed}${settings}`);
  const canvas = page.locator('[data-island-surface="true"]');
  await expect(canvas).toHaveAttribute('data-projection', 'plan');
  const pixels = () => canvas.evaluate(node => (node as HTMLCanvasElement).toDataURL());
  const baseline = await pixels();
  await page.goto(`/#/island?seed=902479${settings}`);
  const random = page.getByRole('button', { name: 'Generate random island', exact: true });
  await random.click();
  await expect(canvas).toHaveAttribute('data-seed', String(seed));
  await expect(page).toHaveURL(new RegExp(`[?&]seed=${seed}(?:&|$)`));
  expect(await pixels()).toBe(baseline);
  expect(errors).toEqual([]);
});
