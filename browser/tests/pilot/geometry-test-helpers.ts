import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';

export const geometryTab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
export async function geometrySnapshot<T>(page: Page): Promise<T> {
  const state = await page.evaluate(() => window.__pilot?.snapshot() as T | undefined);
  if (state !== undefined) return state;
  await expect(page.getByRole('img', { name: 'Reference geometry', exact: true })).toBeVisible();
  return page.evaluate(() => window.__pilot?.snapshot() as T);
}
export const geometryPanel = (page: Page, name: 'Geometry' | 'Texturing' | 'Composition') =>
  page.getByRole('tabpanel', { name, exact: true });
export const geometryImport = (page: Page, mode: 'Texturing' | 'Composition') =>
  geometryPanel(page, mode).getByLabel('Import PNGs', { exact: true });
export const artworkOption = (page: Page, mode: 'Texturing' | 'Composition', filename: string, status: 'Preparing' | 'Ready' | 'Needs review') =>
  geometryPanel(page, mode).getByRole('listbox', { name: 'Artwork library' })
    .getByRole('option', { name: `${filename} ${status}`, exact: true });
export const geometryDisclosure = (page: Page, panel: 'Geometry' | 'Texturing' | 'Composition', name: string) =>
  geometryPanel(page, panel).locator('summary').and(page.getByText(name, { exact: true })).locator('..');
export const advancedCorrections = (page: Page) => geometryDisclosure(page, 'Texturing', 'Advanced corrections');

async function openDisclosure(disclosure: ReturnType<typeof geometryDisclosure>) {
  const summary = disclosure.locator(':scope > summary');
  await expect(summary).toBeVisible();
  if (!(await disclosure.evaluate(node => (node as HTMLDetailsElement).open))) await summary.click();
  await expect(disclosure).toHaveJSProperty('open', true);
}

export const openGeometryDisclosure = (page: Page, name: 'Bevel' | 'Elevation' | 'Water' | 'Geometry information') =>
  openDisclosure(geometryDisclosure(page, 'Geometry', name));
export const openAdvancedCorrections = (page: Page) => openDisclosure(advancedCorrections(page));
export const openArtworkActions = (page: Page, panel: 'Texturing' | 'Composition' = 'Composition') =>
  openDisclosure(geometryDisclosure(page, panel, 'Artwork actions'));
export const canonicalExportName = 'Export canonical geometry reference';

export const artworkReference = (page: Page) => page.evaluate(() =>
  (window.__pilot?.snapshot() as { texturing: { reference?: { topology: string; referenceExtrusion: number } } }).texturing.reference,
);

export async function downloadGeometryReference(page: Page) {
  await openAdvancedCorrections(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: canonicalExportName, exact: true }).click(),
  ]);
  const path = await download.path();
  if (!path) throw new Error(`Missing download for ${canonicalExportName}`);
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
