import { expect, test } from '@playwright/test';

interface Island {
  seed: number; triangles: number; mainRoad: unknown; heightComposition: number[];
  settlements?: { settings: { hamletRadius: number } };
}
interface Snapshot extends Island { generationCount: number; islands: Island[] }

test('settlement settings reach retained islands without changing terrain, roads or layout identities', async ({ page }) => {
  const snapshot = () => page.evaluate(() => window.__pilot!.snapshot() as Snapshot);
  await page.goto('/#/island?seed=5&mainRoad=1&settlements=1&water=still&cloudMotion=still');
  await expect(page.locator('[data-ready="true"]')).toBeVisible();
  await expect(page).toHaveTitle('Settlements');
  const initial = await snapshot();
  await page.getByRole('button', { name: 'Four islands', exact: true }).click();
  await expect(page.getByRole('button', { name: 'One island', exact: true })).toBeEnabled({ timeout: 90000 });
  const seeds = (await snapshot()).islands.map(island => island.seed);
  await page.getByRole('button', { name: 'One island', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Four islands', exact: true })).toBeEnabled();
  const radius = page.getByLabel('Smaller settlement radius', { exact: true });
  await radius.fill('18');
  await radius.press('Tab');
  await expect(page).toHaveURL(/settlementHamlet=18/);
  await page.getByRole('button', { name: 'Four islands', exact: true }).click();
  await expect(page.getByRole('button', { name: 'One island', exact: true })).toBeEnabled({ timeout: 90000 });
  const changed = await snapshot();
  expect(changed.generationCount).toBe(4);
  expect(changed.islands.map(island => island.seed)).toEqual(seeds);
  expect(changed.islands.every(island => island.settlements?.settings.hamletRadius === 18)).toBe(true);
  expect(changed.triangles).toBe(initial.triangles);
  expect(changed.heightComposition).toEqual(initial.heightComposition);
  expect(changed.mainRoad).toEqual(initial.mainRoad);
  await page.screenshot({ path: 'test-results/shared-study/settlements-desktop.png' });
  await page.getByRole('checkbox', { name: 'Settlement placement study', exact: true }).uncheck();
  await expect(page).toHaveTitle('Island Explorer');
  expect((await snapshot()).islands.every(island => island.settlements === undefined)).toBe(true);
  expect((await snapshot()).mainRoad).toEqual(initial.mainRoad);
});
