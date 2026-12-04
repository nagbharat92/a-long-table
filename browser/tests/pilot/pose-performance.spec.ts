import { expect, test, type Page } from '@playwright/test';

type Point = { x: number; y: number; z: number };
type Frame = {
  stage: string; pose: string; root: Point; source: Point; destination: Point; groundZ: number;
  clearance: number; mirrored: boolean; tilt: number; proportions: { horizontal: number; vertical: number };
  elapsed: number; playing: boolean;
};
type State = { performance: Frame; worldRoot: Point; occupiedTiles: { i: number; j: number }[]; saving: boolean; worldReady: boolean;
  figureOrder: { poseId: string }[] };
const state = (page: Page) => page.evaluate(() => window.__pilot?.snapshot() as State);
const neutral = { horizontal: 1, vertical: 1 };

async function setup(page: Page) {
  await page.goto('./#/character-registration?view=performance');
  const panel = page.getByRole('tabpanel', { name: 'Performance' });
  const button = (name: string) => panel.getByRole('button', { name, exact: true });
  const select = (name: string) => panel.getByRole('combobox', { name, exact: true });
  await button('Pose').click();
  await expect(button('Play movement')).toBeEnabled();
  return { panel, button, select };
}

test('plays all five stationary presets with the supplied Young Farmer poses', async ({ page }) => {
  const { panel, button, select } = await setup(page);
  await expect(select('Source pose')).toHaveValue('chop-windup');
  await expect(select('Destination pose')).toHaveValue('chop-impact');
  await expect(panel.getByRole('slider', { name: 'Sprite-switch timing' })).toHaveAttribute('aria-valuetext', '10%');
  await expect(panel.getByLabel('Total pose duration')).toHaveText('300 ms');
  const failures: string[] = [];
  page.on('pageerror', error => failures.push(error.message));
  await page.clock.install();
  for (const [preset, destination, total] of [
    ['snap', 'chop-impact', 300], ['pop', 'celebrate', 380], ['recoil', 'alert', 230], ['sink', 'resting', 400], ['shift', 'consider', 260],
  ] as const) {
    await select('Performance preset').selectOption(preset);
    await select('Source pose').selectOption(preset === 'snap' ? 'chop-windup' : 'idle');
    await select('Destination pose').selectOption(destination);
    await expect(panel.getByLabel('Total pose duration')).toHaveText(`${total} ms`);
    const before = await state(page);
    expect(before.performance.source).toEqual(before.performance.destination);
    expect(before.occupiedTiles).toEqual([{ i: 0, j: 0 }]);
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
    await button('Play movement').evaluate((node: HTMLButtonElement) => node.click());
    await page.clock.runFor(total + 48);
    const done = await state(page);
    expect(done.performance).toMatchObject({ stage: 'complete', pose: destination, root: before.worldRoot, elapsed: total,
      tilt: 0, proportions: neutral, playing: false });
    expect(done.occupiedTiles).toEqual(before.occupiedTiles);
    await page.clock.runFor(250);
    expect((await state(page)).performance).toEqual(done.performance);
    await page.clock.resume();
  }
  expect(failures).toEqual([]);
});

test('keeps sprite choice independent and supports arbitrary pairs, reverse, loop, and replay', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { async writeText(text: string) { document.body.dataset.poseExport = text; } },
  }));
  const { button, select, panel } = await setup(page);
  const play = button('Play movement');
  await select('Performance preset').selectOption('shift');
  await select('Direction of attention').selectOption('left');
  await page.clock.install();
  for (const [source, destination] of [
    ['welcome', 'consider'], ['consider', 'refuse'], ['refuse', 'celebrate'], ['celebrate', 'idle'], ['idle', 'resting'], ['resting', 'idle'],
  ] as const) {
    await select('Source pose').selectOption(source);
    await select('Destination pose').selectOption(destination);
    const { worldRoot } = await state(page);
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
    await play.evaluate((node: HTMLButtonElement) => node.click());
    await page.clock.runFor(128);
    expect((await state(page)).performance).toMatchObject({ pose: source, stage: 'transition', mirrored: true, groundZ: worldRoot.z });
    expect((await state(page)).performance.root.x).toBeGreaterThan(worldRoot.x);
    await page.clock.runFor(64);
    expect((await state(page)).performance.pose).toBe(destination);
    await page.clock.runFor(112);
    expect((await state(page)).performance).toMatchObject({ pose: destination, root: worldRoot, proportions: neutral });
    await page.clock.resume();
  }
  await select('Performance preset').selectOption('sink');
  await expect(select('Source pose')).toHaveValue('resting');
  await expect(select('Destination pose')).toHaveValue('idle');
  await button('0.5×').click();
  await button('Reverse direction').click();
  await button('Loop playback').click();
  const reset = (name: string) => button(name).evaluate((node: HTMLButtonElement) => node.click());
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
  await reset('Play movement');
  expect((await state(page)).performance.pose).toBe('idle');
  await page.clock.runFor(848);
  expect((await state(page)).performance).toMatchObject({ pose: 'resting', stage: 'complete', playing: true, proportions: neutral });
  await page.clock.runFor(576);
  expect((await state(page)).performance.pose).toBe('idle');
  await reset('Reset');
  expect((await state(page)).performance).toMatchObject({ pose: 'idle', stage: 'ready' });
  await page.clock.resume();
  await button('Copy Sink configuration').click();
  await expect(panel.getByText('Sink configuration copied.')).toBeVisible();
  const exported = await page.locator('body').getAttribute('data-pose-export');
  expect(exported).toContain('Character Lab V0.8.4 | Sink (Reverse on)');
  expect(exported).toContain('Source: Resting. Destination: Idle. Attention: Left.');
  expect(exported).toContain('sprite switch 50%');
});

test('renders a ballistic pop above its fixed ground plane and saves pose tuning separately', async ({ page }) => {
  const { panel, button, select } = await setup(page);
  await select('Performance preset').selectOption('pop');
  await select('Destination pose').selectOption('celebrate');
  const slider = panel.getByRole('slider', { name: 'Pop height' });
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', '0.26 u');
  const presentation = panel.locator('summary:visible').getByText('Presentation', { exact: true });
  await presentation.click();
  const shadows = panel.getByRole('checkbox', { name: 'Show shadows' });
  await page.clock.install();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
  await button('Play movement').evaluate((node: HTMLButtonElement) => node.click());
  await page.clock.runFor(208);
  const airborne = await state(page);
  expect(airborne.performance.clearance).toBeGreaterThan(0.25);
  expect(airborne.performance.groundZ).toBe(airborne.worldRoot.z);
  expect(airborne.performance.pose).toBe('celebrate');
  const canvas = page.locator('.p-character-scene');
  const lit = await canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  await button('Reset').evaluate((node: HTMLButtonElement) => node.click());
  await shadows.evaluate((node: HTMLInputElement) => node.click());
  await button('Play movement').evaluate((node: HTMLButtonElement) => node.click());
  await page.clock.runFor(208);
  expect((await state(page)).performance).toEqual(airborne.performance);
  const unlit = await canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  expect(unlit).not.toBe(lit);
  await page.clock.resume();
  await expect.poll(async () => (await state(page)).saving).toBe(false);
  await page.reload();
  await expect(slider).toHaveAttribute('aria-valuetext', '0.26 u');
  await button('Travel').click();
  await expect(panel.getByLabel('Total performance duration')).toHaveText('802 ms');
  await button('Pose').click();
  await button('Reset to defaults').click();
  await expect(slider).toHaveAttribute('aria-valuetext', '0.25 u');
  await expect(select('Destination pose')).toHaveValue('celebrate');
});

test('exposes new registered sprites in Island formations and Table populations', async ({ page }) => {
  await page.goto('./#/character-registration?view=world&context=island');
  await expect.poll(async () => (await state(page)).worldReady).toBe(true);
  const world = page.getByRole('tabpanel', { name: 'World' });
  const slot = world.getByRole('combobox', { name: 'Character 1 pose' });
  await slot.selectOption('welcome');
  await expect.poll(async () => (await state(page)).figureOrder[0].poseId).toBe('welcome');
  await world.getByRole('button', { name: 'Table', exact: true }).click();
  await expect.poll(async () => (await state(page)).worldReady).toBe(true);
  const character = world.locator('summary:visible').getByText('Character', { exact: true });
  await character.click();
  await world.getByRole('combobox', { name: 'Pose', exact: true }).selectOption('gathering');
  await expect.poll(async () => (await state(page)).figureOrder.every(unit => unit.poseId === 'gathering')).toBe(true);
  await page.getByRole('tab', { name: 'Registration' }).click();
  await page.getByRole('group', { name: 'Pose library' }).getByRole('button', { name: 'Gathering', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Source figurine with registration guides' })).toBeVisible();
});
