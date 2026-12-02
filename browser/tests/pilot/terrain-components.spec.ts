import { expect, test } from '@playwright/test';

test('opens Lowlands with the reviewed preset and renders the 3,648-triangle relief', async ({ page }) => {
  await page.goto('/#/lowlands');
  const proposal = page.getByRole('img', { name: 'Proposed coastline' });
  await expect(proposal).toBeVisible();
  await expect(proposal).toHaveAttribute('data-lowlands-revision', 'v2');
  await expect(proposal).toHaveAttribute('data-relief-triangles', '3648');
  await expect(proposal).toHaveAttribute('data-coast-strait', 'on');
  await expect(page.getByRole('textbox', { name: 'Seed', exact: true })).toHaveValue('902479');
  await expect(page.getByRole('button', { name: 'Oblique' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Split view' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('checkbox', { name: 'Highlight beaches' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Show seabed' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Sun lighting' })).not.toBeChecked();
  await expect(page.getByRole('slider', { name: 'Relief height' })).toHaveAttribute('aria-valuetext', '8 world units');
  await expect(page.getByRole('slider', { name: 'Pixel style' })).toHaveAttribute('aria-valuetext', 'Pixelated');
  await expect(page).not.toHaveURL(/[?&](coastRelief|coastSeabed|coastView)=/);
});

test('a Lowlands draft stays local until published, while pinned consumers stay put', async ({ context, page }) => {
  const consumer = await context.newPage();
  await page.goto('/#/lowlands?seed=381452');
  await consumer.goto('/#/ui?component=side-panel&seed=381452');
  const slider = page.getByRole('slider', { name: 'Relief height' });
  const consumerSlider = consumer.getByRole('slider', { name: 'Relief height' });
  const consumerCanvas = consumer.locator('canvas[data-coast="proposed"]');
  await expect(consumerSlider).toHaveValue('8');
  await slider.fill('9');
  await expect(page).toHaveURL(/[?&]coastRelief=9(?:&|$)/);
  await expect(page).not.toHaveURL(/[?&]hillSpread=/);
  await expect(consumerSlider).toHaveValue('8');
  await page.getByRole('button', { name: 'Publish Lowlands settings' }).click();
  const pinned = page.getByRole('link', { name: 'Open pinned revision' });
  await expect(pinned).toHaveAttribute('href', /lowlandsRevision=published-/);
  await expect(consumerSlider).toHaveValue('8');
  await consumer.reload();
  await expect(consumerSlider).toHaveValue('9');
  await expect(consumerCanvas).toHaveAttribute('data-lowlands-revision', /^published-/);
  await consumer.goto('/#/ui?component=side-panel&seed=381452&lowlandsRevision=v1');
  await expect(consumerSlider).toHaveValue('0');
  await expect(consumerCanvas).toHaveAttribute('data-lowlands-revision', 'v1');
});
