import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { affectedRoutes, startParallelPreview } from '../dev/parallel-preview/server.mjs';
import { scopes } from '../dev/parallel-preview/scopes.mjs';

// Each test edits its own disposable project, never the game's live source.
const fixture = {
  'index.html': `<!doctype html>
<html lang="en">
  <head><meta charset="UTF-8"><title>Parallel preview fixture</title></head>
  <body>
    <h1></h1>
    <p id="detail"></p>
    <p id="shared"></p>
    <label>Test note <input aria-label="Test note"></label>
    <script type="module" src="./main.js"></script>
  </body>
</html>`,
  'main.js': `import { shared } from './shared.js';
const routes = {
  ui: () => import('./src/ui-explorer.ts'),
  island: () => import('./src/island-explorer.ts'),
  character: () => import('./character.js'),
  foraging: () => import('./foraging.js'),
};
const mode = location.hash.slice(2).split('?')[0];
const feature = await (routes[mode] ?? routes.character)();
document.querySelector('h1').textContent = feature.title;
document.querySelector('#detail').textContent = feature.detail ?? '';
document.querySelector('#shared').textContent = shared;
window.sessionToken = crypto.randomUUID();`,
  'src/ui-explorer.ts': `import { component } from './ui/button.js';
export const title = 'UI version one';
export const detail = component;`,
  'src/island-explorer.ts': `import { component } from './ui/button.js';
export const title = 'Island version one';
export const detail = component;`,
  'src/ui/button.js': "export const component = 'Button version one';",
  'character.js': "export const title = 'Character version one';",
  'foraging.js': "export const title = 'Foraging version one';",
  'shared.js': "export const shared = 'Shared version one';",
  'public/note.txt': 'Public version one',
  'dist/keep.txt': 'Existing production output',
};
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
  root = fileURLToPath(new URL(`../dev/parallel-preview/.test-run-${randomUUID()}/`, import.meta.url));
  for (const [name, content] of Object.entries(fixture)) {
    const path = join(root, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
  preview = await startParallelPreview({ root, port: 0, scopes, configFile: false });
});

test.afterEach(async () => {
  try {
    if (preview) await preview.close();
  } finally {
    if (root) await rm(root, { recursive: true });
    preview = undefined;
    root = undefined;
  }
});

test('scope mappings keep existing systems shared and match only the UI directory', () => {
  expect(affectedRoutes(['src/ui/button.ts'], scopes)).toEqual(['/ui', '/island']);
  expect(affectedRoutes(['src/ui/nested/panel.css'], scopes)).toEqual(['/ui', '/island']);
  expect(affectedRoutes(['src/ui-explorer.ts'], scopes)).toEqual(['/ui']);
  expect(affectedRoutes(['src/island-explorer.ts'], scopes)).toEqual(['/island']);
  expect(affectedRoutes(['src/ui-explorer.ts', 'src/island-explorer.ts'], scopes)).toEqual(['/ui', '/island']);
  expect(affectedRoutes(['src/ui/button.ts', 'src/island-explorer.ts'], scopes)).toEqual(['/ui', '/island']);
  for (const file of [
    'src/ui-other/button.ts', 'src/ui.ts', 'src/character-explorer.ts',
    'src/foraging-explorer.ts', 'src/navigation-explorer.ts', 'src/render/game-view.ts',
    'src/core/contracts.ts', 'src/main.ts', 'src/styles.css', 'public/note.txt',
  ]) expect(affectedRoutes([file], scopes)).toBeNull();
  expect(affectedRoutes(['src/ui/button.ts', 'src/core/contracts.ts'], scopes)).toBeNull();
  expect(affectedRoutes([], scopes)).toBeNull();
});

test('island-only changes preserve sessions and apply only in the chosen tab', async ({ page, context }) => {
  const ui = await context.newPage();
  await open(page, 'island?seed=42&paused=1');
  await open(ui, 'ui');
  await page.getByRole('textbox').fill('Island test in progress');
  await ui.getByRole('textbox').fill('UI test in progress');
  const islandToken = await page.evaluate(() => window.sessionToken);
  const uiToken = await ui.evaluate(() => window.sessionToken);
  const oldModule = await page.evaluate(() => performance.getEntriesByType('resource')
    .find(entry => /\/assets\/island-explorer-.*\.js$/.test(entry.name)).name);
  await edit('src/island-explorer.ts', 'version one', 'version two');
  await expect(widget(page).locator('summary')).toHaveText('Update available');
  await expect(widget(ui).locator('summary')).toHaveText('Updates held');
  await expect(page.getByRole('heading')).toHaveText('Island version one');
  await expect(ui.getByRole('textbox')).toHaveValue('UI test in progress');
  expect(await page.evaluate(() => window.sessionToken)).toBe(islandToken);
  expect(await ui.evaluate(() => window.sessionToken)).toBe(uiToken);
  const oldAsset = await page.request.get(oldModule);
  expect(oldAsset.status()).toBe(200);
  expect(await oldAsset.text()).toContain('Island version one');
  await expect(widget(page).getByText('Applying restarts only this tab. Unsaved runtime state will reset.')).toBeVisible();
  await widget(page).getByRole('button', { name: 'Apply update', exact: true }).click();
  await expect(page.getByRole('heading')).toHaveText('Island version two');
  expect(new URL(page.url()).hash).toBe('#/island?seed=42&paused=1');
  await expect(page.getByRole('textbox')).toHaveValue('');
  expect(await page.evaluate(() => window.sessionToken)).not.toBe(islandToken);
  await expect(widget(page).locator('summary')).toHaveText('Updates held');
  await expect(ui.getByRole('textbox')).toHaveValue('UI test in progress');
  expect(await ui.evaluate(() => window.sessionToken)).toBe(uiToken);
  await widget(ui).locator('summary').click();
  await expect(widget(ui).getByRole('button', { name: 'Apply update', exact: true })).toBeDisabled();
});

for (const { source, islandStatus, title, detail } of [
  { source: 'src/ui/button.js', islandStatus: 'Update available', title: 'UI version one', detail: 'Button version two' },
  { source: 'src/ui-explorer.ts', islandStatus: 'Updates held', title: 'UI version two', detail: 'Button version one' },
]) {
  test(`${source} notifies only its affected routes and applies independently`, async ({ page, context }) => {
    const island = await context.newPage();
    const character = await context.newPage();
    await open(page, 'ui');
    await open(island, 'island');
    await open(character, 'character');
    const tokens = await Promise.all([page, island, character].map(tab => tab.evaluate(() => window.sessionToken)));
    await edit(source, 'version one', 'version two');
    await expect(widget(page).locator('summary')).toHaveText('Update available');
    await expect(widget(island).locator('summary')).toHaveText(islandStatus);
    await expect(widget(character).locator('summary')).toHaveText('Updates held');
    expect(await Promise.all([page, island, character].map(tab => tab.evaluate(() => window.sessionToken)))).toEqual(tokens);
    await widget(page).getByRole('button', { name: 'Apply update', exact: true }).click();
    await expect(page.getByRole('heading')).toHaveText(title);
    await expect(page.locator('#detail')).toHaveText(detail);
    await expect(island.getByRole('heading')).toHaveText('Island version one');
    expect(await island.evaluate(() => window.sessionToken)).toBe(tokens[1]);
    expect(await character.evaluate(() => window.sessionToken)).toBe(tokens[2]);
    if (islandStatus === 'Updates held') {
      await widget(island).locator('summary').click();
      await expect(widget(island).getByRole('button', { name: 'Apply update', exact: true })).toBeDisabled();
    }
  });
}

for (const { source, selector, label } of [
  { source: 'shared.js', selector: '#shared', label: 'Shared' },
  { source: 'src/ui/button.js', selector: '#detail', label: 'Button' },
]) {
  test(`${source} changes stay pending through both private builds and route changes`, async ({ page, context }) => {
    const ui = await context.newPage();
    await open(page, 'island');
    await open(ui, 'ui');
    await edit(source, 'version one', 'version two');
    for (const tab of [page, ui]) {
      await expect(widget(tab).locator('summary')).toHaveText('Update available');
      await expect(tab.locator(selector)).toHaveText(`${label} version one`);
    }
    for (const privateFile of ['src/ui-explorer.ts', 'src/island-explorer.ts']) {
      const previousHtml = await (await page.request.get(`${preview.url}/`)).text();
      await edit(privateFile, 'version one', 'version two');
      await expect.poll(async () => (await page.request.get(`${preview.url}/`)).text()).not.toBe(previousHtml);
      for (const tab of [page, ui]) {
        await expect(widget(tab).getByRole('button', { name: 'Apply update', exact: true })).toBeEnabled();
        await expect(tab.locator(selector)).toHaveText(`${label} version one`);
      }
    }
    await ui.evaluate(() => { location.hash = '#/island'; });
    await expect(widget(ui).locator('summary')).toHaveText('Update available');
    await widget(ui).getByRole('button', { name: 'Apply update', exact: true }).click();
    await expect(ui.locator(selector)).toHaveText(`${label} version two`);
    await expect(ui.getByRole('heading')).toHaveText('Island version two');
    await expect(page.locator(selector)).toHaveText(`${label} version one`);
    await expect(widget(page).getByRole('button', { name: 'Apply update', exact: true })).toBeEnabled();
  });
}

test('auto-update is opt-in per tab and defers while hidden', async ({ page, context }) => {
  await page.addInitScript(() => {
    window.previewVisibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { get: () => window.previewVisibility });
  });
  const held = await context.newPage();
  await open(page, 'island');
  await open(held, 'ui');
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

test('build failures retain the last working preview and recover without reloading held tabs', async ({ page }) => {
  await open(page, 'island');
  const token = await page.evaluate(() => window.sessionToken);
  await edit('src/island-explorer.ts', "export const title = 'Island version one';", 'export const title = ;');
  await expect(widget(page).locator('summary')).toHaveText('Preview build failed');
  await expect(widget(page).getByRole('button', { name: 'Apply update', exact: true })).toBeDisabled();
  await expect(page.getByRole('heading')).toHaveText('Island version one');
  expect((await page.request.get(preview.url)).status()).toBe(200);
  await edit('src/island-explorer.ts', 'export const title = ;', "export const title = 'Island version two';");
  await expect(widget(page).locator('summary')).toHaveText('Update available');
  await expect(widget(page).getByRole('button', { name: 'Apply update', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.sessionToken)).toBe(token);
  await widget(page).getByRole('button', { name: 'Apply update', exact: true }).click();
  await expect(page.getByRole('heading')).toHaveText('Island version two');
});

test('public asset edits notify held tabs and invalid or foreign requests fail closed', async ({ page }) => {
  await open(page, 'island');
  await edit('public/note.txt', 'version one', 'version two');
  await expect(widget(page).locator('summary')).toHaveText('Update available');
  expect(await (await page.request.get(`${preview.url}/note.txt`)).text()).toContain('version two');
  expect((await page.request.get(`${preview.url}/missing.js`)).status()).toBe(404);
  expect((await page.request.get(preview.url, { headers: { Origin: 'https://example.com' } })).status()).toBe(403);
  expect((await page.request.get(preview.url, { headers: { Host: 'example.com' } })).status()).toBe(403);
  expect((await page.request.post(preview.url)).status()).toBe(405);
});

test('unlisted character changes notify every destination conservatively', async ({ page, context }) => {
  const ui = await context.newPage();
  await open(page, 'character');
  await open(ui, 'ui');
  const token = await ui.evaluate(() => window.sessionToken);
  await edit('character.js', 'version one', 'version two');
  await expect(widget(page).locator('summary')).toHaveText('Update available');
  await expect(widget(ui).locator('summary')).toHaveText('Update available');
  await widget(page).getByRole('button', { name: 'Apply update', exact: true }).click();
  await expect(page.getByRole('heading')).toHaveText('Character version two');
  expect(await ui.evaluate(() => window.sessionToken)).toBe(token);
});

test('restart reconnects without reloading an existing tab', async ({ page }) => {
  await open(page, 'island');
  await page.getByRole('textbox').fill('Keep this test');
  const token = await page.evaluate(() => window.sessionToken);
  const port = Number(new URL(preview.url).port);
  await preview.close();
  await expect(widget(page).locator('summary')).toHaveText('Preview disconnected');
  await edit('src/island-explorer.ts', 'version one', 'version two');
  preview = await startParallelPreview({ root, port, scopes, configFile: false });
  await expect(widget(page).locator('summary')).toHaveText('Update available');
  await expect(page.getByRole('textbox')).toHaveValue('Keep this test');
  expect(await page.evaluate(() => window.sessionToken)).toBe(token);
  await widget(page).getByRole('button', { name: 'Apply update', exact: true }).click();
  await expect(page.getByRole('heading')).toHaveText('Island version two');
});

test('update controls fit narrow viewports and are keyboard operable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await open(page, 'island');
  const summary = widget(page).locator('summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(widget(page).getByRole('checkbox')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  await expect(widget(page).getByRole('checkbox')).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(widget(page).getByRole('button', { name: 'Apply update', exact: true })).toBeInViewport({ ratio: 1 });
});

test('placement hooks cross the shadow boundary and support preview-only layout reservations', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await open(page, 'island');
  await page.addStyleTag({ content: `
    body:has(> aside[data-parallel-preview]) {
      --parallel-preview-inset: 76px auto auto 50%;
      --parallel-preview-transform: translateX(-50%);
      --parallel-preview-z-index: 100;
    }
    body:has(> aside[data-parallel-preview]) h1 { padding-bottom: 52px; }
  ` });
  const bounds = await widget(page).boundingBox();
  expect(bounds.y).toBeCloseTo(76);
  expect(bounds.x + bounds.width / 2).toBeCloseTo(160);
  expect(await widget(page).evaluate(element => getComputedStyle(element).zIndex)).toBe('100');
  expect(await page.getByRole('heading').evaluate(element => getComputedStyle(element).paddingBottom)).toBe('52px');
  const summary = widget(page).locator('summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(widget(page).getByRole('checkbox')).toBeInViewport({ ratio: 1 });
  await widget(page).evaluate(element => element.remove());
  expect(await page.getByRole('heading').evaluate(element => getComputedStyle(element).paddingBottom)).toBe('0px');
});

test('preview omits HMR, does not write dist, and never injects ordinary production builds', async ({ page }) => {
  const html = await (await page.request.get(preview.url)).text();
  expect(html).toContain('/__parallel_preview/client.js');
  expect(html).not.toContain('/@vite/client');
  expect(await readFile(join(root, 'dist/keep.txt'), 'utf8')).toBe('Existing production output');
  const result = await build({ root, configFile: false, logLevel: 'silent', build: { write: false } });
  const outputs = [result].flat().flatMap(bundle => bundle.output);
  for (const output of outputs) {
    const text = output.type === 'chunk' ? output.code : String(output.source);
    expect(text).not.toContain('__parallel_preview');
    expect(text).not.toContain('parallel-preview-version');
    expect(text).not.toContain('/@vite/client');
  }
  expect(await readFile(join(root, 'dist/keep.txt'), 'utf8')).toBe('Existing production output');
});

test('busy ports fail without disturbing the running preview', async ({ page }) => {
  const port = Number(new URL(preview.url).port);
  await expect(startParallelPreview({ root, port, scopes, configFile: false })).rejects.toMatchObject({
    code: 'EADDRINUSE',
  });
  const response = await page.request.get(preview.url);
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain('/__parallel_preview/client.js');
});

test('wrapper starts on an explicit isolated port and shuts down only its own server', async ({ page }) => {
  const script = fileURLToPath(new URL('../scripts/parallel-preview.mjs', import.meta.url));
  const child = spawn(process.execPath, [script, '--root', root, '--port', '0'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', bytes => { output += bytes; });
  child.stderr.on('data', bytes => { output += bytes; });
  try {
    await expect.poll(() => output, { message: 'Preview wrapper must announce its URL' }).toContain('Parallel preview: http://');
    const url = output.match(/Parallel preview: (http:\/\/127\.0\.0\.1:\d+)/)[1];
    expect((await page.request.get(url)).status()).toBe(200);
    expect(output).toContain('Updates are held per tab by default.');
    await page.goto(url);
    await expect(page.getByRole('heading')).toHaveText('UI version one');
    expect(new URL(page.url()).hash).toBe('#/ui');
    await page.goto('about:blank');
    await page.goto(`${url}/#/island?seed=42`);
    await expect(page.getByRole('heading')).toHaveText('Island version one');
    expect(new URL(page.url()).hash).toBe('#/island?seed=42');
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM');
    await expect.poll(() => child.exitCode).toBe(0);
  }
  expect((await page.request.get(preview.url)).status()).toBe(200);
});
