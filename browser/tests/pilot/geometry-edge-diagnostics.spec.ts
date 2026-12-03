import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { arrangementWater, buildElevatedArrangement, Point } from '../../src/geometry-lab/geometry';
import { advancedCorrections, applyTerrainSetToAll, artworkChoice, chooseTerrainArtwork, downloadGeometryReference, geometryImport,
  openAdvancedCorrections, openGeometryDisclosure, terrainRole, terrainRoleNames, terrainSetSelect, tintGeometryReference } from './geometry-test-helpers';

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

type LabState = {
  topology: 'square' | 'hex';
  arrangement: string;
  terrain: ReturnType<typeof buildElevatedArrangement>;
  showWater: boolean;
  waterFaces: ReturnType<typeof arrangementWater>;
  selectedTile?: string;
  yaw: number;
  elevation: number;
  view: object;
  screen: { anchors: Point[]; scale: number };
  guides: boolean;
  reframing: boolean;
  composition: { assignments: Record<string, string>; selected?: string; selectedSet: string };
};
const labels = ['Geometry boundaries', 'Artwork boundaries', 'Clipping masks', 'Surface ownership'] as const;
const snapshot = (page: Page) => page.evaluate(() => window.__pilot?.snapshot() as LabState);

function lab(page: Page) {
  const inspector = page.getByRole('complementary', { name: 'Inspector', exact: true });
  const tab = (name: string) => inspector.getByRole('tab', { name, exact: true });
  const composition = inspector.getByRole('tabpanel', { name: 'Composition', exact: true });
  const disclosure = advancedCorrections(page).locator('details').filter({ has: page.locator('summary').filter({ hasText: /^Edge diagnostics$/ }) });
  const canvas = page.getByRole('img', { name: 'Reference geometry', exact: true });
  return {
    inspector, tab, composition, disclosure,
    summary: disclosure.locator('summary'),
    overlay: (name: typeof labels[number]) => disclosure.getByRole('checkbox', { name, exact: true }),
    opacity: disclosure.getByRole('slider', { name: 'Artwork opacity', exact: true }),
    reset: disclosure.getByRole('button', { name: 'Reset diagnostics', exact: true }),
    arrangement: () => inspector.getByRole('combobox', { name: 'Arrangement', exact: true }),
    clickTile: async (index: number) => canvas.click({ position: (await snapshot(page)).screen.anchors[index] }),
    async frame() {
      // Keep the pointer off tile tops so temporary placement/selection ink cannot affect the comparison.
      await canvas.hover({ position: { x: 2, y: 2 } });
      const pixels = await canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL());
      return createHash('sha256').update(pixels).digest('hex');
    },
    sample: (points: Point[]) => canvas.evaluate((node: HTMLCanvasElement, points) => {
      // Repeated direct reads can move the app canvas to a different antialiasing backend in Chromium.
      const readback = document.createElement('canvas');
      readback.width = points.length;
      readback.height = 1;
      const ctx = readback.getContext('2d', { willReadFrequently: true })!;
      return points.map(({ x, y }, i) => {
        ctx.drawImage(node, Math.floor(x * node.width / node.clientWidth), Math.floor(y * node.height / node.clientHeight),
          1, 1, i, 0, 1, 1);
        return [...ctx.getImageData(i, 0, 1, 1).data];
      });
    }, points),
  };
}

async function openLab(page: Page, shape: 'square' | 'hex' = 'square') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`./#/geometry-lab?shape=${shape}`);
  const ui = lab(page);
  await expect(ui.tab('Geometry')).toHaveAttribute('aria-selected', 'true');
  return ui;
}

async function sceneState(page: Page) {
  const { topology, arrangement, terrain, showWater, waterFaces, selectedTile, yaw, elevation, view,
    screen, guides, reframing, composition } = await snapshot(page);
  return { topology, arrangement, terrain, showWater, waterFaces, selectedTile, yaw, elevation, view,
    screen, guides, reframing, assignments: composition.assignments, selectedArtwork: composition.selected,
    selectedSet: composition.selectedSet };
}

test('isolates Texturing diagnostics and shares their paint with Composition but not Geometry', async ({ page }) => {
  const ui = await openLab(page);
  await ui.clickTile(0);
  await ui.tab('Texturing').click();
  // Use the canonical export, not registration heuristics on the hand-painted grass assets.
  const png = await tintGeometryReference(page, await downloadGeometryReference(page));
  const name = 'canonical-reference.png';

  await ui.tab('Geometry').click();
  await ui.arrangement().selectOption('pair');
  await ui.clickTile(1);
  await ui.inspector.getByRole('slider', { name: 'Selected tile elevation', exact: true }).press('ArrowLeft');
  await expect.poll(async () => (await snapshot(page)).reframing).toBe(false);
  await page.getByRole('checkbox', { name: 'Show geometry guides', exact: true }).uncheck();
  const fittedScale = (await snapshot(page)).screen.scale;
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();

  await ui.tab('Composition').click();
  const sharpClay = await ui.frame();
  await geometryImport(page, 'Composition').setInputFiles({ name, mimeType: 'image/png', buffer: png });
  const artwork = artworkChoice(page, 'Composition', name, 'Ready');
  await expect(artwork).toHaveAttribute('aria-pressed', 'true');
  await chooseTerrainArtwork(page, { Top: name });
  await ui.clickTile(0);
  await ui.clickTile(1);

  await ui.tab('Geometry').click();
  const geometryFrame = await ui.frame();
  await ui.tab('Texturing').click();
  await openAdvancedCorrections(page);
  const texturingFrame = await ui.frame();
  await expect(ui.summary).toHaveText('Edge diagnostics');
  await expect(ui.disclosure).toHaveJSProperty('open', false);
  await expect(ui.opacity).toBeHidden();
  await ui.tab('Composition').click();
  await expect(ui.composition.getByText('Edge diagnostics', { exact: true })).toHaveCount(0);
  const normal = await ui.frame();
  const before = await sceneState(page);
  expect(before.terrain.cells.map(tile => tile.level)).toEqual([0, -1]);
  expect(before.showWater).toBe(true);
  expect(before.waterFaces).toHaveLength(1);
  expect(before.screen.scale).toBeLessThan(fittedScale);
  expect(before.selectedArtwork).toBeTruthy();
  expect(Object.values(before.assignments)).toEqual([before.selectedSet, before.selectedSet]);

  const inComposition = async <T>(read: () => Promise<T>) => {
    await ui.tab('Composition').click();
    const result = await read();
    await ui.tab('Texturing').click();
    return result;
  };
  await ui.tab('Texturing').click();
  await openAdvancedCorrections(page);
  await ui.summary.press('Enter');
  await expect(ui.disclosure).toHaveJSProperty('open', true);
  for (const name of labels) await expect(ui.overlay(name)).not.toBeChecked();
  await expect(ui.opacity).toHaveAttribute('min', '0');
  await expect(ui.opacity).toHaveAttribute('max', '100');
  await expect(ui.opacity).toHaveValue('100');
  expect(await inComposition(ui.frame)).toBe(normal);
  expect(await ui.frame()).toBe(texturingFrame);

  const soloFrames = new Set([normal]);
  for (const name of labels) {
    const overlay = ui.overlay(name);
    await overlay.check();
    const solo = await inComposition(ui.frame);
    expect(soloFrames.has(solo), `${name} should draw a distinct overlay`).toBe(false);
    soloFrames.add(solo);
    expect(await sceneState(page)).toEqual(before);
    await overlay.uncheck();
    expect(await inComposition(ui.frame)).toBe(normal);
  }

  await ui.opacity.press('Home');
  await expect(ui.opacity).toHaveValue('0');
  const noArtwork = await inComposition(ui.frame);
  expect(noArtwork).toBe(sharpClay);
  expect(noArtwork).not.toBe(normal);
  const [dryTop] = before.screen.anchors;
  const clayTop = await inComposition(() => ui.sample([dryTop]));
  await ui.overlay('Artwork boundaries').check();
  expect(await inComposition(() => ui.sample([dryTop])), 'the alpha edge should not ink the opaque tile interior').toEqual(clayTop);
  await ui.overlay('Artwork boundaries').uncheck();
  await ui.overlay('Clipping masks').check();
  expect(await inComposition(() => ui.sample([dryTop])), 'the mask should reveal allowed projection inside the tile even at 0%').not.toEqual(clayTop);
  await ui.overlay('Clipping masks').uncheck();
  for (const name of labels) await ui.overlay(name).check();
  const combined = await inComposition(ui.frame);
  expect(combined).not.toBe(noArtwork);
  for (const name of labels) {
    await ui.overlay(name).uncheck();
    expect(await inComposition(ui.frame), `${name} should still contribute with other overlays on at 0% opacity`).not.toBe(combined);
    for (const other of labels.filter(label => label !== name)) await expect(ui.overlay(other)).toBeChecked();
    await ui.overlay(name).check();
  }
  expect(await inComposition(ui.frame)).toBe(combined);
  const texturingCombined = await ui.frame();
  expect(texturingCombined).not.toBe(texturingFrame);
  expect(await sceneState(page)).toEqual(before);

  await ui.tab('Geometry').click();
  await expect(ui.summary).toBeHidden();
  expect(await ui.frame(), 'diagnostics should not paint in Geometry').toBe(geometryFrame);
  expect(await sceneState(page)).toEqual(before);
  await ui.tab('Texturing').click();
  expect(await ui.frame()).toBe(texturingCombined);
  await ui.reset.click();
  for (const name of labels) await expect(ui.overlay(name)).not.toBeChecked();
  await expect(ui.opacity).toHaveValue('100');
  expect(await ui.frame()).toBe(texturingFrame);
  expect(await inComposition(ui.frame)).toBe(normal);
  expect(await sceneState(page)).toEqual(before);
});

test('draws geometry and ownership on a flat hex junction without assigned artwork', async ({ page }) => {
  const ui = await openLab(page, 'hex');
  await ui.arrangement().selectOption('junction');
  await page.getByRole('checkbox', { name: 'Show geometry guides', exact: true }).uncheck();
  await ui.tab('Texturing').click();
  await openAdvancedCorrections(page);
  await ui.summary.click();
  const before = await sceneState(page);
  expect(before.topology).toBe('hex');
  expect(before.terrain.cells.map(cell => cell.level)).toEqual([0, 0, 0]);
  expect(before.assignments).toEqual({});
  const normal = await ui.frame();
  const clayTops = await ui.sample(before.screen.anchors);

  const geometry = ui.overlay('Geometry boundaries');
  const ownership = ui.overlay('Surface ownership');
  await geometry.check();
  const onlyGeometry = await ui.frame();
  expect(await ui.sample(before.screen.anchors)).toEqual(clayTops);
  await ownership.check();
  const both = await ui.frame();
  await geometry.uncheck();
  const onlyOwnership = await ui.frame();
  const ownedTops = await ui.sample(before.screen.anchors);
  expect(new Set(ownedTops.map(pixel => pixel.join(','))).size).toBe(3);
  for (const [index, color] of ownedTops.entries()) expect(color).not.toEqual(clayTops[index]);
  expect(new Set([normal, onlyGeometry, both, onlyOwnership]).size).toBe(4);
  expect(await sceneState(page)).toEqual(before);

  await ui.reset.click();
  expect(await ui.frame()).toBe(normal);
  expect(await sceneState(page)).toEqual(before);
});

test.describe('inspector with classic scrollbars', () => {
  for (const size of [{ width: 1440, height: 600 }, { width: 320, height: 760 }]) {
    test(`aligns lab tabs and panel content at ${size.width}px without horizontal scrolling`, async ({ page }) => {
      await page.setViewportSize(size);
      const ui = await openLab(page);
      // Give Chromium a measurable scrollbar on hosts that default to transient overlay scrollbars.
      await page.addStyleTag({ content: '.p-lab-inspector *::-webkit-scrollbar { width: 15px; }' });
      for (const mode of ['Geometry', 'Texturing', 'Composition']) {
        const tab = ui.tab(mode);
        await tab.click();
        await expect(tab.locator('svg')).toHaveAttribute('aria-hidden', 'true');
        const tabFit = await tab.evaluate((node, label) => {
          const icon = node.querySelector('svg')!.getBoundingClientRect();
          const caption = [...node.children].find(child => child.textContent === label)!;
          const range = document.createRange();
          range.selectNodeContents(caption);
          const text = range.getBoundingClientRect();
          const tab = node.getBoundingClientRect();
          const fits = (rect: DOMRect) => rect.width > 0 && rect.height > 0
            && rect.left >= tab.left && rect.right <= tab.right && rect.top >= tab.top && rect.bottom <= tab.bottom;
          return { iconFits: fits(icon), labelFits: fits(text), iconAboveLabel: icon.bottom <= text.top };
        }, mode);
        expect(tabFit, `${mode} tab content fits`).toEqual({ iconFits: true, labelFits: true, iconAboveLabel: true });
        if (mode === 'Texturing') {
          await openAdvancedCorrections(page);
          await ui.summary.click();
        }
        const panel = ui.inspector.getByRole('tabpanel', { name: mode, exact: true });
        const layout = await panel.evaluate(node => {
          if (!(node instanceof HTMLElement)) throw new Error('Expected the HTML inspector panel');
          const sidebar = node.closest('aside')!;
          const tabs = sidebar.querySelector('[role="tablist"]')!.getBoundingClientRect();
          const box = sidebar.getBoundingClientRect();
          const panelBox = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          const clientLeft = panelBox.left + node.clientLeft;
          const left = clientLeft + parseFloat(style.paddingLeft);
          const right = clientLeft + node.clientWidth - parseFloat(style.paddingRight);
          return {
            sidebarWidth: box.width,
            leftInset: left - box.left,
            rightInset: box.right - right,
            tabLeftOffset: tabs.left - left,
            tabRightOffset: tabs.right - right,
            pageOverflow: document.documentElement.scrollWidth - innerWidth,
            panelOverflow: node.scrollWidth - node.clientWidth,
            verticalOverflow: node.scrollHeight - node.clientHeight,
            scrollbarWidth: node.offsetWidth - node.clientWidth,
            contentOutOfBounds: [...node.children].filter(child => child.getClientRects().length > 0).some(child => {
              const rect = child.getBoundingClientRect();
              return rect.left < left - 1 || rect.right > right + 1;
            }),
          };
        });
        if (size.width > 680) expect(layout.sidebarWidth).toBe(320);
        expect(layout.leftInset, `${mode} left inset`).toBeGreaterThanOrEqual(16);
        expect(layout.rightInset, `${mode} right inset`).toBeGreaterThanOrEqual(16);
        expect(Math.abs(layout.tabLeftOffset), `${mode} tab left alignment`).toBeLessThanOrEqual(1);
        expect(Math.abs(layout.tabRightOffset), `${mode} tab right alignment`).toBeLessThanOrEqual(1);
        expect(layout.pageOverflow, `${mode} page overflow`).toBeLessThanOrEqual(0);
        expect(layout.panelOverflow, `${mode} panel overflow`).toBe(0);
        expect(layout.contentOutOfBounds, `${mode} content bounds`).toBe(false);
        const importer = panel.locator('.p-lab-file').filter({ hasText: 'Import PNGs' });
        if (mode === 'Geometry') {
          await expect(panel.getByRole('button', { name: 'Reset elevations', exact: true })).toBeVisible();
        }
        if (mode === 'Composition') {
          await expect(importer).toBeVisible();
          await expect(applyTerrainSetToAll(page)).toBeDisabled();
          const controls = [terrainSetSelect(page), ...terrainRoleNames.map(role => terrainRole(page, role).locator('..'))];
          const boxes = await Promise.all(controls.map(async control => {
            await expect(control).toBeVisible();
            return (await control.boundingBox())!;
          }));
          for (const box of boxes.slice(1)) {
            expect(box.x).toBeCloseTo(boxes[0].x, 0);
            expect(box.width).toBeCloseTo(boxes[0].width, 0);
          }
        } else {
          const action = mode === 'Texturing' ? importer : panel.getByRole('button', { name: 'Reset elevations', exact: true });
          const alignment = await action.evaluate(element => {
            const panel = element.closest('.p-lab-inspector-mode')!;
            const rect = element.getBoundingClientRect();
            const panelRect = panel.getBoundingClientRect();
            const style = getComputedStyle(panel);
            const left = panelRect.left + panel.clientLeft + parseFloat(style.paddingLeft);
            const right = left + panel.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            return { left: rect.left - left, right: rect.right - right, text: getComputedStyle(element).textAlign };
          });
          expect(Math.abs(alignment.left)).toBeLessThanOrEqual(1);
          expect(Math.abs(alignment.right)).toBeLessThanOrEqual(1);
          expect(alignment.text).toBe('center');
        }
        if (mode === 'Texturing') {
          expect(layout.verticalOverflow).toBeGreaterThan(0);
          expect(layout.scrollbarWidth).toBeGreaterThanOrEqual(15);
        }
      }
    });
  }
});
