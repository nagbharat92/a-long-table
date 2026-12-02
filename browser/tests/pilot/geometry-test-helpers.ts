import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';

export const geometryTab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
export const waitForFullGeometry = (page: Page) =>
  expect(page.getByRole('img', { name: 'Reference geometry', exact: true })).not.toHaveAttribute('data-interactive-preview');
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
export const terrainRoleNames = ['Top', 'Middle', 'Bottom'] as const;
export type TerrainRoleName = typeof terrainRoleNames[number];
export type TerrainCompositionSnapshot = {
  assignments: Record<string, string>;
  layerAssignments: Record<string, Record<number, string>>;
  selected?: string;
  selectedSet: string;
  sets: { id: string; name: string; roles: Partial<Record<Lowercase<TerrainRoleName>, string | null>>; complete: boolean }[];
  entries: { id: string; name: string; status: string }[];
};
export const terrainSetSelect = (page: Page) =>
  geometryPanel(page, 'Composition').getByRole('combobox', { name: 'Terrain set', exact: true });
export const terrainRole = (page: Page, name: TerrainRoleName) =>
  geometryPanel(page, 'Composition').getByRole('combobox', { name, exact: true });
export const shuffleTerrainSets = (page: Page) =>
  geometryPanel(page, 'Composition').getByRole('button', { name: 'Shuffle sets', exact: true });
export const applyTerrainSetToAll = (page: Page) =>
  geometryPanel(page, 'Composition').getByRole('button', { name: 'Apply to all', exact: true });

export async function chooseTerrainArtwork(page: Page, roles: Partial<Record<TerrainRoleName, string>>) {
  for (const role of terrainRoleNames) {
    const label = roles[role];
    if (label !== undefined) await terrainRole(page, role).selectOption({ label });
  }
}

export async function createTerrainSet(page: Page, name: string, roles: Partial<Record<TerrainRoleName, string>> = {}) {
  const [dialogType] = await Promise.all([
    page.waitForEvent('dialog').then(async dialog => {
      await dialog.accept(name);
      return dialog.type();
    }),
    geometryPanel(page, 'Composition').getByRole('button', { name: 'New set', exact: true }).click(),
  ]);
  expect(dialogType).toBe('prompt');
  await expect(terrainSetSelect(page).locator('option:checked')).toContainText(name);
  await chooseTerrainArtwork(page, roles);
  return terrainSetSelect(page).inputValue();
}
export const artworkLibrary = (page: Page, mode: 'Texturing' | 'Composition') =>
  geometryPanel(page, mode).getByRole('list', { name: 'Artwork library', exact: true });
export const artworkChoice = (page: Page, mode: 'Texturing' | 'Composition', filename: string, status: 'Preparing' | 'Ready' | 'Needs review') =>
  artworkLibrary(page, mode).getByRole('button', { name: `${filename} ${status}`, exact: true });
export const artworkRemove = (page: Page, mode: 'Texturing' | 'Composition', filename: string) =>
  artworkLibrary(page, mode).getByRole('button', { name: `Remove ${filename}`, exact: true });
export const geometryDisclosure = (page: Page, panel: 'Geometry' | 'Texturing' | 'Composition', name: string) =>
  geometryPanel(page, panel).locator('summary').and(page.getByText(name, { exact: true })).locator('..');
export const advancedCorrections = (page: Page) => geometryDisclosure(page, 'Texturing', 'Advanced corrections');

async function openDisclosure(disclosure: ReturnType<typeof geometryDisclosure>) {
  const summary = disclosure.locator(':scope > summary');
  await expect(summary).toBeVisible();
  if (!(await disclosure.evaluate(node => (node as HTMLDetailsElement).open))) await summary.click();
  await expect(disclosure).toHaveJSProperty('open', true);
}

export const openGeometryDisclosure = (page: Page, name: 'Bevel' | 'Water' | 'Geometry information') =>
  openDisclosure(geometryDisclosure(page, 'Geometry', name));
export const openAdvancedCorrections = (page: Page) => openDisclosure(advancedCorrections(page));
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

export async function tintGeometryReference(page: Page, png: Buffer, tint = 'rgba(25, 117, 153, 0.6)', opacity = 1) {
  const pngBase64 = await page.evaluate(async ({ data, tint, opacity }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(data)], { type: 'image/png' }));
    try {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d')!;
      ctx.globalAlpha = opacity;
      ctx.drawImage(bitmap, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png').split(',')[1];
    } finally { bitmap.close(); }
  }, { data: [...png], tint, opacity });
  return Buffer.from(pngBase64, 'base64');
}
