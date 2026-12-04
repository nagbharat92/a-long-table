import { expect, test, type Page } from '@playwright/test';
import type { CharacterDefinition, Point } from '../../src/character-registration/definition';
import type { Figurine, LabSettings } from '../../src/character-registration/formation';
import type { Address } from '../../src/geometry-lab/geometry';
import type { LightingSettings } from '../../src/character-registration/lighting';
import type { TableSettings, WorldContext } from '../../src/character-registration/contexts';
import type { PerformancePreferences } from '../../src/character-registration/performance-inspector';
import type { Proportions } from '../../src/components/performance-proportions';
import youngFarmer from '../../src/character-registration/assets/young-farmer.json' with { type: 'json' };

type LabState = { definition: CharacterDefinition; mode: string; loaded: boolean; worldReady: boolean;
  worldRoot?: Point; settings: LabSettings & { lighting: LightingSettings; context: WorldContext; table: TableSettings;
    performance: PerformancePreferences };
  figureOrder: (Figurine & { poseId: string })[]; zoom: number; tileWidth: number;
  occupiedTiles: Address[]; effectiveDepthOffset: number; saving: boolean;
  framing: { pending: boolean; left: number; right: number; top: number; bottom: number; width: number;
    toolbarTop: number; scale: number; origin: Point };
  performance?: { root: Point & { z: number }; source: Point & { z: number }; destination: Point & { z: number }; playing: boolean; elapsed: number;
    pose: string; tilt: number; mirrored: boolean; blur: number; stage: string; proportions: Proportions;
    segment: number; segmentProgress: number; waypoints: Point[]; direction: Point;
    groundZ?: number; clearance?: number; hop?: { adjusted: boolean; apex: number; height: number } } };
const state = (page: Page) => page.evaluate(() => window.__pilot?.snapshot() as LabState | undefined);
async function openSections(page: Page, ...names: string[]) {
  const panel = page.getByRole('tabpanel');
  for (const name of names) {
    const summary = panel.locator('summary:visible').filter({ hasText: new RegExp(`^${name}$`) });
    await expect(summary).toBeVisible();
    if (!await summary.evaluate(el => (el.parentElement as HTMLDetailsElement).open)) await summary.click();
  }
}
async function reloadAfterSave(page: Page) {
  await expect.poll(async () => (await state(page))?.saving).toBe(false);
  await page.reload();
}

test('registers the original PNG and shares one calibrated definition across both views', async ({ page }) => {
  await page.goto('./#/character-registration');
  await openSections(page, 'Source', 'Registration');
  await expect(page.getByText('Young Farmer · Idle · 1024 × 1536 px')).toBeVisible();
  const baseline = (await state(page))!.definition;
  for (const [handle, label] of [['root', 'Root X'], ['leftFoot', 'Left foot X'], ['rightFoot', 'Right foot X'], ['se', 'Head width']]) {
    const field = page.getByRole('spinbutton', { name: label, exact: true });
    const before = await field.inputValue();
    const box = (await page.locator(`[data-handle="${handle}"]`).boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 16, y + 3, { steps: 4 });
    await page.mouse.up();
    await expect(field).not.toHaveValue(before);
  }
  const edited = (await state(page))!.definition;
  await page.getByRole('checkbox', { name: 'Show guides' }).uncheck();
  await expect(page.locator('.p-character-guides')).toBeHidden();
  await page.getByRole('checkbox', { name: 'Show guides' }).check();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  expect((await state(page))!.zoom).toBeGreaterThan(1);
  await page.getByRole('tab', { name: 'World' }).click();
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  const world = (await state(page))!;
  expect(world.zoom).toBe(1);
  expect(world.definition).toEqual(edited);
  expect(world.worldRoot).toBeDefined();
  const canvas = page.getByRole('img', { name: /6 by 6 square grass board/ });
  const pixels = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const withShadow = await pixels();
  await openSections(page, 'Character', 'Presentation');
  await page.getByRole('checkbox', { name: 'Show shadows' }).uncheck();
  expect(await pixels()).not.toBe(withShadow);
  const scale = page.getByRole('spinbutton', { name: 'World scale (×)', exact: true });
  await scale.fill('1.4');
  await scale.press('Tab');
  const offset = page.getByRole('spinbutton', { name: 'Vertical offset (units)', exact: true });
  await offset.fill('0.12');
  await offset.press('Tab');
  await page.getByRole('checkbox', { name: 'Mirror character 1' }).check();
  expect((await state(page))!.worldRoot).toEqual(world.worldRoot);
  await page.getByRole('tab', { name: 'Registration' }).click();
  await openSections(page, 'Transform');
  await expect(scale).toHaveValue('1.4');
  await expect(offset).toHaveValue('0.12');
  await reloadAfterSave(page);
  await openSections(page, 'Registration', 'Transform');
  await expect(scale).toHaveValue('1.4');
  await expect(offset).toHaveValue('0.12');
  await expect(page.getByRole('checkbox', { name: 'Mirror horizontally' })).not.toBeChecked();
  expect((await state(page))!.definition.pose.registration).toEqual(edited.pose.registration);
  expect((await state(page))!.settings.mirrors).toEqual({ 0: true });
  await page.getByRole('button', { name: 'Suggest anchors' }).click();
  const registration = page.getByRole('tabpanel', { name: 'Registration' });
  await expect(registration.getByText(/Suggested from the silhouette/)).toBeVisible();
  await page.getByRole('button', { name: 'Reset anchors' }).click();
  expect((await state(page))!.definition.pose.registration).toEqual(baseline.pose.registration);
  await expect(scale).toHaveValue('1.4');
});

test('replaces and restores the original artwork without resizing the imported PNG', async ({ page }) => {
  await page.goto('./#/character-registration');
  await openSections(page, 'Source', 'Transform');
  const file = page.getByLabel('Replace PNG');
  await expect(file).toBeEnabled();
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 83;
    canvas.height = 111;
    const ctx = canvas.getContext('2d')!;
    ctx.fillRect(20, 12, 42, 63);
    ctx.fillRect(22, 75, 12, 24);
    ctx.fillRect(48, 75, 12, 24);
    return canvas.toDataURL().split(',')[1];
  });
  await file.setInputFiles({ name: 'pose.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.getByText('pose.png · 83 × 111 px')).toBeVisible();
  await reloadAfterSave(page);
  await openSections(page, 'Source', 'Transform');
  await expect(page.getByText('pose.png · 83 × 111 px')).toBeVisible();
  await file.setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a PNG') });
  await expect(page.getByRole('tabpanel', { name: 'Registration' }).getByText(/Choose a PNG image/)).toBeVisible();
  const height = page.getByRole('spinbutton', { name: 'Image height at 1× (units)' });
  await height.fill('2.34');
  await height.press('Tab');
  await expect(height).toHaveValue('2.3');
  expect((await state(page))!.definition.pose.pixelsPerUnit).toBeCloseTo(1536 / 2.3);
  await expect(page.getByText('pose.png · 83 × 111 px')).toBeVisible();
  await page.getByRole('button', { name: 'Use Young Farmer' }).click();
  await expect(page.getByText('Young Farmer · Idle · 1024 × 1536 px')).toBeVisible();
});

test('assembles manifest poses, overlays the master, and exports independent registration drafts', async ({ page }) => {
  await page.goto('./#/character-registration');
  await openSections(page, 'Source', 'Registration', 'Transform');
  await expect(page.getByText('Young Farmer · Idle · 1024 × 1536 px')).toBeVisible();
  const lib = page.getByRole('group', { name: 'Pose library' });
  const master = lib.getByRole('button', { name: 'Idle Master', exact: true });
  await expect(master).toHaveAttribute('aria-pressed', 'true');
  await expect(lib.getByRole('button', { name: /Candidate/ })).toHaveCount(1);
  await expect(lib.getByRole('button')).toHaveCount(youngFarmer.poses.length);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const initial = (await state(page))!;
  const root = page.getByRole('spinbutton', { name: 'Root X', exact: true });
  await lib.getByRole('button', { name: 'Walking', exact: true }).click();
  const walking = (await state(page))!.definition;
  expect(walking.pose.id).toBe('walking');
  expect((await state(page))!.zoom).toBe(initial.zoom);
  const canvas = page.getByRole('img', { name: 'Source figurine with registration guides' });
  const image = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const before = await image();
  const reference = page.getByRole('checkbox', { name: 'Show master reference' });
  await reference.check();
  await expect.poll(image).not.toBe(before);
  await page.getByRole('slider', { name: 'Reference opacity' }).press('End');
  await root.fill(String(walking.pose.registration.root.x + 5));
  await root.press('Tab');
  await page.getByRole('checkbox', { name: 'Left foot grounded' }).uncheck();
  const correction = page.getByRole('spinbutton', { name: 'Pose scale correction (×)' });
  await correction.fill('2.25');
  await correction.press('Tab');
  await master.click();
  expect((await state(page))!.definition).toEqual(initial.definition);
  await lib.getByRole('button', { name: 'Walking', exact: true }).click();
  await expect(root).toHaveValue(String(walking.pose.registration.root.x + 5));
  await reloadAfterSave(page);
  await openSections(page, 'Source', 'Registration', 'Transform');
  await expect(correction).toHaveValue('2.25');
  await expect(reference).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Left foot grounded' })).not.toBeChecked();
  const [file] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Export character metadata' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('young-farmer.json');
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const manifest = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  expect(manifest.masterPose).toBe('idle');
  expect(manifest.poses.find(({ id }: { id: string }) => id === 'walking')).toMatchObject({
    scaleCorrection: 2.25, registration: { root: { x: walking.pose.registration.root.x + 5 }, leftFoot: { active: false } },
  });
  expect(manifest.poses.find(({ id }: { id: string }) => id === 'idle').registration).toEqual(initial.definition.pose.registration);
  await page.getByRole('button', { name: 'Reset pose registration' }).click();
  expect((await state(page))!.definition).toEqual(walking);

  await page.getByRole('tab', { name: 'World' }).click();
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  await page.getByRole('group', { name: 'Characters per tile' }).getByRole('button', { name: '3', exact: true }).click();
  const old = (await state(page))!.figureOrder;
  await page.getByRole('combobox', { name: 'Character 2 pose' }).selectOption('running');
  await page.getByRole('combobox', { name: 'Character 3 pose' }).selectOption('resting');
  const next = (await state(page))!.figureOrder;
  expect(next.map(unit => unit.poseId)).toEqual(['idle', 'running', 'resting']);
  expect(next.map(unit => unit.root)).toEqual(old.map(unit => unit.root));
  expect(next.map(unit => unit.projected.depth)).toEqual(old.map(unit => unit.projected.depth));
  await openSections(page, 'Presentation');
  await page.getByRole('checkbox', { name: 'Show neighbouring formations' }).check();
  expect((await state(page))!.figureOrder.filter(unit => unit.poseId === 'running')).toHaveLength(5);
  await reloadAfterSave(page);
  await expect(page.getByRole('combobox', { name: 'Character 2 pose' })).toHaveValue('running');
});

test('switches grids, moves and mirrors a formation, and restores settings after reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./#/character-registration?view=world');
  await openSections(page, 'Character', 'Presentation');
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  const height = page.getByRole('spinbutton', { name: 'Image height at 1× (units)' });
  await expect(height).toHaveValue('3');
  const occupancy = page.getByRole('group', { name: 'Characters per tile' });
  const spacing = page.getByRole('slider', { name: 'Formation spacing' });
  await expect(spacing).toBeDisabled();
  await occupancy.getByRole('button', { name: '2', exact: true }).click();
  expect((await state(page))!.figureOrder).toHaveLength(2);
  await occupancy.getByRole('button', { name: '3', exact: true }).click();
  const laidOut = (await state(page))!.figureOrder;
  expect(laidOut).toHaveLength(3);
  expect(laidOut[0].projected.depth).toBeLessThan(laidOut[1].projected.depth);
  const depth = page.getByRole('slider', { name: 'Formation depth offset' });
  await expect(depth).toHaveValue('0.35');
  await depth.press('Home');
  const center = (await state(page))!.figureOrder[0].root;
  await depth.press('End');
  await spacing.press('Home');
  const tightened = (await state(page))!.figureOrder.map(unit => unit.root);
  expect(tightened).toEqual(Array(3).fill(tightened[0]));
  expect(tightened[0].x).toBeGreaterThan(center.x);
  await spacing.press('End');
  await expect(spacing).toHaveValue('1');
  await height.fill('3.7');
  await height.press('Tab');
  await page.getByRole('checkbox', { name: 'Mirror character 2' }).check();
  await page.getByRole('checkbox', { name: 'Show formation guides' }).uncheck();
  await page.getByRole('checkbox', { name: 'Show shadows' }).uncheck();
  const position = await page.evaluate(() => window.__pilot!.worldToScreen!({ x: -5, y: 2.5 }));
  await page.mouse.click(position.x, position.y);
  expect((await state(page))!.settings.tiles[6]).toEqual({ i: -2, j: 1 });
  const grids = page.getByRole('group', { name: 'Grid size' });
  await grids.getByRole('button', { name: '3×3' }).click();
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  await expect(page.getByRole('img', { name: /3 registered figurines on a 3 by 3/ })).toBeVisible();
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  expect((await state(page))!.settings.tiles[3]).toEqual({ i: 0, j: 0 });
  await grids.getByRole('button', { name: '6×6' }).click();
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  const before = (await state(page))!;
  await reloadAfterSave(page);
  await openSections(page, 'Character');
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  const after = (await state(page))!;
  expect(after.settings).toEqual(before.settings);
  expect(after.figureOrder).toEqual(before.figureOrder);
  expect(after.figureOrder.map(unit => unit.mirrored)).toEqual([false, true, false]);
  await expect(height).toHaveValue('3.7');
  expect(errors).toEqual([]);
});

test('previews optical placement and in-bounds neighbouring formations on both grids', async ({ page }) => {
  await page.goto('./#/character-registration?view=world');
  await openSections(page, 'Presentation');
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  const depth = page.getByRole('slider', { name: 'Formation depth offset' });
  const spacing = page.getByRole('slider', { name: 'Formation spacing' });
  const neighbours = page.getByRole('checkbox', { name: 'Show neighbouring formations' });
  const initial = (await state(page))!;
  await expect(spacing).toHaveValue('0.6');
  await expect(depth).toHaveValue('0.35');
  expect(initial.figureOrder[0].root.x).toBeGreaterThan(initial.worldRoot!.x);
  await depth.press('Home');
  expect((await state(page))!.figureOrder[0].root.x).toBeLessThan(initial.worldRoot!.x);
  const count = page.getByRole('group', { name: 'Characters per tile' });
  await count.getByRole('button', { name: '3', exact: true }).click();
  await spacing.press('End');
  await depth.press('End');
  await expect(depth).toHaveValue('0.75');
  expect((await state(page))!.effectiveDepthOffset).toBeLessThan(0.75);
  await expect(depth).toHaveAttribute('aria-valuetext', /\+0.75 → \+0\.\d+ u/);
  await neighbours.check();
  const expanded = (await state(page))!;
  expect(expanded.occupiedTiles).toHaveLength(5);
  expect(expanded.figureOrder).toHaveLength(15);
  expect(expanded.figureOrder.every((unit, i, units) => !i || unit.projected.depth >= units[i - 1].projected.depth - 1e-9)).toBe(true);
  expect(expanded.definition).toEqual(initial.definition);
  const canvas = page.getByRole('img', { name: /square grass board/ });
  const image = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const shadowed = await image();
  await page.getByRole('checkbox', { name: 'Show shadows' }).uncheck();
  expect(await image()).not.toBe(shadowed);
  await page.getByRole('button', { name: '3×3', exact: true }).click();
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  expect((await state(page))!.figureOrder).toHaveLength(15);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  const corner = await page.evaluate(() => window.__pilot!.worldToScreen!({ x: -2.5, y: -2.5 }));
  await page.mouse.click(corner.x, corner.y);
  expect((await state(page))!.occupiedTiles).toEqual([{ i: -1, j: -1 }, { i: 0, j: -1 }, { i: -1, j: 0 }]);
  await reloadAfterSave(page);
  await openSections(page, 'Presentation');
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  await expect(neighbours).toBeChecked();
  await expect(depth).toHaveValue('0.75');
  expect((await state(page))!.figureOrder).toHaveLength(9);
});

test('upgrades the bundled V0.1 scale without resetting the saved anchors or transform', async ({ page }) => {
  await page.goto('./#/character-registration');
  await expect.poll(async () => (await state(page))?.loaded).toBe(true);
  const legacy = (await state(page))!.definition;
  legacy.pose.pixelsPerUnit = 1474;
  legacy.pose.registration.root.x += 17;
  legacy.worldScale = 1.25;
  legacy.offset = { x: 0.3, y: -0.02 };
  legacy.mirrored = true;
  await page.evaluate(definition => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('a-long-table-character-registration', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('character', 'readwrite');
      transaction.onabort = () => { db.close(); reject(transaction.error); };
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.objectStore('character').put({ definition }, 'current');
    };
  }), legacy);
  await page.reload();
  await openSections(page, 'Registration', 'Transform');
  await expect(page.getByRole('spinbutton', { name: 'Root X' })).toHaveValue(String(legacy.pose.registration.root.x));
  await expect(page.getByRole('spinbutton', { name: 'Image height at 1× (units)' })).toHaveValue('3');
  expect((await state(page))!.definition).toEqual({ ...legacy, pose: { ...legacy.pose, pixelsPerUnit: 512 } });
  await page.getByRole('tab', { name: 'World' }).click();
  await expect(page.getByRole('checkbox', { name: 'Mirror character 1' })).toBeChecked();
});

test('shares the World scene and isolates the three runtime lighting layers', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./#/character-registration?view=world');
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  const canvas = page.getByRole('img', { name: /square grass board/ });
  const image = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const world = page.getByRole('tab', { name: 'World' });
  const lighting = page.getByRole('tab', { name: 'Lighting' });
  const checkbox = (name: string) => page.getByRole('checkbox', { name, exact: true });
  const count = page.getByRole('group', { name: 'Characters per tile' });
  await count.getByRole('button', { name: '2', exact: true }).click();
  const spacing = page.getByRole('slider', { name: 'Formation spacing' });
  await spacing.press('Home');
  await spacing.press('ArrowRight');
  await spacing.press('ArrowRight');
  await checkbox('Mirror character 2').check();
  const lit = (await state(page))!;
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(async () => (await state(page))!.zoom).toBeGreaterThan(1);
  const fitted = (await state(page))!.zoom;
  const anchor = async () => page.evaluate(() => window.__pilot!.worldToScreen!({ x: 2.5, y: -2.5 }));
  const before = await anchor();
  await lighting.click();
  expect(await anchor()).toEqual(before);
  expect((await state(page))!.zoom).toBe(fitted);
  expect((await state(page))!.figureOrder).toEqual(lit.figureOrder);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await openSections(page, 'Contact shadows', 'Cast shadows');
  const master = checkbox('Enable runtime lighting');
  const contact = checkbox('Enable contact shadows');
  const cast = checkbox('Enable cast shadows');
  const occlusion = checkbox('Enable character occlusion');
  await master.uncheck();
  const unlit = await image();
  await contact.uncheck();
  await cast.uncheck();
  await occlusion.uncheck();
  await master.check();
  expect(await image()).toBe(unlit);
  await contact.check();
  const contactOnly = await image();
  expect(contactOnly).not.toBe(unlit);
  await contact.uncheck();
  await cast.check();
  const castOnly = await image();
  expect(castOnly).not.toBe(unlit);
  expect(castOnly).not.toBe(contactOnly);
  await cast.uncheck();
  await occlusion.check();
  expect(await image()).not.toBe(unlit);
  const narrowInfluence = page.getByRole('slider', { name: 'Occlusion influence radius' });
  await narrowInfluence.press('Home');
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await world.click();
  await page.getByRole('slider', { name: 'Formation spacing' }).press('End');
  await lighting.click();
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  const spaced = await image();
  await occlusion.uncheck();
  expect(await image()).toBe(spaced);
  await occlusion.check();
  await master.uncheck();
  expect(await image()).toBe(spaced);
  await master.check();
  await page.getByRole('slider', { name: 'Light azimuth' }).press('ArrowRight');

  await world.click();
  await count.getByRole('button', { name: '1', exact: true }).click();
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await lighting.click();
  const singleton = await image();
  await occlusion.uncheck();
  expect(await image()).toBe(singleton);
  await occlusion.check();
  await reloadAfterSave(page);
  await expect.poll(async () => (await state(page))!.settings.lighting.azimuth).toBe(116);
  expect((await state(page))!.settings.lighting).toMatchObject({
    enabled: true, contact: { enabled: false }, cast: { enabled: false }, occlusion: { enabled: true },
  });
  expect(errors).toEqual([]);
});

test('uses compact icon tabs and keeps folded controls and viewport state intact', async ({ page }) => {
  await page.goto('./#/character-registration?view=lighting');
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  const tabs = page.getByRole('tablist').getByRole('tab');
  await expect(tabs).toHaveText(['Registration', 'World', 'Lighting', 'Performance']);
  await expect(tabs.locator('svg[aria-hidden="true"]')).toHaveCount(4);
  const panel = page.getByRole('tabpanel', { name: 'Lighting' });
  const cast = panel.locator('summary').filter({ hasText: /^Cast shadows$/ });
  const slider = panel.locator('input[aria-label="Cast length"]');
  const initial = (await state(page))!;
  await expect(slider).toBeHidden();
  await cast.focus();
  await cast.press('Enter');
  await expect(slider).toBeVisible();
  await slider.press('ArrowRight');
  const value = await slider.inputValue();
  await cast.press('Space');
  await expect(slider).toBeHidden();
  await page.getByRole('tab', { name: 'World' }).click();
  await page.getByRole('tab', { name: 'Lighting' }).click();
  await expect(slider).toBeHidden();
  await cast.click();
  await expect(slider).toHaveValue(value);
  expect((await state(page))!.figureOrder).toEqual(initial.figureOrder);
  expect((await state(page))!.zoom).toBe(initial.zoom);
});

test('plays one registered move in both directions without changing the Performance or World camera', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./#/character-registration?view=world&context=table');
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const savedWorld = (await state(page))!;
  await page.getByRole('tab', { name: 'World' }).press('ArrowDown');
  await expect(page.getByRole('tab', { name: 'Performance' })).toBeFocused();
  await page.getByRole('tab', { name: 'Performance' }).press('Enter');
  const path = page.getByRole('combobox', { name: 'Path preset' });
  await expect(path).toHaveValue('straight');
  await path.selectOption('single');
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  const play = page.getByRole('button', { name: 'Play movement' });
  const duration = page.getByLabel('Total performance duration');
  await expect(duration).toHaveText('450 ms');
  await expect(play).toBeEnabled();
  const initial = (await state(page))!;
  expect(initial.tileWidth).toBe(2);
  expect(initial.performance?.stage).toBe('ready');
  expect(initial.performance?.root).toEqual(initial.performance?.source);
  const sample = async () => (await state(page))!.performance!;
  const speed = page.getByRole('group', { name: 'Playback speed' });
  await speed.getByRole('button', { name: '0.25×', exact: true }).click();
  await play.click();
  await expect.poll(async () => {
    const { stage, pose, blur, root } = await sample();
    return { stage, pose, blur, z: root.z };
  }, { intervals: [20] }).toEqual({ stage: 'travel', pose: 'walking', blur: 0.30, z: 0 });
  await expect.poll(async () => (await sample()).stage).toBe('complete');
  const forward = await sample();
  expect(forward.root).toEqual(forward.destination);
  expect(forward).toMatchObject({ blur: 0, tilt: 0, pose: 'idle', mirrored: false, elapsed: 450 });
  const reverse = page.getByRole('button', { name: 'Reverse direction' });
  await reverse.click();
  expect((await sample()).source).toEqual(forward.destination);
  await page.getByRole('group', { name: 'Travel pose' }).getByRole('button', { name: 'Running' }).click();
  await speed.getByRole('button', { name: '2×', exact: true }).click();
  for (let replay = 0; replay < 3; replay++) {
    await play.click();
    await expect.poll(async () => (await sample()).stage).toBe('complete');
    expect(await sample()).toMatchObject({ root: forward.source, blur: 0, tilt: 0, pose: 'idle', mirrored: true, elapsed: 450 });
  }
  const end = (await state(page))!;
  expect(end.framing.origin).toEqual(initial.framing.origin);
  expect(end.framing.scale).toBe(initial.framing.scale);
  expect(end.definition).toEqual(initial.definition);
  const worldTab = page.getByRole('tab', { name: 'World' });
  const performanceTab = page.getByRole('tab', { name: 'Performance' });
  await worldTab.click();
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  const restored = (await state(page))!;
  expect(restored.settings.table).toEqual(savedWorld.settings.table);
  expect(restored.definition).toEqual(savedWorld.definition);
  expect(restored.zoom).toBe(savedWorld.zoom);
  expect(restored.framing.origin).toEqual(savedWorld.framing.origin);
  await performanceTab.click();
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  await page.getByRole('slider', { name: 'Base tile duration' }).press('ArrowRight');
  await expect(page.getByText('451 ms', { exact: true })).toBeVisible();
  // An explicit view in the launch URL takes precedence over the stored selected tab.
  await page.evaluate(() => history.replaceState(null, '', './#/character-registration'));
  await reloadAfterSave(page);
  await expect(performanceTab).toHaveAttribute('aria-selected', 'true');
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  expect((await state(page))!.settings.performance.preset.travelPose).toBe('running');
  await expect(page.getByText('451 ms', { exact: true })).toBeVisible();
  await expect(reverse).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Reset to defaults', exact: true }).click();
  expect((await state(page))!.settings.performance.preset.travelPose).toBe('walking');
  await expect(reverse).toHaveAttribute('aria-pressed', 'false');
  await expect(path).toHaveValue('straight');
  await expect(play).toBeEnabled();
  await expect(duration).toBeVisible();
  const defaultSource = (await sample()).source;
  await speed.getByRole('button', { name: '0.5×', exact: true }).click();
  await page.getByRole('button', { name: 'Loop playback' }).click();
  await play.click();
  await expect.poll(async () => (await sample()).stage).toBe('complete');
  expect((await sample()).playing).toBe(true);
  await expect.poll(async () => (await sample()).elapsed).toBeLessThan(450);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  expect(await sample()).toMatchObject({ stage: 'ready', root: defaultSource, blur: 0, tilt: 0, playing: false });
  expect(errors).toEqual([]);
});

test('plays all four Performance paths and resets safely when a running path changes', async ({ page }) => {
  await page.goto('./#/character-registration?view=performance');
  const performance = async () => (await state(page))?.performance;
  const path = page.getByRole('combobox', { name: 'Path preset' });
  const play = page.getByRole('button', { name: 'Play movement' });
  const canvas = page.locator('.p-character-scene');
  const summary = page.getByRole('group', { name: 'Performance summary' });
  const duration = summary.getByLabel('Total performance duration');
  await page.getByRole('button', { name: '2×', exact: true }).click();
  for (const [id, edges, board] of [['single', 1, 3], ['straight', 3, 6], ['turn', 4, 6], ['turns', 5, 6]] as const) {
    await path.selectOption(id);
    await expect(play).toBeEnabled();
    await expect(canvas).toHaveAttribute('aria-label', new RegExp(`${board} by ${board} square grass board`));
    const time = 200 + edges ** 0.8 * 250;
    await expect(duration).toHaveText(`${Math.round(time)} ms`);
    const ready = (await performance())!;
    expect(ready).toMatchObject({ stage: 'ready', root: ready.source, blur: 0 });
    expect(ready.waypoints).toHaveLength(edges + 1);
    const segments = await play.evaluate(button => new Promise<LabState['performance'][]>((resolve, reject) => {
      (button as HTMLButtonElement).click();
      const visited = new Map<number, LabState['performance']>();
      const start = window.performance.now();
      function tick() {
        const run = (window.__pilot?.snapshot() as LabState | undefined)?.performance;
        if (run?.stage === 'travel' && !visited.has(run.segment)) visited.set(run.segment, run);
        if (run?.stage === 'complete') resolve([...visited.values()]);
        else if (window.performance.now() - start > 3500) reject(new Error('Path did not finish'));
        else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    }));
    expect(segments).toHaveLength(edges);
    expect(segments.every(segment => segment?.pose === 'walking' && segment.root.z === 0)).toBe(true);
    expect(segments.every(segment => segment?.mirrored === (segment!.direction.x < 0))).toBe(true);
    const finished = await performance();
    expect(finished).toMatchObject({ root: ready.destination, tilt: 0, blur: 0 });
    expect(finished?.elapsed).toBeCloseTo(time, 10);
  }
  const last = (await performance())!;
  await page.getByRole('button', { name: 'Reverse direction' }).click();
  expect((await performance())?.waypoints).toEqual([...last.waypoints].reverse());
  await play.click();
  await expect.poll(async () => (await performance())?.stage).toBe('complete');
  expect((await performance())?.root).toEqual(last.source);
  await play.click();
  await path.selectOption('straight');
  const fresh = (await performance())!;
  expect(fresh).toMatchObject({ stage: 'ready', root: fresh.source, playing: false, tilt: 0, blur: 0 });
  await reloadAfterSave(page);
  await expect(path).toHaveValue('straight');
  await expect(play).toBeEnabled();
  expect((await performance())?.stage).toBe('ready');
});

test('compares adaptive and linear timing with an immediately updated travel summary', async ({ page }) => {
  await page.goto('./#/character-registration?view=performance');
  const timing = page.getByRole('group', { name: 'Timing model' });
  const linear = timing.getByRole('button', { name: 'Linear', exact: true });
  const adaptive = timing.getByRole('button', { name: 'Adaptive', exact: true });
  const compression = page.getByRole('slider', { name: 'Distance compression' });
  const summary = page.getByRole('group', { name: 'Performance summary' });
  await expect(adaptive).toHaveAttribute('aria-pressed', 'true');
  await expect(compression).toHaveAttribute('aria-valuetext', '0.80');
  await expect(summary.getByLabel('Travel duration')).toHaveText('602 ms');
  await page.getByRole('combobox', { name: 'Path preset' }).selectOption('single');
  await expect(summary.getByLabel('Travel duration')).toHaveText('250 ms');
  await page.getByRole('combobox', { name: 'Path preset' }).selectOption('turns');
  await expect(summary.getByLabel('Path length')).toHaveText('5 tiles');
  await expect(summary.getByLabel('Travel duration')).toHaveText('906 ms');
  await expect(summary.getByLabel('Average travel speed')).toHaveText('11.04 u/s');
  await expect(summary.getByLabel('Total performance duration')).toHaveText('1106 ms');
  await linear.click();
  await expect(compression).toBeHidden();
  await expect(summary.getByLabel('Travel duration')).toHaveText('1250 ms');
  await expect(summary.getByLabel('Average travel speed')).toHaveText('8.00 u/s');
  await expect(summary.getByLabel('Total performance duration')).toHaveText('1450 ms');
  await adaptive.click();
  await compression.press('End');
  await expect(compression).toHaveAttribute('aria-valuetext', '1.00');
  await expect(summary.getByLabel('Travel duration')).toHaveText('1250 ms');
  await compression.press('Home');
  await expect(compression).toHaveAttribute('aria-valuetext', '0.40');
  await expect(summary.getByLabel('Travel duration')).toHaveText('476 ms');
  await reloadAfterSave(page);
  await expect(adaptive).toHaveAttribute('aria-pressed', 'true');
  await expect(compression).toHaveAttribute('aria-valuetext', '0.40');
  await expect(summary.getByLabel('Travel duration')).toHaveText('476 ms');
  await page.getByRole('button', { name: 'Reset to defaults', exact: true }).click();
  await expect(adaptive).toHaveAttribute('aria-pressed', 'true');
  await expect(compression).toHaveAttribute('aria-valuetext', '0.80');
  await expect(page.getByRole('slider', { name: 'Base tile duration' })).toHaveValue('250');
});

test('hops up and down the same one-unit step without changing the saved Travel preset', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./#/character-registration?view=performance');
  const kind = page.getByRole('group', { name: 'Performance mode' });
  const travel = kind.getByRole('button', { name: 'Travel', exact: true });
  const hop = kind.getByRole('button', { name: 'Hop', exact: true });
  const path = page.getByRole('combobox', { name: 'Path preset' });
  const play = page.getByRole('button', { name: 'Play movement' });
  await path.selectOption('straight');
  await expect(play).toBeEnabled();
  await hop.click();
  await expect(play).toBeEnabled();
  await expect(page.getByLabel('Total hop duration')).toHaveText('660 ms');
  await openSections(page, 'Preparation', 'Anticipation');
  await expect(page.getByRole('slider', { name: 'Preparation duration' })).toHaveValue('100');
  await expect(page.getByRole('slider', { name: 'Anticipation duration' })).toHaveValue('100');
  await expect(page.getByRole('slider', { name: 'Anticipation tilt' })).toHaveValue('5');
  await expect(page.getByRole('slider', { name: 'Airborne duration' })).toHaveValue('280');
  await expect(page.getByRole('slider', { name: 'Apex position' })).toHaveAttribute('aria-valuetext', '35%');
  await expect(page.getByRole('slider', { name: 'Hop height' })).toHaveAttribute('aria-valuetext', '0.60 u');
  await expect(page.getByRole('group', { name: 'Airborne pose' }).getByRole('button', { name: 'Running' }))
    .toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '0.25×', exact: true }).click();
  const phases = () => play.evaluate(button => new Promise<LabState['performance'][]>((resolve, reject) => {
    (button as HTMLButtonElement).click();
    const started = window.performance.now();
    const samples = new Map<string, LabState['performance']>();
    function tick() {
      const sample = (window.__pilot?.snapshot() as LabState | undefined)?.performance;
      if (sample && !samples.has(sample.stage)) samples.set(sample.stage, sample);
      if (sample?.stage === 'complete') resolve([...samples.values()]);
      else if (window.performance.now() - started > 6000) reject(new Error('Hop did not finish'));
      else requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }));
  for (const direction of [1, -1]) {
    const frames = await phases();
    expect(frames.map(frame => frame?.stage)).toEqual(['preparation', 'anticipation', 'airborne', 'settle', 'recovery', 'complete']);
    const [prepare, anticipation, airborne, settle, recovery, complete] = frames;
    expect(prepare!.root).toEqual(prepare!.source);
    expect(anticipation!.root.z).toBe(prepare!.source.z);
    expect((prepare!.source.x - anticipation!.root.x) * direction).toBeGreaterThanOrEqual(0);
    expect(airborne!.pose).toBe('running');
    expect(settle).toMatchObject({ root: prepare!.destination, pose: 'idle', tilt: 15 * direction, blur: 0 });
    expect(recovery).toMatchObject({ root: prepare!.destination, pose: 'idle', tilt: 0 });
    expect(complete).toMatchObject({ root: prepare!.destination, elapsed: direction > 0 ? 660 : 570, tilt: 0 });
    expect(settle!.root.z - prepare!.root.z).toBe(direction);
    if (direction > 0) {
      await page.getByRole('button', { name: 'Reverse direction' }).click();
      await expect(page.getByLabel('Total hop duration')).toHaveText('570 ms');
      await expect(page.getByRole('slider', { name: 'Anticipation duration' })).toHaveValue('50');
      await expect(page.getByRole('slider', { name: 'Anticipation tilt' })).toHaveValue('5');
      await expect(page.getByRole('slider', { name: 'Airborne duration' })).toHaveValue('240');
      await expect(page.getByRole('slider', { name: 'Hop height' })).toHaveAttribute('aria-valuetext', '0.60 u');
      await expect(page.getByRole('slider', { name: 'Apex position' })).toHaveAttribute('aria-valuetext', '50%');
    }
  }
  const framing = (await state(page))!.framing;
  expect(framing.top).toBeGreaterThan(0);
  expect(framing.bottom).toBeLessThan(framing.toolbarTop);
  await page.getByRole('slider', { name: 'Hop height' }).press('Home');
  await expect(page.getByText(/Clearance adjusted/)).toBeVisible();
  await travel.click();
  await expect(play).toBeEnabled();
  await expect(path).toHaveValue('straight');
  await expect(page.getByRole('slider', { name: 'Distance compression' })).toHaveAttribute('aria-valuetext', '0.80');
  await hop.click();
  await expect(play).toBeEnabled();
  await reloadAfterSave(page);
  await expect(hop).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('slider', { name: 'Hop height' })).toHaveValue('0');
  await page.getByRole('button', { name: 'Reverse direction' }).click();
  await expect(page.getByRole('slider', { name: 'Hop height' })).toHaveValue('0.6');
  await page.getByRole('button', { name: 'Descend', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Hop height' })).toHaveValue('0');
  await page.getByRole('button', { name: 'Reset to defaults', exact: true }).click();
  await page.getByRole('button', { name: 'Descend', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Hop height' })).toHaveAttribute('aria-valuetext', '0.60 u');
  expect(errors).toEqual([]);
});

test('crosses one water tile in both directions and keeps its edits separate from the step presets', async ({ page }) => {
  await page.goto('./#/character-registration?view=performance');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const slider = (name: string) => page.getByRole('slider', { name, exact: true });
  const play = button('Play movement');
  const clickWhilePaused = (name: string) => button(name).evaluate((el: HTMLButtonElement) => el.click());
  await button('Hop').click();
  await button('Ascend').click();
  await slider('Hop height').press('ArrowLeft');
  await button('Descend').click();
  await slider('Hop height').press('ArrowRight');
  await button('Cross').click();
  await expect(play).toBeEnabled();
  await expect(page.getByRole('img', { name: /hopping across a water tile/ })).toBeVisible();
  await expect(page.getByLabel('Total hop duration')).toHaveText('730 ms');
  await openSections(page, 'Preparation', 'Anticipation', 'Landing', 'Recovery', 'Presentation');
  for (const [label, value] of [
    ['Preparation duration', '100'], ['Anticipation duration', '150'], ['Anticipation tilt', '10'],
    ['Pullback distance', '0.1'], ['Slide distance', '0'],
    ['Airborne duration', '300'], ['Hop height', '1.5'], ['Apex position', '0.5'], ['Airborne tilt', '10'],
    ['Initial landing tilt', '15'], ['Settling duration', '100'], ['Recovery duration', '80'],
  ]) await expect(slider(label)).toHaveValue(value);
  const pose = (name: string) => page.getByRole('group', { name: 'Airborne pose' }).getByRole('button', { name, exact: true });
  await expect(pose('Running')).toHaveAttribute('aria-pressed', 'true');
  await button('0.5×').click();
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));

  const initial = (await state(page))!;
  const { source, destination } = initial.performance!;
  expect(destination).toEqual({ ...source, x: source.x + 2 * initial.tileWidth });
  expect(initial.performance!.hop).toEqual({ adjusted: false, height: 1.5, apex: 0.5 });
  expect(initial.framing.top).toBeGreaterThan(0);
  expect(initial.framing.bottom).toBeLessThan(initial.framing.toolbarTop);
  for (const direction of [1, -1]) {
    if (direction < 0) await clickWhilePaused('Reverse direction');
    const start = direction > 0 ? source : destination, end = direction > 0 ? destination : source;
    await clickWhilePaused('Play movement');
    expect((await state(page))!.performance).toMatchObject({ stage: 'preparation', root: start });
    await page.clock.runFor(320);
    const anticipation = (await state(page))!.performance!;
    expect(anticipation).toMatchObject({ stage: 'anticipation', root: { y: start.y, z: start.z }, pose: 'idle' });
    expect((start.x - anticipation.root.x) * direction).toBeGreaterThan(0);
    await page.clock.runFor(496);
    expect((await state(page))!.performance).toMatchObject({ stage: 'airborne', pose: 'running', groundZ: -0.5, mirrored: direction < 0 });
    await page.clock.runFor(304);
    expect((await state(page))!.performance).toMatchObject({ stage: 'settle', pose: 'idle',
      root: end, tilt: 15 * direction });
    await page.clock.runFor(96);
    expect(Math.abs((await state(page))!.performance!.tilt)).toBeLessThan(15);
    await page.clock.runFor(272);
    expect((await state(page))!.performance).toMatchObject({ stage: 'complete', elapsed: 730, root: end, tilt: 0 });
    expect((await state(page))!.framing.origin).toEqual(initial.framing.origin);
    await clickWhilePaused('Reset');
    expect((await state(page))!.performance).toMatchObject({ root: start, stage: 'ready' });
  }
  await page.clock.resume();
  await button('Reverse direction').click();
  await slider('Hop height').press('ArrowLeft');
  await slider('Pullback distance').press('ArrowRight');
  await slider('Slide distance').press('ArrowRight');
  await pose('Walking').click();
  await page.getByRole('checkbox', { name: 'Show shadows' }).uncheck();
  await reloadAfterSave(page);
  await expect(button('Cross')).toHaveAttribute('aria-pressed', 'true');
  await expect(slider('Hop height')).toHaveAttribute('aria-valuetext', '1.45 u');
  await expect(pose('Walking')).toHaveAttribute('aria-pressed', 'true');
  await openSections(page, 'Anticipation', 'Landing', 'Presentation');
  await expect(slider('Pullback distance')).toHaveAttribute('aria-valuetext', '0.11 u');
  await expect(slider('Slide distance')).toHaveAttribute('aria-valuetext', '0.01 u');
  await expect(page.getByRole('checkbox', { name: 'Show shadows' })).not.toBeChecked();
  await button('Reset to defaults').click();
  await expect(button('Cross')).toHaveAttribute('aria-pressed', 'true');
  await expect(slider('Hop height')).toHaveAttribute('aria-valuetext', '1.50 u');
  await expect(slider('Pullback distance')).toHaveAttribute('aria-valuetext', '0.10 u');
  await expect(slider('Slide distance')).toHaveAttribute('aria-valuetext', '0.00 u');
  await button('Ascend').click();
  await expect(slider('Hop height')).toHaveAttribute('aria-valuetext', '0.55 u');
  await expect(slider('Pullback distance')).toHaveAttribute('aria-valuetext', '0.10 u');
  await expect(slider('Slide distance')).toHaveAttribute('aria-valuetext', '0.00 u');
  await expect(page.getByRole('checkbox', { name: 'Show shadows' })).toBeChecked();
  await button('Descend').click();
  await expect(slider('Hop height')).toHaveAttribute('aria-valuetext', '0.65 u');
  await expect(slider('Pullback distance')).toHaveAttribute('aria-valuetext', '0.05 u');
  await expect(slider('Slide distance')).toHaveAttribute('aria-valuetext', '0.00 u');
});

test('samples deformation through impact at normal and slow speeds for all presets', async ({ page }) => {
  await page.goto('./#/character-registration?view=performance');
  const panel = page.getByRole('tabpanel', { name: 'Performance' });
  const button = (name: string) => panel.getByRole('button', { name, exact: true });
  const sample = async () => (await state(page))!.performance!;
  const neutral = { horizontal: 1, vertical: 1 };
  await panel.getByRole('combobox', { name: 'Path preset' }).selectOption('single');
  await expect(button('Play movement')).toBeEnabled();
  await page.clock.install();
  for (const [scenario, prepare, anticipate, moving, total, rises] of [
    ['Travel', 0, 100, 250, 450, 0],
    ['Ascend', 100, 100, 280, 660, 1],
    ['Descend', 100, 50, 240, 570, -1],
    ['Cross', 100, 150, 300, 730, 0],
  ] as const) {
    if (scenario !== 'Travel') {
      await button('Hop').click();
      await button(scenario).click();
    }
    for (const [speed, reversed] of [[1, false], [0.5, true]] as const) {
      await button(`${speed}×`).click();
      // Reversing a step selects the other direction's preset. Start from the opposite scenario to play this preset again.
      if (reversed && rises) await button(rises > 0 ? 'Descend' : 'Ascend').click();
      if (reversed) await button('Reverse direction').click();
      await expect(button('Play movement')).toBeEnabled();
      const { source, destination } = await sample();
      const heading = Math.sign(destination.x - source.x);
      expect(destination.z - source.z).toBe(rises);
      expect((await sample()).proportions).toEqual(neutral);
      await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
      await button('Play movement').evaluate((node: HTMLButtonElement) => node.click());
      await page.clock.runFor(16 + (prepare + anticipate / 2) / speed);
      const pre = await sample();
      expect(pre.stage).toBe('anticipation');
      expect(pre.proportions.horizontal).toBeGreaterThan(1);
      expect(pre.proportions.vertical).toBeLessThan(1);
      expect((source.x - pre.root.x) * heading).toBeGreaterThan(0);
      expect(pre.root.z).toBe(source.z);
      await page.clock.runFor((anticipate / 2 + moving / 2) / speed);
      const mid = await sample();
      expect(mid.stage).toBe(scenario === 'Travel' ? 'travel' : 'airborne');
      if (scenario === 'Travel') expect(mid.proportions).toEqual({ horizontal: 1 / 1.02, vertical: 1.02 });
      else {
        expect(mid.proportions.vertical).toBeGreaterThanOrEqual(1);
        expect(mid.proportions.vertical).toBeLessThan(1.05);
        expect(mid.proportions.horizontal * mid.proportions.vertical).toBeCloseTo(1, 10);
      }
      while ((await sample()).elapsed < prepare + anticipate + moving) await page.clock.runFor(16);
      const impact = await sample();
      const vertical = scenario === 'Travel' ? 0.85 : scenario === 'Ascend' ? 0.80 : 0.90;
      const horizontal = 1 / vertical;
      expect(impact).toMatchObject({ stage: 'settle', pose: 'idle', mirrored: heading < 0,
        proportions: { horizontal, vertical }, root: destination });
      expect(impact.tilt).toBe((scenario === 'Travel' ? 10 : 15) * heading);
      await page.clock.runFor(48 / speed);
      const settling = await sample();
      expect(settling.proportions.horizontal).toBeGreaterThan(1);
      expect(settling.proportions.horizontal).toBeLessThan(horizontal);
      expect(settling.root).toEqual(destination);
      expect(settling.proportions.horizontal * settling.proportions.vertical).toBeCloseTo(1, 12);
      await page.clock.runFor(total / speed);
      expect(await sample()).toMatchObject({ root: destination, stage: 'complete', proportions: neutral, tilt: 0, elapsed: total });
      await page.clock.resume();
      if (reversed) await button('Reverse direction').click();
      else await button('Reset').click();
    }
  }
});

test('copies the complete active preset without changing settings', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(text: string) {
          if (document.body.dataset.clipboardDenied) throw new DOMException('Clipboard denied', 'NotAllowedError');
          document.body.dataset.copiedConfiguration = text;
        },
      },
    });
  });
  await page.goto('./#/character-registration?view=performance');
  const panel = page.getByRole('tabpanel', { name: 'Performance' });
  const button = (name: string) => panel.getByRole('button', { name, exact: true });
  const clipboard = () => page.locator('body').getAttribute('data-copied-configuration');
  await expect(button('Play movement')).toBeEnabled();
  await button('Copy Travel configuration').press('Enter');
  await expect(panel.getByText('Travel configuration copied.')).toBeVisible();
  expect(await clipboard()).toContain('Character Lab V0.8.4 | Travel');
  expect(await clipboard()).toContain('Straight path (3 tiles), Adaptive timing, distance compression 0.80');
  expect(await clipboard()).toContain('Total at 1×: 802 ms');
  expect(await clipboard()).not.toContain('Airborne:');

  await button('Hop').click();
  await button('Cross').click();
  await button('0.5×').click();
  await panel.getByRole('slider', { name: 'Airborne duration' }).press('ArrowRight');
  const before = (await state(page))!.settings;
  await button('Copy Cross configuration').click();
  await expect(panel.getByText('Cross configuration copied.')).toBeVisible();
  expect(await clipboard()).toContain('Airborne: 301 ms, height 1.50 u, apex 50%');
  expect(await clipboard()).toContain('Playback: 0.5×, reverse off');
  expect(await clipboard()).toContain('Constant (inactive): 0.95× horizontal / 1.05× vertical');
  expect(await clipboard()).toContain('Velocity-driven: launch stretch 15%, descent stretch 15%');
  expect(await clipboard()).not.toMatch(/Selected Hop scenario:|240 ms|Camera:|Lighting:|Registration:/);
  expect((await state(page))!.settings).toEqual(before);

  await button('Ascend').click();
  await button('Reverse direction').click();
  await button('Copy Descend configuration').click();
  await expect(panel.getByText('Descend configuration copied.')).toBeVisible();
  expect(await clipboard()).toContain('Character Lab V0.8.4 | Descend (Reverse on)');
  expect(await clipboard()).toContain('Selected Hop scenario: Ascend');
  expect(await clipboard()).toContain('Airborne: 240 ms, height 0.60 u, apex 50%');

  await page.locator('body').evaluate(body => { body.dataset.clipboardDenied = 'true'; });
  await button('Copy Descend configuration').click();
  const manual = panel.getByRole('textbox', { name: 'Performance configuration' });
  await expect(panel.getByText('Could not copy automatically.', { exact: false })).toBeVisible();
  await expect(manual).toBeFocused();
  await expect(manual).toHaveValue(await clipboard() ?? '');
  expect(await manual.evaluate((field: HTMLTextAreaElement) => field.selectionStart === 0 && field.selectionEnd === field.value.length)).toBe(true);
});

test('exposes and persists independent hop modes, phase easing and rebound controls', async ({ page }) => {
  await page.goto('./#/character-registration?view=performance');
  const panel = page.getByRole('tabpanel', { name: 'Performance' });
  const button = (name: string) => panel.getByRole('button', { name, exact: true });
  const section = (name: string) => panel.locator('details:visible').filter({ has: page.locator('summary').getByText(name, { exact: true }) });
  await expect(panel.getByLabel('Total performance duration')).toHaveText('802 ms');
  await button('Hop').click();
  await button('Cross').click();
  await expect(button('Play movement')).toBeEnabled();
  await openSections(page, 'Anticipation', 'Airborne', 'Landing');
  const air = section('Airborne');
  await expect(air.getByRole('combobox', { name: 'Vertical motion' })).toHaveValue('ballistic');
  const deformation = air.getByRole('combobox', { name: 'Airborne deformation' });
  await expect(deformation).toHaveValue('velocity');
  await expect(air.getByRole('slider', { name: 'Launch stretch' })).toHaveAttribute('aria-valuetext', '15%');
  await expect(air.getByRole('slider', { name: 'Descent stretch' })).toHaveAttribute('aria-valuetext', '15%');
  await expect(air.getByRole('checkbox', { name: 'Preserve apparent area' })).toBeChecked();
  await expect(air.getByRole('slider', { name: 'Horizontal scale' })).toHaveCount(0);
  await deformation.selectOption('constant');
  await expect(air.getByRole('slider', { name: 'Launch stretch' })).toHaveCount(0);
  await expect(air.getByRole('slider', { name: 'Horizontal scale' })).toHaveAttribute('aria-valuetext', '0.95×');
  await air.getByRole('combobox', { name: 'Vertical motion' }).selectOption('legacy');
  await air.getByRole('combobox', { name: 'Horizontal easing' }).selectOption('ease-in');
  await section('Anticipation').getByRole('combobox', { name: 'Easing' }).selectOption('linear');
  await section('Landing').getByRole('combobox', { name: 'Easing' }).selectOption('ease-out');
  await section('Landing').getByRole('slider', { name: 'Rebound strength' }).press('End');
  await expect(panel.getByLabel('Total hop duration')).toHaveText('730 ms');
  await reloadAfterSave(page);
  await openSections(page, 'Anticipation', 'Airborne', 'Landing');
  await expect(deformation).toHaveValue('constant');
  await expect(air.getByRole('combobox', { name: 'Vertical motion' })).toHaveValue('legacy');
  await expect(air.getByRole('combobox', { name: 'Horizontal easing' })).toHaveValue('ease-in');
  await expect(section('Anticipation').getByRole('combobox', { name: 'Easing' })).toHaveValue('linear');
  await expect(section('Landing').getByRole('combobox', { name: 'Easing' })).toHaveValue('ease-out');
  await expect(section('Landing').getByRole('slider', { name: 'Rebound strength' })).toHaveAttribute('aria-valuetext', '100%');
  await button('Ascend').click();
  await expect(deformation).toHaveValue('velocity');
  await expect(section('Landing').getByRole('slider', { name: 'Rebound strength' })).toHaveAttribute('aria-valuetext', '0%');
});

test('links and resets proportions per phase without changing other settings', async ({ page }) => {
  await page.goto('./#/character-registration?view=performance');
  const panel = page.getByRole('tabpanel', { name: 'Performance' });
  const button = (name: string) => panel.getByRole('button', { name, exact: true });
  await button('Hop').click();
  await button('Cross').click();
  await expect(button('Play movement')).toBeEnabled();
  await openSections(page, 'Anticipation', 'Landing');
  const section = (name: string) => panel.locator('details:visible').filter({ has: page.locator('summary').getByText(name, { exact: true }) });
  const anticipation = section('Anticipation');
  const horizontal = anticipation.getByRole('slider', { name: 'Horizontal scale' });
  const vertical = anticipation.getByRole('slider', { name: 'Vertical scale' });
  const landing = section('Landing');
  await expect(landing.getByRole('slider', { name: 'Horizontal scale' })).toHaveAttribute('aria-valuetext', '1.11×');
  await expect(landing.getByRole('slider', { name: 'Vertical scale' })).toHaveAttribute('aria-valuetext', '0.90×');
  await expect(landing.getByRole('checkbox', { name: 'Preserve apparent area' })).toBeChecked();
  await expect(horizontal).toHaveAttribute('min', '0.75');
  await expect(horizontal).toHaveAttribute('max', '1.3');
  await expect(horizontal).toHaveAttribute('step', '0.01');
  const linked = anticipation.getByRole('checkbox', { name: 'Preserve apparent area' });
  await expect(linked).toBeChecked();
  await horizontal.press('Home');
  await expect(horizontal).toHaveAttribute('aria-valuetext', '0.77×');
  await expect(vertical).toHaveAttribute('aria-valuetext', '1.30×');
  await vertical.press('Home');
  await expect(horizontal).toHaveAttribute('aria-valuetext', '1.30×');
  await expect(vertical).toHaveAttribute('aria-valuetext', '0.77×');
  await button('Ascend').click();
  await expect(horizontal).toHaveAttribute('aria-valuetext', '1.18×');
  await expect(vertical).toHaveAttribute('aria-valuetext', '0.85×');
  await expect(linked).toBeChecked();
  await button('Cross').click();
  await expect(horizontal).toHaveAttribute('aria-valuetext', '1.30×');
  await reloadAfterSave(page);
  await openSections(page, 'Anticipation', 'Landing');
  await expect(linked).toBeChecked();
  const before = (await state(page))!.settings.performance;
  await anticipation.getByRole('button', { name: 'Reset proportions' }).click();
  await expect(horizontal).toHaveAttribute('aria-valuetext', '1.00×');
  await expect(vertical).toHaveAttribute('aria-valuetext', '1.00×');
  await expect(linked).toBeChecked();
  const cross = before.hop.presets.cross;
  expect((await state(page))!.settings.performance).toEqual({ ...before, hop: { ...before.hop, presets: {
    ...before.hop.presets, cross: { ...cross, proportions: { ...cross.proportions,
      anticipation: { horizontal: 1, vertical: 1, preserveArea: true } } },
  } } });
});

test('projects moving cast shadows onto visible water in both Cross directions', async ({ page }) => {
  await page.goto('./#/character-registration?view=performance');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const clickWhilePaused = (name: string) => button(name).evaluate((el: HTMLButtonElement) => el.click());
  await button('Hop').click();
  await button('Cross').click();
  await expect(button('Play movement')).toBeEnabled();
  await openSections(page, 'Presentation');
  await page.getByRole('checkbox', { name: 'Show spatial guides' }).uncheck();
  const shadows = page.getByRole('checkbox', { name: 'Show shadows' });
  const toggleShadows = () => shadows.evaluate((el: HTMLInputElement) => el.click());
  const canvas = page.locator('.p-character-scene');
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));

  for (const reverse of [false, true]) {
    if (reverse) await clickWhilePaused('Reverse direction');
    const times = reverse ? [432, 448] : [384, 400];
    const positions = [];
    for (const time of times) {
      await toggleShadows();
      await clickWhilePaused('Reset');
      await clickWhilePaused('Play movement');
      await page.clock.runFor(time);
      expect((await state(page))!.performance).toMatchObject({ stage: 'airborne', groundZ: -0.5 });
      const unlit = await canvas.evaluateHandle((el: HTMLCanvasElement) =>
        el.getContext('2d')!.getImageData(0, 0, el.width, el.height));
      await toggleShadows();
      await clickWhilePaused('Reset');
      await clickWhilePaused('Play movement');
      await page.clock.runFor(time);
      const pixels = await canvas.evaluate((el: HTMLCanvasElement, off: ImageData) => {
        const lit = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data;
        if (el.width !== off.width || el.height !== off.height) throw new Error('Canvas resized between captures.');
        let count = 0, x = 0;
        for (let i = 0; i < lit.length; i += 4) {
          // Identify open blue water, then compare the same pixels with the shadow layer enabled.
          if (off.data[i + 3] !== 255 || off.data[i] + 30 >= off.data[i + 1] ||
              off.data[i + 1] + 5 >= off.data[i + 2] || off.data[i + 2] <= lit[i + 2]) continue;
          count++;
          x += i / 4 % el.width;
        }
        return { count, x: x / count };
      }, unlit);
      await unlit.dispose();
      expect(pixels.count, `water pixels darkened at ${time} ms (reverse: ${reverse})`).toBeGreaterThan(20);
      positions.push(pixels.x);
    }
    expect((positions[1] - positions[0]) * (reverse ? -1 : 1)).toBeGreaterThan(3);
  }
});

test('keeps transport fixed and applies the full idle tilt on the first arrival frame', async ({ page }) => {
  await page.goto('./#/character-registration?view=performance');
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  const panel = page.getByRole('tabpanel', { name: 'Performance' });
  const play = panel.getByRole('button', { name: 'Play movement' });
  const reverse = panel.getByRole('button', { name: 'Reverse direction' });
  const transport = panel.locator('.p-lab-inspector-controls');
  const properties = panel.locator('.p-lab-inspector-mode');
  const tabs = page.getByRole('tablist');
  await expect(play).toBeEnabled();
  await expect(panel.getByRole('combobox', { name: 'Path preset' })).toHaveValue('straight');
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await openSections(page, 'Anticipation', 'Travel', 'Follow-through', 'Presentation');
    await expect(panel.getByRole('slider', { name: 'Anticipation duration' })).toHaveValue('100');
    await expect(panel.getByRole('slider', { name: 'Anticipation tilt' })).toHaveValue('10');
    await expect(panel.getByRole('slider', { name: 'Pullback distance' })).toHaveAttribute('aria-valuetext', '0.05 u');
    await expect(panel.getByRole('slider', { name: 'Base tile duration' })).toHaveValue('250');
    await expect(panel.getByRole('slider', { name: 'Motion blur intensity' })).toHaveAttribute('aria-valuetext', '30%');
    await expect(panel.getByRole('slider', { name: 'Initial tilt' })).toHaveValue('10');
    await expect(panel.getByRole('slider', { name: 'Settling duration' })).toHaveValue('100');
    await expect(panel.getByRole('slider', { name: 'Slide distance' })).toHaveAttribute('aria-valuetext', '0.00 u');
    for (const [phase, horizontal, vertical] of [['Anticipation', '1.11×', '0.90×'], ['Follow-through', '1.18×', '0.85×']]) {
      const section = panel.locator('details:visible').filter({ has: page.locator('summary').getByText(phase, { exact: true }) });
      await expect(section.getByRole('slider', { name: 'Horizontal scale' })).toHaveAttribute('aria-valuetext', horizontal);
      await expect(section.getByRole('slider', { name: 'Vertical scale' })).toHaveAttribute('aria-valuetext', vertical);
      await expect(section.getByRole('checkbox', { name: 'Preserve apparent area' })).toBeChecked();
    }
    await expect(panel.getByRole('slider', { name: 'Follow-through duration' })).toHaveCount(0);
    await properties.evaluate(el => { el.scrollTop = 0; });
    const controlsBefore = await transport.boundingBox(), tabsBefore = await tabs.boundingBox();
    await properties.evaluate(el => { el.scrollTop = el.scrollHeight; });
    expect(await properties.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await transport.boundingBox()).toEqual(controlsBefore);
    expect(await tabs.boundingBox()).toEqual(tabsBefore);
    for (const name of ['Play movement', 'Reset', 'Loop playback', 'Reverse direction', '1×']) {
      await expect(panel.getByRole('button', { name, exact: true })).toBeInViewport();
    }
  }
  await panel.getByRole('button', { name: '2×', exact: true }).click();
  const firstArrival = () => play.evaluate(button => new Promise<LabState['performance']>((resolve, reject) => {
    (button as HTMLButtonElement).click();
    const started = performance.now();
    function tick() {
      const sample = (window.__pilot?.snapshot() as LabState | undefined)?.performance;
      if (sample?.stage === 'settle') resolve(sample);
      else if (performance.now() - started > 2000) reject(new Error('No arrival frame'));
      else requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }));
  for (const expected of [10, -10]) {
    const arrival = await firstArrival();
    expect(arrival).toMatchObject({ pose: 'idle', tilt: expected, blur: 0 });
    expect(arrival?.root).toEqual(arrival?.destination);
    await expect(play).toBeEnabled();
    if (expected > 0) await reverse.click();
  }
});

test('keeps Island and Table settings independent and renders Table at adjustable tile width', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./#/character-registration?view=world');
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  const picker = page.getByRole('group', { name: 'World context' });
  const island = picker.getByRole('button', { name: 'Island', exact: true });
  const table = picker.getByRole('button', { name: 'Table', exact: true });
  await expect(island).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('group', { name: 'Characters per tile' }).getByRole('button', { name: '2', exact: true }).click();
  await openSections(page, 'Character');
  const height = page.getByRole('spinbutton', { name: 'Image height at 1× (units)' });
  await height.fill('3.6');
  await height.press('Tab');
  await table.click();
  await expect.poll(async () => (await state(page))?.tileWidth).toBe(2);
  await expect(page.getByRole('group', { name: 'Characters per tile' })).toHaveCount(0);
  await openSections(page, 'Character', 'Presentation');
  await expect(height).toHaveValue('3');
  const original = (await state(page))!;
  const characterDepth = page.getByRole('slider', { name: 'Character depth offset' });
  await expect(characterDepth).toHaveValue('0.35');
  expect(Math.hypot(original.figureOrder[0].root.x, original.figureOrder[0].root.y)).toBeCloseTo(0.35);
  const presets = page.getByRole('group', { name: 'Population preset' });
  for (const [label, expected] of [['Single', 1], ['Adjacent', 2], ['Scattered', 5], ['Dense', 9]] as const) {
    await presets.getByRole('button', { name: label, exact: true }).click();
    const { figureOrder, occupiedTiles } = (await state(page))!;
    expect(figureOrder).toHaveLength(expected);
    expect(new Set(occupiedTiles.map(({ i, j }) => `${i},${j}`)).size).toBe(expected);
    expect(figureOrder.every(unit => unit.root.z === 0)).toBe(true);
    expect(figureOrder.every((unit, i) => !i || unit.projected.depth >= figureOrder[i - 1].projected.depth - 1e-9)).toBe(true);
  }
  const before = (await state(page))!;
  expect(new Set(before.figureOrder.map(unit => unit.poseId)).size).toBeGreaterThan(1);
  expect(before.figureOrder.some(unit => unit.mirrored)).toBe(true);
  const width = page.getByRole('slider', { name: 'Tile width' });
  await width.press('Home');
  await expect.poll(async () => (await state(page))?.tileWidth).toBe(1);
  const resized = (await state(page))!;
  expect(resized.occupiedTiles).toEqual(before.occupiedTiles);
  expect(resized.worldRoot).toEqual(original.worldRoot);
  const diagonal = 0.35 / Math.SQRT2;
  const roots = resized.figureOrder.map(({ root }) => `${Math.round(root.x - diagonal)},${Math.round(root.y - diagonal)}`).sort();
  expect(roots).toEqual(resized.occupiedTiles.map(({ i, j }) => `${i},${j}`).sort());
  await characterDepth.press('End');
  expect((await state(page))!.effectiveDepthOffset).toBeLessThan(0.7);
  expect((await state(page))!.occupiedTiles).toEqual(resized.occupiedTiles);
  await expect(height).toHaveValue('3');
  const tablePose = page.getByRole('combobox', { name: 'Pose', exact: true });
  await tablePose.selectOption('alert');
  await page.getByRole('checkbox', { name: 'Show ground anchors' }).check();
  await page.getByRole('button', { name: '3×3', exact: true }).click();
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  const fitted = (await state(page))!;
  await page.getByRole('tab', { name: 'Lighting' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Lighting' }).getByText('Table preview', { exact: true })).toBeVisible();
  expect((await state(page))!.figureOrder).toEqual(fitted.figureOrder);
  expect((await state(page))!.zoom).toBe(fitted.zoom);
  await page.getByRole('tab', { name: 'World' }).click();
  await island.click();
  await expect.poll(async () => (await state(page))?.tileWidth).toBe(2.5);
  await expect(height).toHaveValue('3.6');
  await expect(page.getByRole('slider', { name: 'Formation depth offset' })).toHaveValue('0.35');
  expect((await state(page))!.figureOrder).toHaveLength(2);
  await table.click();
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  await expect(width).toHaveValue('1');
  await expect(characterDepth).toHaveValue('0.7');
  await expect(tablePose).toHaveValue('alert');
  expect((await state(page))!.figureOrder).toHaveLength(9);
  await reloadAfterSave(page);
  await expect.poll(async () => (await state(page))?.worldReady).toBe(true);
  await expect(table).toHaveAttribute('aria-pressed', 'true');
  await expect(width).toHaveValue('1');
  await openSections(page, 'Presentation');
  await expect(page.getByRole('checkbox', { name: 'Show ground anchors' })).toBeChecked();
  expect(errors).toEqual([]);
});

test('fits all Table populations automatically and defers the reframe during a depth drag', async ({ page }) => {
  await page.goto('./#/character-registration?view=world&context=table');
  const settled = async () => {
    await expect.poll(async () => {
      const current = await state(page);
      return current?.worldReady && !current.framing.pending;
    }).toBe(true);
    return (await state(page))!.framing;
  };
  const assertFit = async () => {
    const bounds = await settled();
    expect(bounds.left).toBeGreaterThan(12);
    expect(bounds.right).toBeLessThan(bounds.width - 12);
    expect(bounds.top).toBeGreaterThan(12);
    expect(bounds.bottom).toBeLessThan(bounds.toolbarTop);
  };
  await assertFit();
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (const size of ['6×6', '3×3']) {
      await page.getByRole('button', { name: size, exact: true }).click();
      for (const preset of ['Single', 'Adjacent', 'Scattered', 'Dense']) {
        await page.getByRole('button', { name: preset, exact: true }).click();
        await assertFit();
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSections(page, 'Character');
  const scale = page.getByRole('spinbutton', { name: 'World scale (×)' });
  await scale.fill('2.5');
  await scale.press('Tab');
  await assertFit();
  const slider = page.getByRole('slider', { name: 'Character depth offset' });
  await slider.scrollIntoViewIfNeeded();
  const before = await settled();
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
  try {
    await expect.poll(async () => (await state(page))!.settings.table.depthOffset).toBeLessThan(0);
    await expect.poll(async () => (await state(page))!.framing.pending).toBe(true);
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 200)));
    const during = (await state(page))!.framing;
    expect(during.scale).toBe(before.scale);
    expect(during.origin).toEqual(before.origin);
  } finally { await page.mouse.up(); }
  await assertFit();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  expect((await state(page))!.zoom).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await assertFit();
});
