import { expect, test } from '@playwright/test';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { affectedRoutes, startParallelPreview } from '../../dev/parallel-preview/server.mjs';

const scopes = [
  { files: ['character.js'], routes: ['/character'] },
  { files: ['foraging.js'], routes: ['/foraging'] },
];
let root;
let preview;
const widget = page => page.getByRole('complementary', { name: 'Development updates' });

async function edit(file, from, to) {
  const path = join(root, file);
  const source = await readFile(path, 'utf8');
  expect(source).toContain(from);
  await writeFile(path, source.replace(from, to));
}

async function open(page, route) {
  await page.goto(`${preview.url}/#/${route}`);
  await expect(page.getByRole('heading')).toContainText('version one');
  await expect(widget(page).locator('summary')).toHaveText('Updates held');
}

test.beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'parallel-preview-test-'));
  await cp(fileURLToPath(new URL('./fixture/', import.meta.url)), root, { recursive: true });
  preview = await startParallelPreview({ root, port: 0, scopes, configFile: false });
});

test.afterEach(async () => {
  if (preview) await preview.close();
  if (root) await rm(root, { recursive: true });
  preview = undefined;
  root = undefined;
});

test('unknown and mixed dependencies fail closed to shared updates', () => {
  expect(affectedRoutes(['character.js'], scopes)).toEqual(['/character']);
  expect(affectedRoutes(['foraging.js'], scopes)).toEqual(['/foraging']);
  expect(affectedRoutes(['character.js', 'foraging.js'], scopes)).toEqual(['/character', '/foraging']);
  expect(affectedRoutes(['character.js', 'shared.js'], scopes)).toBeNull();
  expect(affectedRoutes([], scopes)).toBeNull();
});

test('character-only changes preserve both sessions and apply only in the chosen tab', async ({ page, context }) => {
  const foraging = await context.newPage();
  await open(page, 'character');
  await open(foraging, 'foraging');
  await page.getByRole('textbox').fill('Character test in progress');
  await foraging.getByRole('textbox').fill('Foraging test in progress');
  const characterToken = await page.evaluate(() => window.sessionToken);
  const foragingToken = await foraging.evaluate(() => window.sessionToken);
  const oldModule = await page.evaluate(() => performance.getEntriesByType('resource')
    .find(entry => /\/assets\/character-.*\.js$/.test(entry.name)).name);
  await edit('character.js', 'version one', 'version two');
  await expect(widget(page).locator('summary')).toHaveText('Update available');
  await expect(widget(foraging).locator('summary')).toHaveText('Updates held');
  await expect(page.getByRole('heading')).toHaveText('Character version one');
  await expect(foraging.getByRole('textbox')).toHaveValue('Foraging test in progress');
  expect(await page.evaluate(() => window.sessionToken)).toBe(characterToken);
  expect(await foraging.evaluate(() => window.sessionToken)).toBe(foragingToken);
  const oldAsset = await page.request.get(oldModule);
  expect(oldAsset.status()).toBe(200);
  expect(await oldAsset.text()).toContain('Character version one');
  await widget(page).getByRole('button', { name: 'Apply update', exact: true }).click();
  await expect(page.getByRole('heading')).toHaveText('Character version two');
  await expect(widget(page).locator('summary')).toHaveText('Updates held');
  await expect(foraging.getByRole('textbox')).toHaveValue('Foraging test in progress');
  expect(await foraging.evaluate(() => window.sessionToken)).toBe(foragingToken);
  await widget(foraging).locator('summary').click();
  await expect(widget(foraging).getByRole('button', { name: 'Apply update', exact: true })).toBeDisabled();
});

test('shared changes stay pending through subsequent feature-only builds and route changes', async ({ page, context }) => {
  const foraging = await context.newPage();
  await open(page, 'character');
  await open(foraging, 'foraging');
  await edit('shared.js', 'version one', 'version two');
  for (const tab of [page, foraging]) {
    await expect(widget(tab).locator('summary')).toHaveText('Update available');
    await expect(tab.locator('#shared')).toHaveText('Shared version one');
  }
  const previousHtml = await (await page.request.get(`${preview.url}/`)).text();
  await edit('character.js', 'version one', 'version two');
  await expect.poll(async () => (await page.request.get(`${preview.url}/`)).text()).not.toBe(previousHtml);
  await expect(widget(foraging).getByRole('button', { name: 'Apply update', exact: true })).toBeEnabled();
  await foraging.evaluate(() => { location.hash = '#/character'; });
  await expect(widget(foraging).locator('summary')).toHaveText('Update available');
  await widget(foraging).getByRole('button', { name: 'Apply update', exact: true }).click();
  await expect(foraging.locator('#shared')).toHaveText('Shared version two');
  await expect(foraging.getByRole('heading')).toHaveText('Character version two');
  await expect(page.locator('#shared')).toHaveText('Shared version one');
});

test('auto-update is opt-in per tab and waits for a hidden tab to become visible', async ({ page, context }) => {
  await page.addInitScript(() => {
    window.previewVisibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { get: () => window.previewVisibility });
  });
  const held = await context.newPage();
  await open(page, 'character');
  await open(held, 'foraging');
  await widget(page).locator('summary').click();
  await widget(page).getByRole('checkbox', { name: 'Hold updates in this tab' }).uncheck();
  await page.evaluate(() => {
    window.previewVisibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const token = await page.evaluate(() => window.sessionToken);
  await edit('shared.js', 'version one', 'version two');
  await expect(widget(page).locator('summary')).toHaveText('Update available');
  expect(await page.evaluate(() => window.sessionToken)).toBe(token);
  await expect(held.locator('#shared')).toHaveText('Shared version one');
  await page.evaluate(() => {
    window.previewVisibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#shared')).toHaveText('Shared version two');
  await expect(widget(page).locator('summary')).toHaveText('Auto-update on');
  await expect(held.locator('#shared')).toHaveText('Shared version one');
});

test('build failures keep the last working preview and recover without reloading held tabs', async ({ page }) => {
  await open(page, 'character');
  const token = await page.evaluate(() => window.sessionToken);
  await edit('character.js', "export const title = 'Character version one';", 'export const title = ;');
  await expect(widget(page).locator('summary')).toHaveText('Preview build failed');
  await expect(widget(page).getByRole('button', { name: 'Apply update', exact: true })).toBeDisabled();
  await expect(page.getByRole('heading')).toHaveText('Character version one');
  expect((await page.request.get(preview.url)).status()).toBe(200);
  await edit('character.js', 'export const title = ;', "export const title = 'Character version two';");
  await expect(widget(page).locator('summary')).toHaveText('Update available');
  await expect(widget(page).getByRole('button', { name: 'Apply update', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.sessionToken)).toBe(token);
  await widget(page).getByRole('button', { name: 'Apply update', exact: true }).click();
  await expect(page.getByRole('heading')).toHaveText('Character version two');
});

test('public asset edits notify held tabs and invalid assets do not return HTML', async ({ page }) => {
  await open(page, 'character');
  await edit('public/note.txt', 'version one', 'version two');
  await expect(widget(page).locator('summary')).toHaveText('Update available');
  expect(await (await page.request.get(`${preview.url}/note.txt`)).text()).toContain('version two');
  expect((await page.request.get(`${preview.url}/missing.js`)).status()).toBe(404);
  const foreign = await page.request.get(preview.url, { headers: { Origin: 'https://example.com' } });
  expect(foreign.status()).toBe(403);
});

test('foraging-only edits do not mark a held character tab as stale', async ({ page, context }) => {
  const character = await context.newPage();
  await open(page, 'foraging');
  await open(character, 'character');
  const token = await character.evaluate(() => window.sessionToken);
  await edit('foraging.js', 'version one', 'version two');
  await expect(widget(page).locator('summary')).toHaveText('Update available');
  await expect(widget(character).locator('summary')).toHaveText('Updates held');
  await widget(page).getByRole('button', { name: 'Apply update', exact: true }).click();
  await expect(page.getByRole('heading')).toHaveText('Foraging version two');
  expect(await character.evaluate(() => window.sessionToken)).toBe(token);
});

test('restarting the preview reconnects without reloading an existing tab', async ({ page }) => {
  await open(page, 'character');
  await page.getByRole('textbox').fill('Keep this test');
  const token = await page.evaluate(() => window.sessionToken);
  const port = Number(new URL(preview.url).port);
  await preview.close();
  await expect(widget(page).locator('summary')).toHaveText('Preview disconnected');
  await edit('character.js', 'version one', 'version two');
  preview = await startParallelPreview({ root, port, scopes, configFile: false });
  await expect(widget(page).locator('summary')).toHaveText('Update available');
  await expect(page.getByRole('textbox')).toHaveValue('Keep this test');
  expect(await page.evaluate(() => window.sessionToken)).toBe(token);
  await widget(page).getByRole('button', { name: 'Apply update', exact: true }).click();
  await expect(page.getByRole('heading')).toHaveText('Character version two');
});

test('update controls fit a narrow viewport and are keyboard operable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await open(page, 'character');
  const summary = widget(page).locator('summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(widget(page).getByRole('checkbox')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  await expect(widget(page).getByRole('checkbox')).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(widget(page).getByRole('button', { name: 'Apply update', exact: true })).toBeInViewport({ ratio: 1 });
});
