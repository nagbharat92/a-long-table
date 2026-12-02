import { expect, test } from '@playwright/test';
import { artworkChoice, artworkLibrary, chooseTerrainArtwork, downloadGeometryReference, geometryImport, geometrySnapshot, openAdvancedCorrections,
  openGeometryDisclosure, terrainRole, type TerrainCompositionSnapshot, waitForFullGeometry } from './geometry-test-helpers';

type ScreenState = { screen: { anchors: { x: number; y: number }[] } };

test('marks only padded fragments and carries per-artwork settings into Composition', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab?shape=square');
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const toggle = (name: string) => page.getByRole('checkbox', { name, exact: true });
  const canvas = page.getByRole('img', { name: 'Reference geometry', exact: true });
  const place = async () => canvas.click({ position: (await geometrySnapshot<ScreenState>(page)).screen.anchors[0] });
  // Keep the authored edges visible so the bevel cannot cover the intentional padding gap.
  await openGeometryDisclosure(page, 'Bevel');
  for (const name of ['Bevel width', 'Bottom bevel width', 'Vertical bevel width']) {
    await page.getByRole('slider', { name, exact: true }).press('Home');
  }
  await place();
  await tab('Texturing').click();
  const source = await downloadGeometryReference(page);
  const inset = await page.evaluate(async data => {
    const art = await createImageBitmap(new Blob([Uint8Array.from(data)], { type: 'image/png' }));
    try {
      const fixture = document.createElement('canvas');
      fixture.width = art.width;
      fixture.height = art.height;
      const ctx = fixture.getContext('2d')!;
      ctx.drawImage(art, 6, 0);
      return fixture.toDataURL('image/png').split(',')[1];
    } finally { art.close(); }
  }, [...source]);

  await geometryImport(page, 'Texturing').setInputFiles({
    name: 'edge-test.png', mimeType: 'image/png', buffer: Buffer.from(inset, 'base64'),
  });
  const insetArtwork = artworkLibrary(page, 'Texturing').getByRole('button', { name: /^edge-test\.png (Ready|Needs review)$/ });
  await expect(insetArtwork).toHaveAttribute('aria-pressed', 'true');
  // Use the unwarped projection to expose the intentional gap in this fixture.
  await button('Existing projection').click();
  await button('Registered').click();
  await toggle('Show geometry guides').uncheck();
  const padding = toggle('Edge padding');
  const filled = toggle('Show filled regions');
  const distance = page.getByRole('slider', { name: 'Padding distance', exact: true });
  await expect(padding).toBeChecked();
  await expect(filled).not.toBeChecked();
  await expect(distance).toHaveAttribute('aria-valuetext', '12 reference pixels');
  const mint = async () => canvas.evaluate((node: HTMLCanvasElement) => {
    const readback = document.createElement('canvas');
    readback.width = node.width;
    readback.height = node.height;
    const ctx = readback.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(node, 0, 0);
    const data = ctx.getImageData(0, 0, node.width, node.height).data;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 69 && data[i + 1] === 244 && data[i + 2] === 162) count++;
    }
    return count;
  });
  expect(await mint()).toBe(0);
  await filled.check();
  expect(await mint()).toBeGreaterThan(100);
  await distance.press('Home');
  await expect(filled).toBeDisabled();
  await waitForFullGeometry(page);
  expect(await mint()).toBe(0);
  await distance.press('End');
  await waitForFullGeometry(page);
  expect(await mint()).toBeGreaterThan(100);
  await padding.uncheck();
  expect(await mint()).toBe(0);

  await tab('Composition').click();
  await geometryImport(page, 'Composition').setInputFiles({ name: 'library.png', mimeType: 'image/png', buffer: source });
  await artworkChoice(page, 'Composition', 'library.png', 'Ready').click();
  await chooseTerrainArtwork(page, { Top: 'library.png' });
  await place();
  await tab('Texturing').click();
  await openAdvancedCorrections(page);
  await expect(padding).toBeChecked();
  await distance.press('ArrowLeft');
  await filled.check();
  await tab('Composition').click();
  await tab('Texturing').click();
  await expect(distance).toHaveValue('11');
  await expect(filled).toBeChecked();
  await insetArtwork.click();
  await expect(padding).not.toBeChecked();
  await artworkChoice(page, 'Texturing', 'library.png', 'Ready').click();
  await expect(padding).toBeChecked();
  await expect(distance).toHaveValue('11');
  await expect(filled).toBeChecked();
});

test('prepares artwork below the 5% uncovered limit and keeps a larger gap in review', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#/geometry-lab?shape=square');
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  const place = async () => page.getByRole('img', { name: 'Reference geometry', exact: true }).click({
    position: (await geometrySnapshot<ScreenState>(page)).screen.anchors[0],
  });
  await place();
  await tab('Texturing').click();
  const reference = await downloadGeometryReference(page);
  const fixtures = await page.evaluate(async data => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(data)], { type: 'image/png' }));
    try {
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const alphaArea = (x: number, y: number, w: number, h: number) => {
        let alpha = 0;
        for (let row = y; row < y + h; row++) {
          for (let column = x; column < x + w; column++) alpha += pixels[(row * canvas.width + column) * 4 + 3] / 255;
        }
        return alpha;
      };
      const totalAlpha = alphaArea(0, 0, canvas.width, canvas.height);
      // Interior holes preserve the outline and remain clear of the front material transition.
      // The large hole still exceeds 5% after subtracting a 12-pixel band all around it.
      return [[430, 270, 150, 110], [360, 240, 300, 180]].map(([x, y, w, h]) => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0);
        ctx.clearRect(x, y, w, h);
        return { png: canvas.toDataURL('image/png').split(',')[1], gap: alphaArea(x, y, w, h) / totalAlpha,
          innerGap: alphaArea(x + 12, y + 12, w - 24, h - 24) / totalAlpha };
      });
    } finally { image.close(); }
  }, [...reference]);
  expect(fixtures[0].gap).toBeLessThan(.05);
  expect(fixtures[1].innerGap).toBeGreaterThan(.05);
  const names = ['small-gap.png', 'large-gap.png'];
  await geometryImport(page, 'Texturing').setInputFiles(fixtures.map(({ png }, i) => ({
    name: names[i], mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  })));
  const small = artworkChoice(page, 'Texturing', names[0], 'Ready');
  await expect(small).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Continuous mesh', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const large = artworkChoice(page, 'Texturing', names[1], 'Needs review');
  await expect(large).toHaveAccessibleDescription(/uncovered or translucent artwork coverage/i);
  await large.click();
  await expect(page.getByRole('button', { name: 'Existing projection', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await tab('Composition').click();
  const composition = async () => (await geometrySnapshot<{ composition: TerrainCompositionSnapshot }>(page)).composition;
  await expect(artworkChoice(page, 'Composition', names[1], 'Needs review')).toHaveAttribute('aria-pressed', 'true');
  await expect(terrainRole(page, 'Top').getByRole('option', { name: names[1], exact: true })).toHaveCount(0);
  await place();
  expect((await composition()).assignments).toEqual({});
  await chooseTerrainArtwork(page, { Top: names[0] });
  await place();
  const applied = await composition();
  expect(applied.assignments).toEqual({ '0,0': applied.selectedSet });
  expect(applied.layerAssignments).toEqual({ '0,0': { 0: applied.entries.find(entry => entry.name === names[0])!.id } });
});
