import { expect, test } from '@playwright/test';
import { artworkOption, artworkReference, downloadGeometryReference, geometryImport, geometryPanel, geometrySnapshot, geometryTab,
  openAdvancedCorrections, openArtworkActions, openGeometryDisclosure, tintGeometryReference } from './geometry-test-helpers';

type Block = { id: string; cellId: string; fromTop: number; top: number; bottom: number };
type Point = { x: number; y: number };
type Snapshot = {
  construction: { preferred: number; foundationBottom: number; blocks: Block[] };
  terrain: { foundationBottom: number; cells: { level: number }[] };
  screen: { anchors: Point[]; tops: unknown[]; walls: unknown[]; scale: number };
  reframing: boolean;
  composition: { layerAssignments: Record<string, Record<number, string>>; assignments: Record<string, string>;
    entries: { name: string; id: string }[] };
  texturing: { registration: unknown; landmarks: unknown; reference: unknown };
};

for (const shape of ['square', 'hex'] as const) {
  test(`${shape} uses exact shared block dimensions and fixed-depth artwork in all three modes`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`./#/geometry-lab?shape=${shape}`);
    const tab = (name: string) => geometryTab(page, name);
    const height = page.getByRole('slider', { name: 'Block Height', exact: true });
    const canvas = page.getByRole('img', { name: 'Reference geometry' });
    const state = () => geometrySnapshot<Snapshot>(page);
    const place = async (index: number) => canvas.click({ position: (await state()).screen.anchors[index] });
    const settle = () => expect.poll(async () => (await state()).reframing).toBe(false);
    const pixels = async () => {
      await settle();
      await canvas.hover({ position: { x: 2, y: 2 } });
      return canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
    };
    const selectHeight = async (value: number) => {
      await tab('Geometry').click();
      if (value === 2.5) await height.press('End');
      else {
        await height.press('Home');
        for (let h = .5; h < value; h += .25) await height.press('ArrowRight');
      }
      await expect(height).toHaveValue(String(value));
      await settle();
    };
    const dimensions = (blocks: Block[]) => blocks.map(({ cellId, fromTop, bottom, top }) => [cellId, fromTop, bottom, top]);
    const layer = () => geometryPanel(page, 'Composition').getByRole('combobox', { name: 'Layer to paint', exact: true });
    await expect(height).toHaveValue('1');
    await place(0);
    await tab('Texturing').click();
    const exported = await downloadGeometryReference(page);
    const tinted = await tintGeometryReference(page, exported);
    await geometryImport(page, 'Texturing').setInputFiles({ name: 'first.png', mimeType: 'image/png', buffer: exported });
    await expect(artworkOption(page, 'Texturing', 'first.png', 'Ready')).toHaveAttribute('aria-selected', 'true');
    expect(await artworkReference(page)).toMatchObject({ topology: shape, referenceExtrusion: 2.5 });
    const registration = (await state()).texturing;

    await tab('Composition').click();
    await expect(layer()).toBeHidden();
    await geometryImport(page, 'Composition').setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: tinted });
    const first = artworkOption(page, 'Composition', 'first.png', 'Ready');
    const second = artworkOption(page, 'Composition', 'second.png', 'Ready');
    await expect(second).toBeVisible();
    await first.click();
    const { entries } = (await state()).composition;
    const a = entries.find(entry => entry.name === 'first.png')!.id;
    const b = entries.find(entry => entry.name === 'second.png')!.id;
    expect(a).not.toBe(b);
    await place(0);
    await canvas.hover({ position: { x: 2, y: 2 } });

    for (const value of [.5, 1, 2.5]) {
      await selectHeight(value);
      const { construction, screen } = await state();
      expect(Object.keys(construction).sort()).toEqual(['blocks', 'foundationBottom', 'preferred']);
      expect(construction.preferred).toBe(value);
      expect(construction.foundationBottom).toBe(-value);
      expect(dimensions(construction.blocks)).toEqual([['0,0', 0, -value, 0]]);
      const clay = await pixels();
      for (const mode of ['Texturing', 'Composition'] as const) {
        await tab(mode).click();
        const panel = geometryPanel(page, mode);
        await expect(panel.getByLabel('Import PNGs', { exact: true })).toBeVisible();
        await expect(panel.locator('input[type=file]')).toHaveCount(1);
        await expect(height).toBeHidden();
        expect(await pixels()).not.toBe(clay);
        const actual = await state();
        expect(actual.construction).toEqual(construction);
        expect(actual.terrain.foundationBottom).toBe(-value);
        expect(actual.screen).toEqual(screen);
        expect(actual.composition.assignments).toEqual({ '0,0': a });
        if (mode === 'Texturing') {
          expect(actual.texturing).toEqual(registration);
          await expect(artworkOption(page, mode, 'second.png', 'Ready')).toBeVisible();
        } else await expect(layer()).toBeHidden();
      }
    }

    await selectHeight(1);
    await page.getByRole('combobox', { name: 'Arrangement', exact: true }).selectOption('pair');
    await openGeometryDisclosure(page, 'Elevation');
    await place(1);
    await page.getByRole('slider', { name: 'Selected tile elevation', exact: true }).press('ArrowLeft');
    await settle();
    const stacked = await state();
    expect(stacked.construction.foundationBottom).toBe(-1.5);
    expect(stacked.terrain.foundationBottom).toBe(-1.5);
    expect(dimensions(stacked.construction.blocks)).toEqual([
      ['0,0', 1, -1.5, -1], ['0,0', 0, -1, 0], ['1,0', 0, -1.5, -.5],
    ]);
    await tab('Composition').click();
    await expect(layer()).toBeVisible();
    await expect(layer()).toHaveValue('0');
    await second.click();
    await place(1);
    await layer().selectOption('1');
    await place(0);
    const { construction, composition } = await state();
    expect(construction).toEqual(stacked.construction);
    expect(composition.assignments).toEqual({ '0,0': a, '1,0': b });
    expect(composition.layerAssignments).toEqual({ '0,0': { 0: a, 1: b }, '1,0': { 0: b } });
    await tab('Texturing').click();
    expect((await state()).construction).toEqual(stacked.construction);
    await openAdvancedCorrections(page);
    expect(await artworkReference(page)).toMatchObject({ topology: shape, referenceExtrusion: 2.5 });
    expect(await downloadGeometryReference(page)).toEqual(exported);
    await tab('Composition').click();
    await openArtworkActions(page);
    await geometryPanel(page, 'Composition').getByRole('button', { name: 'Shuffle artwork', exact: true }).click();
    const shuffled = (await state()).composition;
    expect(shuffled.assignments).not.toEqual(composition.assignments);
    expect(shuffled.layerAssignments['0,0'][1]).toBe(b);
  });
}
