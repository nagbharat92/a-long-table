import { expect, test, type Page } from '@playwright/test';
import type { LandmarkRegistration } from '../../src/geometry-lab/landmark-registration';
import type { Point } from '../../src/geometry-lab/geometry';
import { artworkChoice, chooseTerrainArtwork, downloadGeometryReference, geometryImport, geometrySnapshot, openAdvancedCorrections,
  tintGeometryReference } from './geometry-test-helpers';

type Lab = { screen: { anchors: Point[] }; texturing: {
  landmarkRegistration?: LandmarkRegistration; landmarks?: readonly Point[];
} };
const state = (page: Page) => geometrySnapshot<Lab>(page);
const record = async (page: Page) => (await state(page)).texturing.landmarkRegistration!;
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const disclosure = (page: Page) => page.getByText('Landmark registration', { exact: true });
const openRegistration = (page: Page) => button(page, 'Register artwork landmarks').click();

test('annotates and traces a library asset without changing its existing projection or instances', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab');
  const scene = page.getByRole('img', { name: 'Reference geometry', exact: true });
  const place = async () => scene.click({ position: (await state(page)).screen.anchors[0] });
  await place();
  await tab(page, 'Texturing').click();
  const png = await downloadGeometryReference(page);
  await tab(page, 'Composition').click();
  await geometryImport(page, 'Composition').setInputFiles(['first.png', 'second.png'].map(name =>
    ({ name, buffer: png, mimeType: 'image/png' })));
  const first = artworkChoice(page, 'Composition', 'first.png', 'Ready');
  const second = artworkChoice(page, 'Composition', 'second.png', 'Ready');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await tab(page, 'Texturing').click();
  await openAdvancedCorrections(page);
  // Structural annotations drive the mesh, but should not alter the independent existing projection.
  await button(page, 'Existing projection').click();
  await tab(page, 'Composition').click();
  await chooseTerrainArtwork(page, { Top: 'first.png' });
  await place();
  await scene.hover({ position: { x: 2, y: 2 } });
  const pixels = () => scene.evaluate(canvas => (canvas as HTMLCanvasElement).toDataURL());
  const original = await pixels();
  await tab(page, 'Texturing').click();
  await openAdvancedCorrections(page);
  const correction = (await state(page)).texturing.landmarks;
  await expect(button(page, 'Register artwork landmarks')).toBeHidden();
  await disclosure(page).click();
  await openRegistration(page);
  await expect(page.getByRole('heading', { name: 'Canonical geometry' })).toBeVisible();
  const initial = await record(page);
  expect(initial.targets.filter(t => t.kind === 'top')).toHaveLength(4);
  expect(initial.targets.filter(t => t.kind === 'base')).toHaveLength(3);
  expect(initial.material).toHaveLength(0);

  const corner = page.getByRole('button', { name: /^Top corner/ }).first();
  const start = (await corner.boundingBox())!;
  const center = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 14, center.y + 8, { steps: 4 });
  await page.mouse.up();
  expect((await record(page)).structural).not.toEqual(initial.structural);
  expect((await record(page)).targets).toEqual(initial.targets);

  const sourceControls = page.getByRole('group', { name: 'Source PNG camera controls' });
  const sourceImage = page.getByRole('img', { name: /^Original PNG/ });
  const before = await record(page);
  await sourceControls.getByRole('button', { name: 'Zoom in' }).click();
  expect((await corner.boundingBox())?.width).toBe(start.width);
  const sourcePane = page.getByRole('group', { name: 'Source', exact: true });
  await sourcePane.focus();
  const prePan = await sourceImage.boundingBox();
  await page.keyboard.press('a');
  expect((await sourceImage.boundingBox())?.x).not.toBe(prePan?.x);
  expect(await record(page)).toEqual(before);
  await sourceControls.getByRole('button', { name: 'Fit', exact: true }).click();

  await button(page, 'Add transition points').click();
  const image = (await sourceImage.boundingBox())!;
  for (const [x, y] of [[.28, .63], [.51, .72], [.70, .62]]) {
    await page.mouse.click(image.x + image.width * x, image.y + image.height * y);
  }
  const traced = await record(page);
  expect(traced.material).toHaveLength(3);
  await button(page, 'Transition point 2').press('ArrowDown');
  expect((await record(page)).material[1].point.y).toBe(traced.material[1].point.y + 1);
  await button(page, 'Transition point 2').press('Delete');
  expect((await record(page)).material.map(({ id }) => id)).toEqual([traced.material[0].id, traced.material[2].id]);

  const frontCorner = (await page.getByRole('button', { name: /^Top corner/ }).all()).find((_locator, i) =>
    traced.structural[i].y === Math.max(...traced.structural.slice(0, 4).map(point => point.y)))!;
  const frontDot = (await frontCorner.boundingBox())!;
  await page.mouse.click(frontDot.x + frontDot.width / 2, frontDot.y + frontDot.height / 2);
  expect((await record(page)).material).toHaveLength(3);
  expect((await record(page)).structural).toEqual(traced.structural);

  const visible = page.getByRole('checkbox', { name: 'Show registration landmarks' });
  await visible.uncheck();
  await expect(corner).toHaveCount(0);
  await visible.check();
  await expect(corner).toBeVisible();
  const changed = await record(page);
  await tab(page, 'Geometry').click();
  await tab(page, 'Composition').click();
  expect(await pixels()).toBe(original);
  await second.click();
  await tab(page, 'Texturing').click();
  await openRegistration(page);
  expect(await record(page)).toEqual(initial);
  await tab(page, 'Composition').click();
  await first.click();
  await tab(page, 'Texturing').click();
  expect(await record(page)).toEqual(changed);
  expect((await state(page)).texturing.landmarks).toEqual(correction);
  await button(page, 'Reset registration landmarks').click();
  expect((await record(page)).structural).toEqual(initial.structural);
  expect((await record(page)).material).toEqual([]);
});

test('annotates all regular hex top corners without enabling hex deformation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab?shape=hex');
  const scene = page.getByRole('img', { name: 'Reference geometry', exact: true });
  await scene.click({ position: (await state(page)).screen.anchors[0] });
  await tab(page, 'Texturing').click();
  const png = await tintGeometryReference(page, await downloadGeometryReference(page), 'transparent', .5);
  const name = 'translucent-hex.png';
  await geometryImport(page, 'Texturing').setInputFiles({ name, mimeType: 'image/png', buffer: png });
  await expect(artworkChoice(page, 'Texturing', name, 'Needs review')).toHaveAttribute('aria-pressed', 'true');
  await openAdvancedCorrections(page);
  await expect(button(page, 'Corrected')).toBeDisabled();
  await disclosure(page).click();
  await openRegistration(page);
  const initial = await record(page);
  expect(initial.targets.filter(t => t.kind === 'top')).toHaveLength(6);
  expect(initial.targets.filter(t => t.kind === 'base')).toHaveLength(4);
  await page.getByRole('button', { name: /^Bottom corner/ }).first().press('ArrowUp');
  expect((await record(page)).structural).not.toEqual(initial.structural);
  await button(page, 'Done').click();
  await button(page, 'Reset registration landmarks').click();
  expect((await record(page)).structural).toEqual(initial.structural);
  await expect(button(page, 'Corrected')).toBeDisabled();
});
