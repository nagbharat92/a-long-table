import { expect, test } from '@playwright/test';
import { presentationImage } from './island-presentation';

test('seed 902506 places the commons beside the reachable gully and renders its full climb', async ({ page }) => {
  await page.goto('/#/island?version=v2&seed=902506&view=3&water=still&mainRoad=1');
  const canvas = page.locator('[data-island-surface="true"]');
  await expect(canvas).toHaveAttribute('data-main-road', 'partial');
  const network = await page.evaluate(() => (window.__pilot!.snapshot() as {
    mainRoad: {
      beaches: number; routes: unknown[]; unconnected: unknown[]; uplandIssue?: string;
      commons: { center: { x: number; y: number }; radius: number };
      uplandRoutes: { points: { x: number; y: number }[]; slopeEntrance: { x: number; y: number } }[];
      ascentRoad: { status: string; points: { x: number; y: number; z: number }[];
        summitEntrance: { x: number; y: number; z: number }; arrival?: unknown };
    };
  }).mainRoad);
  expect(network.routes).toHaveLength(network.beaches);
  expect(network.unconnected).toEqual([]);
  expect(network.uplandIssue).toBeUndefined();
  expect(network.uplandRoutes).toHaveLength(1);
  const approach = network.uplandRoutes[0], climb = network.ascentRoad;
  expect(Math.hypot(network.commons.center.x - approach.slopeEntrance.x,
    network.commons.center.y - approach.slopeEntrance.y)).toBeLessThanOrEqual(36);
  expect(climb.points[0]).toEqual({ ...approach.points[0], z: 0 });
  expect(climb.points.at(-1)).toEqual(climb.summitEntrance);
  expect(climb.summitEntrance.z).toBe(16);
  expect(climb.status).toBe('partial');
  expect(climb.arrival).toBeUndefined();
  await expect(page.getByLabel('Main road status')).toContainText('road reaches the gully summit');
});

for (const seed of [902497, 902498, 902500, 902502, 902482, 902486, 902488, 902492, 5, 19]) {
  test(`all eligible beaches join the commons on seed ${seed}, including flat islands`, async ({ page }) => {
    await page.goto(`/#/island?version=v2&seed=${seed}&view=2&water=still&mainRoad=1`);
    const canvas = page.locator('[data-island-surface="true"]');
    await expect(canvas).toHaveAttribute('data-main-road', 'ready');
    const network = await page.evaluate(() => (window.__pilot!.snapshot() as {
      mainRoad: { beaches: number; routes: { beachId: number;
        mouth: { inlandLength: number; sandLength: number; outward: { x: number; y: number } } }[]; unconnected: unknown[];
        uplandRoutes: unknown[]; commons: { center: { x: number; y: number }; radius: number };
        ascentRoad?: { status: string; points: { x: number; y: number; z: number }[]; arrival: { z: number } } };
    }).mainRoad);
    expect(network.beaches).toBeGreaterThan(0);
    expect(network.routes).toHaveLength(network.beaches);
    expect(new Set(network.routes.map(route => route.beachId)).size).toBe(network.beaches);
    expect(network.unconnected).toEqual([]);
    for (const route of network.routes) {
      expect(route.mouth.inlandLength).toBeGreaterThan(0);
      expect(route.mouth.sandLength).toBeGreaterThanOrEqual(4);
      expect(route.mouth.sandLength).toBeLessThanOrEqual(8);
      expect(Math.hypot(route.mouth.outward.x, route.mouth.outward.y)).toBeCloseTo(1, 6);
    }
    expect(network.commons.radius).toBe(12);
    const climb = network.ascentRoad?.points ?? [];
    for (let i = 1; i < climb.length - 1; i++) {
      const a = climb[i - 1], b = climb[i], c = climb[i + 1];
      const cross = Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x));
      if (cross < 1e-8) continue;
      const radius = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y)
        * Math.hypot(c.x - a.x, c.y - a.y) / (2 * cross);
      expect(radius).toBeGreaterThanOrEqual(8 - 1e-5);
    }
    if ([902482, 902486, 902488, 902492].includes(seed)) {
      expect(network.uplandRoutes).toHaveLength(1);
      expect(network.ascentRoad?.status).toBe('ready');
      expect(network.ascentRoad!.points[0].z).toBe(0);
      const height = seed === 902492 ? 16 : 8;
      expect(network.ascentRoad!.points.at(-1)!.z).toBe(height);
      expect(network.ascentRoad!.arrival.z).toBe(height);
    }
    await expect(page.getByLabel('Main road status')).toContainText(
      `${network.beaches} of ${network.beaches} eligible beaches connected to the village commons`);
    if (seed === 5 || seed === 19) {
      expect(network.uplandRoutes).toEqual([]);
      await expect(page.getByLabel('Main road status')).toContainText('without a gully approach');
    }
  });
}

test('tiny shores do not generate roads on seed 902486', async ({ page }) => {
  await page.goto('/#/island?version=v2&seed=902486&view=2&water=still&mainRoad=1');
  const canvas = page.locator('[data-island-surface="true"]');
  await expect(canvas).toHaveAttribute('data-main-road', 'ready');
  await expect(page.getByLabel('Main road status')).toContainText('2 of 2 eligible beaches');
  await expect(page.getByLabel('Main road status')).toContainText('3 small shores left without roads');
  const network = await page.evaluate(() => (window.__pilot!.snapshot() as {
    mainRoad: { beaches: number; skippedBeaches: number; routes: unknown[]; uplandRoutes: unknown[];
      commons: { radius: number } };
  }).mainRoad);
  expect(network.beaches).toBe(2);
  expect(network.skippedBeaches).toBe(3);
  expect(network.routes).toHaveLength(2);
  expect(network.uplandRoutes).toHaveLength(1);
  expect(network.commons.radius).toBe(12);
});

test('main road is opt-in, visible, reversible and reproducible without changing terrain', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#/island?version=v2&seed=902479&water=still');
  const canvas = page.locator('[data-island-surface="true"]');
  await expect(canvas).toHaveAttribute('data-presentation', 'webgl');
  await expect(canvas).toHaveAttribute('data-main-road', 'off');
  const baseline = await presentationImage(canvas);
  const geometry = await canvas.getAttribute('data-triangles');
  const toggle = page.getByRole('checkbox', { name: 'Main road prototype', exact: true });
  await toggle.check();
  await expect(canvas).toHaveAttribute('data-main-road', 'ready');
  const road = await presentationImage(canvas);
  expect(road).not.toBe(baseline);
  await expect(page.getByLabel('Main road status')).toContainText('4-unit width');
  await expect(page.getByLabel('Main road status')).toContainText('2 of 2 eligible beaches connected to the village commons');
  const network = await page.evaluate(() => (window.__pilot!.snapshot() as {
    mainRoad: { beaches: number; routes: { beachId: number }[]; unconnected: unknown[];
      commons: { radius: number; entrances: unknown[] }; uplandRoutes: unknown[];
      ascentRoad: { status: string; points: { x: number; y: number; z: number }[];
        summitEntrance: { z: number }; arrival: { x: number; y: number; z: number } } };
  }).mainRoad);
  expect(network.beaches).toBe(2);
  expect(network.routes).toHaveLength(2);
  expect(new Set(network.routes.map(route => route.beachId)).size).toBe(2);
  expect(network.unconnected).toEqual([]);
  expect(network.commons.radius).toBe(12);
  expect(network.commons.entrances.length).toBeGreaterThanOrEqual(2);
  expect(network.uplandRoutes).toHaveLength(1);
  expect(network.ascentRoad.status).toBe('ready');
  expect(network.ascentRoad.points[0].z).toBe(0);
  expect(network.ascentRoad.summitEntrance.z).toBe(8);
  expect(network.ascentRoad.points.at(-1)).toEqual(network.ascentRoad.arrival);
  expect(network.ascentRoad.arrival.z).toBe(8);
  await expect(page.getByLabel('Main road status')).toContainText('climbs the gully to a short upland arrival');
  await expect(canvas).toHaveAttribute('data-triangles', geometry!);
  await toggle.uncheck();
  await expect(canvas).toHaveAttribute('data-main-road', 'off');
  expect(await presentationImage(canvas)).toBe(baseline);
  await toggle.check();
  expect(await presentationImage(canvas)).toBe(road);
  await page.reload();
  await expect(toggle).toBeChecked();
  await expect(canvas).toHaveAttribute('data-main-road', 'ready');
  expect(await presentationImage(canvas)).toBe(road);
  await page.getByRole('button', { name: 'Rotate island right', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-turning', 'false');
  await expect(canvas).toHaveAttribute('data-view', '1');
  await expect(canvas).toHaveAttribute('data-main-road', 'ready');
  await page.getByRole('button', { name: 'Elevation plan', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-presentation', 'cpu');
  const planRoad = await presentationImage(canvas);
  await toggle.uncheck();
  expect(await presentationImage(canvas)).not.toBe(planRoad);
  await expect(canvas).toHaveAttribute('data-triangles', geometry!);
  expect(errors).toEqual([]);
});

test('main road stays out of diagnostic masks and malformed links report an error', async ({ page }) => {
  await page.goto('/#/island?version=v2&seed=902479&water=still&mainRoad=1&groundMask=1');
  const canvas = page.locator('[data-island-surface="true"]');
  await expect(canvas).toHaveAttribute('data-main-road', 'ready');
  const mask = await presentationImage(canvas);
  await page.getByRole('checkbox', { name: 'Main road prototype', exact: true }).uncheck();
  expect(await presentationImage(canvas)).toBe(mask);
  await page.goto('/#/island?version=v2&mainRoad=invalid');
  await expect(page.getByRole('alert')).toContainText('Unknown main-road prototype setting');
});
