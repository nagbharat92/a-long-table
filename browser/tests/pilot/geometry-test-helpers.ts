import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';

export const geometryTab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
export const geometryPanel = (page: Page, name: 'Texturing' | 'Composition') =>
  page.getByRole('tabpanel', { name, exact: true });
export const geometryImport = (page: Page, mode: 'Texturing' | 'Composition') =>
  geometryPanel(page, mode).getByLabel('Import PNGs', { exact: true });
export const artworkOption = (page: Page, mode: 'Texturing' | 'Composition', filename: string, status: 'Preparing' | 'Ready' | 'Needs review') =>
  geometryPanel(page, mode).getByRole('listbox', { name: 'Artwork library' })
    .getByRole('option', { name: `${filename} ${status}`, exact: true });
export const advancedCorrections = (page: Page) =>
  geometryPanel(page, 'Texturing').locator('details').filter({ has: page.locator('summary').filter({ hasText: /^Advanced corrections$/ }) });

export async function openAdvancedCorrections(page: Page) {
  const advanced = advancedCorrections(page);
  const summary = advanced.getByText('Advanced corrections', { exact: true });
  await expect(summary).toBeVisible();
  if (!(await advanced.evaluate(node => (node as HTMLDetailsElement).open))) await summary.click();
  await expect(advanced).toHaveJSProperty('open', true);
}

export async function downloadGeometryReference(page: Page, label = 'Export canonical geometry reference') {
  await openAdvancedCorrections(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: label, exact: true }).click(),
  ]);
  const path = await download.path();
  if (!path) throw new Error(`Missing download for ${label}`);
  return readFile(path);
}

export async function tintGeometryReference(page: Page, png: Buffer) {
  const pngBase64 = await page.evaluate(async data => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(data)], { type: 'image/png' }));
    try {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = 'rgba(25, 117, 153, 0.6)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png').split(',')[1];
    } finally { bitmap.close(); }
  }, [...png]);
  return Buffer.from(pngBase64, 'base64');
}
