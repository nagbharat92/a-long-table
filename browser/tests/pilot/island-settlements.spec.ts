import { expect, test } from '@playwright/test';
import type { IslandSettlements } from '../../src/world-family/render/island-settlements';
import { presentationImage } from './island-presentation';

interface Snapshot {
  settlements?: IslandSettlements;
  mainRoad?: { commons: { center: { x: number; y: number } }; routes: unknown; uplandRoutes: unknown; ascentRoad: unknown };
  triangles: number;
}

test('placement is opt-in, reversible, reproducible and independent of existing roads', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/island?seed=5&mainRoad=1&water=still&cloudMotion=still');
  const canvas = page.locator('[data-island-surface="true"]');
  await expect(canvas).toHaveAttribute('data-presentation', 'webgl');
  await expect(canvas).toHaveAttribute('data-settlements', 'off');
  const baseline = await presentationImage(canvas);
  const before = await page.evaluate(() => window.__pilot!.snapshot() as Snapshot);
  const toggle = page.getByRole('checkbox', { name: 'Settlement placement study', exact: true });
  await toggle.check();
  await expect(canvas).toHaveAttribute('data-settlements', /^(ready|partial)$/);
  const marked = await presentationImage(canvas);
  expect(marked).not.toBe(baseline);
  const after = await page.evaluate(() => window.__pilot!.snapshot() as Snapshot);
  expect(after.mainRoad).toEqual(before.mainRoad);
  expect(after.triangles).toBe(before.triangles);
  expect(after.settlements!.circles.length).toBeGreaterThan(0);
  expect(after.settlements!.budget!.remainingArea).toBeGreaterThanOrEqual(after.settlements!.budget!.countrysideArea);
  const main = after.settlements!.circles.find(circle => circle.kind === 'main');
  if (main) expect(main.center).toEqual(after.mainRoad!.commons.center);
  else expect(after.settlements!.status).not.toBe('ready');
  await expect(page.getByLabel('Settlement placement status')).not.toBeEmpty();
  await page.getByLabel('Smaller settlement radius', { exact: true }).fill('18');
  await page.getByLabel('Smaller settlement radius', { exact: true }).press('Tab');
  await expect(page).toHaveURL(/settlementHamlet=18/);
  const adjusted = await page.evaluate(() => (window.__pilot!.snapshot() as Snapshot).settlements);
  expect(adjusted!.settings.hamletRadius).toBe(18);
  await page.reload();
  await expect(toggle).toBeChecked();
  await expect(canvas).toHaveAttribute('data-settlements', /^(ready|partial)$/);
  expect(await page.evaluate(() => (window.__pilot!.snapshot() as Snapshot).settlements)).toEqual(adjusted);
  await toggle.uncheck();
  await expect(canvas).toHaveAttribute('data-settlements', 'off');
  expect(await presentationImage(canvas)).toBe(baseline);
  expect(errors).toEqual([]);
});

for (const seed of [902479, 902486, 902498]) {
  test(`reports supported circles and omissions without changing roads on seed ${seed}`, async ({ page }) => {
    await page.goto(`/#/island?seed=${seed}&mainRoad=1&settlements=1&water=still&cloudMotion=still`);
    const canvas = page.locator('[data-island-surface="true"]');
    await expect(canvas).toHaveAttribute('data-settlements', /^(ready|partial|unsupported)$/);
    const snapshot = await page.evaluate(() => window.__pilot!.snapshot() as Snapshot);
    const study = snapshot.settlements!;
    expect(study.message.length).toBeGreaterThan(20);
    expect(study.circles.filter(circle => circle.kind === 'hamlet').length).toBeLessThanOrEqual(study.settings.maxHamlets);
    expect(study.budget!.remainingArea).toBeGreaterThanOrEqual(study.budget!.countrysideArea);
    expect(study.circles.every(circle => circle.radius ===
      (circle.kind === 'main' ? study.settings.mainRadius : study.settings.hamletRadius))).toBe(true);
    await page.getByRole('button', { name: 'Rotate island right', exact: true }).click();
    await expect(canvas).toHaveAttribute('data-turning', 'false');
    expect(await page.evaluate(() => (window.__pilot!.snapshot() as Snapshot).settlements)).toEqual(study);
    await page.getByRole('button', { name: 'Elevation plan', exact: true }).click();
    await expect(canvas).toHaveAttribute('data-presentation', 'cpu');
    expect(await page.evaluate(() => (window.__pilot!.snapshot() as Snapshot).settlements)).toEqual(study);
  });
}

test('an explicitly smaller main radius preserves the main anchor in a capacity-based composition', async ({ page }) => {
  await page.goto('/#/island?seed=5&mainRoad=1&settlements=1&settlementMain=18&water=still&cloudMotion=still');
  const canvas = page.locator('[data-island-surface="true"]');
  await expect(canvas).toHaveAttribute('data-settlements', 'ready');
  const snapshot = await page.evaluate(() => window.__pilot!.snapshot() as Snapshot);
  expect(snapshot.settlements!.circles[0].kind).toBe('main');
  expect(snapshot.settlements!.circles.filter(circle => circle.kind === 'hamlet').length).toBeGreaterThan(0);
  expect(snapshot.settlements!.circles[0].center).toEqual(snapshot.mainRoad!.commons.center);
  expect(snapshot.settlements!.settings.mainRadius).toBe(18);
  await expect(page.getByLabel('Main village radius', { exact: true })).toHaveValue('18');
  await expect(page.getByLabel('Settlement placement status')).toContainText('Main envelope fits at the fixed commons');
});

test('land capacity spreads villages across seed 902484 while keeping roadside settlements', async ({ page }) => {
  await page.goto('/#/island?seed=902484&mainRoad=1&settlements=1&water=still&cloudMotion=still');
  const canvas = page.locator('[data-island-surface="true"]');
  await expect(canvas).toHaveAttribute('data-settlements', 'ready');
  const original = await page.evaluate(() => window.__pilot!.snapshot() as Snapshot);
  const study = original.settlements!;
  const hamlets = study.circles.filter(circle => circle.kind === 'hamlet');
  expect(hamlets.length).toBeGreaterThan(2);
  expect(hamlets.some(circle => circle.roadside)).toBe(true);
  expect(hamlets.some(circle => !circle.roadside)).toBe(true);
  expect(hamlets.some(circle => circle.center.x < original.mainRoad!.commons.center.x - circle.radius
    && circle.center.y < original.mainRoad!.commons.center.y - circle.radius)).toBe(true);
  expect(study.budget!.remainingArea).toBeGreaterThanOrEqual(study.budget!.countrysideArea);
  await expect(page.getByLabel('Settlement land budget')).toContainText('square units');
  const alternatives = page.getByRole('checkbox', { name: 'Show other settlement opportunities', exact: true });
  const before = await presentationImage(canvas);
  await alternatives.check();
  await expect(page).toHaveURL(/settlementCandidates=1/);
  expect(await presentationImage(canvas)).not.toBe(before);
  expect(await page.evaluate(() => (window.__pilot!.snapshot() as Snapshot).settlements)).toEqual(study);
  const countryside = page.getByLabel('Countryside reserve (%)', { exact: true });
  await countryside.fill('75');
  await countryside.press('Tab');
  await expect(page).toHaveURL(/settlementCountryside=75/);
  const quieter = await page.evaluate(() => window.__pilot!.snapshot() as Snapshot);
  expect(quieter.settlements!.circles.filter(circle => circle.kind === 'hamlet').length).toBeLessThan(hamlets.length);
  expect(quieter.mainRoad).toEqual(original.mainRoad);
  expect(quieter.settlements!.budget!.remainingArea).toBeGreaterThanOrEqual(quieter.settlements!.budget!.countrysideArea);
  await page.reload();
  await expect(countryside).toHaveValue('75');
  await expect(alternatives).toBeChecked();
  expect(await page.evaluate(() => (window.__pilot!.snapshot() as Snapshot).settlements)).toEqual(quieter.settlements);
});

test('shows circles without roads in the elevation plan and preserves material diagnostics', async ({ page }) => {
  await page.goto('/#/island?seed=5&projection=plan&water=still&cloudMotion=still');
  const canvas = page.locator('[data-island-surface="true"]');
  await expect(canvas).toHaveAttribute('data-settlements', 'off');
  const baseline = await presentationImage(canvas);
  const toggle = page.getByRole('checkbox', { name: 'Settlement placement study', exact: true });
  await toggle.check();
  await expect(canvas).toHaveAttribute('data-settlements', /^(ready|partial)$/);
  await expect(canvas).toHaveAttribute('data-main-road', 'off');
  expect(await presentationImage(canvas)).not.toBe(baseline);
  expect(await page.evaluate(() => (window.__pilot!.snapshot() as Snapshot).mainRoad)).toBeUndefined();
  await toggle.uncheck();
  expect(await presentationImage(canvas)).toBe(baseline);
  await page.goto('/#/island?seed=5&projection=plan&regions=1&water=still');
  await expect(canvas).toHaveAttribute('data-settlements', 'off');
  const regions = await presentationImage(canvas);
  await toggle.check();
  await expect(canvas).toHaveAttribute('data-settlements', /^(ready|partial)$/);
  expect(await presentationImage(canvas)).toBe(regions);
});
