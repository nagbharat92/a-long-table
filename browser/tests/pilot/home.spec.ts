import { expect, test } from '@playwright/test';

test('Home organizes the demo library by version without changing the shared routes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'home');
  await expect(page.getByRole('heading', { name: 'a long table', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Play', exact: true })).toHaveAttribute('href', '#/play?seed=42');
  const directory = page.getByRole('navigation', { name: 'Explorers', exact: true });
  await expect(directory.getByRole('heading', { level: 2 })).toHaveText(['V5', 'V4', 'V3', 'V2', 'V1', 'Shared']);
  for (const [title, route] of [
    ['Character Explorer', 'character'], ['Foliage Explorer', 'foliage'],
    ['Navigation Explorer', 'navigation'],
  ]) {
    await expect(directory.getByRole('link', { name: title, exact: true })).toHaveAttribute('href', `#/${route}`);
  }
  await expect(directory.getByRole('region', { name: 'V1', exact: true }).getByRole('link', { name: 'Original Island' })).toHaveAttribute('href', '#/island?version=v1&seed=902479&paused=1');
  const v3 = directory.getByRole('region', { name: 'V3', exact: true });
  await expect(v3.getByRole('link')).toHaveCount(2);
  await expect(v3.getByRole('link', { name: 'Wrapping Banks', exact: true })).toHaveAttribute('href', './studies/wrapping-banks/index.html');
  const v5 = directory.getByRole('region', { name: 'V5', exact: true });
  await expect(v5.getByRole('link')).toHaveCount(3);
  for (const [title, route] of [
    ['Geometry Lab', 'geometry-lab'], ['Surface Lab', 'surface-lab'], ['Gameplay: Island Tiles', 'gameplay-tiles'],
  ]) {
    await expect(v5.getByRole('link', { name: title, exact: true })).toHaveAttribute('href', `#/${route}`);
    await expect(directory.getByRole('link', { name: title, exact: true })).toHaveCount(1);
  }
  await expect(directory.getByRole('region', { name: 'Shared', exact: true }).getByRole('link', { name: 'Gameplay', exact: true })).toHaveAttribute('href', '#/gameplay');
  await expect(directory.getByRole('link', { name: 'Trees', exact: true })).toHaveCount(0);
  await expect(directory.getByRole('link', { name: 'Play', exact: true })).toHaveClass('p-home-card');
  await expect(directory.getByRole('link', { name: 'Landform study', exact: true })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Demo sections' }).getByRole('link')).toHaveCount(6);
  await expect(page.getByText('Explore the demos', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/demos and studies/)).toHaveCount(0);
  await expect(page.locator('.p-home-footer')).toHaveCount(0);
  await expect(page.getByText('Preview settings', { exact: true })).toBeHidden();
  await expect(page.getByText(/Local studies open in a new tab/)).toHaveCount(0);
  const cardsWithoutThumbnails = page.locator('.p-home-card:not(:has(img))');
  await expect(cardsWithoutThumbnails).toHaveCount(2);
  await expect(cardsWithoutThumbnails.first()).toHaveAccessibleName('Art Lab');
  await expect(cardsWithoutThumbnails.last()).toHaveAccessibleName('World Art Lab');
  await expect(page.locator('.p-stage canvas')).toHaveCount(0);
  for (const image of await page.locator('.p-home-card img').all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(node => node instanceof HTMLImageElement && node.complete && node.naturalWidth > 0)).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('World Art Lab previews all nine grass variants separately from Art Lab', async ({ page }) => {
  await page.goto('/#/');
  await page.getByRole('link', { name: 'World Art Lab', exact: true }).click();
  await expect(page).toHaveURL(/#\/world-art-lab$/);
  await expect(page).toHaveTitle('World Art Lab');
  const preview = page.getByRole('region', { name: 'Assembly preview', exact: true });
  const variants = page.getByRole('group', { name: 'Grass variants', exact: true });
  const tiles = variants.getByRole('button');
  const image = preview.getByRole('img', { name: /^Grass / });
  const footprint = preview.getByRole('img', { name: 'Walkable top, six joining edges, and foot anchor' });
  const showFootprint = page.getByRole('checkbox', { name: 'Show tile footprint' });
  await expect(showFootprint).not.toBeChecked();
  await expect(footprint).toBeHidden();
  await showFootprint.press('Space');
  await expect(showFootprint).toBeChecked();
  await expect(footprint).toBeVisible();
  await expect(footprint.locator('circle')).toHaveCount(6);
  const corners = await footprint.locator('polygon').getAttribute('points');
  await showFootprint.press('Space');
  await expect(footprint).toBeHidden();
  await showFootprint.press('Space');
  await expect(footprint).toBeVisible();
  await expect(tiles).toHaveCount(9);
  await expect(tiles.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(image).toHaveAccessibleName('Grass 01');
  for (const [index, tile] of (await tiles.all()).entries()) {
    const label = `Grass ${String(index + 1).padStart(2, '0')}`;
    await tile.press('Enter');
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    await expect(variants.locator('button[aria-pressed="true"]')).toHaveCount(1);
    await expect(image).toHaveAccessibleName(label);
    await expect(image).toHaveAttribute('src', (await tile.locator('img').getAttribute('src'))!);
    await expect.poll(() => image.evaluate(node => node instanceof HTMLImageElement && node.naturalWidth)).toBe(480);
    await expect(footprint.locator('polygon')).toHaveAttribute('points', corners!);
  }
  const categories = page.getByRole('group', { name: 'Asset categories', exact: true });
  await categories.getByRole('button', { name: 'Characters', exact: true }).press('Enter');
  await expect(variants).toBeHidden();
  const villagerTile = page.getByRole('group', { name: 'Character variants', exact: true }).getByRole('button', { name: 'Villager', exact: true });
  await expect(villagerTile).toHaveAttribute('aria-pressed', 'true');
  const villager = preview.getByRole('img', { name: 'Villager', exact: true });
  await expect(villager).toBeVisible();
  await expect(preview.getByRole('img', { name: 'Grass 09', exact: true })).toBeVisible();
  const feetBefore = await villager.boundingBox();
  const slab = await preview.getByRole('img', { name: 'Grass 09', exact: true }).boundingBox();
  const projectedRatio = (feetBefore!.height * 1399 / 1415) / (slab!.width * 445 / 480);
  expect(projectedRatio).toBeGreaterThan(0.75);
  expect(projectedRatio).toBeLessThan(0.80);
  await page.getByRole('button', { name: 'Random grass tile', exact: true }).click();
  await expect(preview.getByRole('img', { name: 'Grass 09', exact: true })).toHaveCount(0);
  const newGrass = await preview.getByRole('img', { name: /^Grass / }).getAttribute('alt');
  await expect(villager).toBeVisible();
  expect(await villager.boundingBox()).toEqual(feetBefore);
  await categories.getByRole('button', { name: 'Terrain', exact: true }).click();
  await expect(variants.getByRole('button', { name: newGrass!, exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(villager).toBeHidden();
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Art Lab', exact: true })).toHaveAttribute('href', '#/art-lab');
});

test('World Art Lab separates bare forest floors from finished woodland presets', async ({ page }) => {
  await page.goto('/#/world-art-lab');
  const categories = page.getByRole('group', { name: 'Asset categories', exact: true });
  await expect(categories.getByRole('button')).toHaveText(['Terrain', 'Characters', 'Forest']);
  const family = page.getByRole('group', { name: 'Terrain family' });
  await family.getByRole('button', { name: 'Forest floor', exact: true }).click();
  const floors = page.getByRole('group', { name: 'Forest floor variants' });
  await expect(floors.getByRole('button')).toHaveCount(9);
  await floors.getByRole('button', { name: 'Forest 09', exact: true }).press('Enter');
  const assembly = page.getByRole('region', { name: 'Assembly preview' });
  await expect(assembly.getByRole('img', { name: 'Forest 09', exact: true })).toBeVisible();
  await expect(assembly.locator('canvas:visible')).toHaveCount(0);

  await categories.getByRole('button', { name: 'Forest', exact: true }).click();
  const preview = page.getByRole('region', { name: 'Forest preview' });
  const artworks = new Set<string>();
  for (const density of ['Sparse', 'Medium', 'Dense']) {
    const buttons = page.getByRole('group', { name: `${density} woodland`, exact: true }).getByRole('button');
    await expect(buttons).toHaveCount(3);
    for (const button of await buttons.all()) {
      await button.press('Enter');
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.forest-gallery button[aria-pressed="true"]')).toHaveCount(1);
      const name = await button.innerText();
      const scene = preview.getByRole('img', { name: `${density} woodland: ${name}`, exact: true });
      await expect(scene).toBeVisible();
      artworks.add(await scene.evaluate(node => (node as HTMLCanvasElement).toDataURL()));
    }
  }
  expect(artworks.size).toBe(9);
  await expect(page.getByRole('button', { name: /add tree|remove tree|save preset/i })).toHaveCount(0);
  const cluster = page.getByRole('button', { name: 'Forest cluster', exact: true });
  const regenerate = page.getByRole('button', { name: 'Regenerate cluster', exact: true });
  await expect(regenerate).toBeHidden();
  await cluster.press('Enter');
  await expect(cluster).toHaveAttribute('aria-pressed', 'true');
  const clusterArt = preview.getByRole('img', { name: 'Six-tile forest cluster', exact: true });
  await expect(clusterArt).toBeVisible();
  const before = await clusterArt.evaluate(node => (node as HTMLCanvasElement).toDataURL());
  const bounds = await clusterArt.boundingBox();
  await regenerate.press('Enter');
  expect(await clusterArt.evaluate(node => (node as HTMLCanvasElement).toDataURL())).not.toBe(before);
  expect(await clusterArt.boundingBox()).toEqual(bounds);
  await page.getByRole('button', { name: 'Solitary pine', exact: true }).click();
  await expect(cluster).toHaveAttribute('aria-pressed', 'false');
  await expect(regenerate).toBeHidden();
  await expect(preview.getByRole('img', { name: 'Sparse woodland: Solitary pine' })).toBeVisible();
  await categories.getByRole('button', { name: 'Terrain', exact: true }).click();
  await expect(floors.getByRole('button', { name: 'Forest 09', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('World Art Lab compares sprite shadows without moving the figure', async ({ page }) => {
  await page.goto('/#/world-art-lab');
  const modes = page.getByRole('group', { name: 'Shadows', exact: true });
  await expect(modes).toBeHidden();
  await page.getByRole('button', { name: 'Characters', exact: true }).click();
  const figure = page.getByRole('region', { name: 'Assembly preview' }).getByRole('img', { name: 'Villager', exact: true });
  await figure.evaluate(image => (image as HTMLImageElement).decode());
  const placement = await figure.boundingBox();
  const shadow = page.locator('.world-sprite-shadow');
  const coverage = () => shadow.evaluate(element => {
    const canvas = element as HTMLCanvasElement;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    const alpha = (x: number, y: number) => pixels[(y * canvas.width + x) * 4 + 3];
    return {
      count: pixels.reduce((sum, value, index) => sum + Number(index % 4 === 3 && value > 4), 0),
      contacts: [alpha(214, 154), alpha(278, 138)],
      slabFace: alpha(240, 278),
    };
  });
  await expect(modes.getByRole('button', { name: 'Contact + cast', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(shadow).toBeVisible();
  await modes.getByRole('button', { name: 'Contact', exact: true }).press('Enter');
  const contact = await coverage();
  expect(contact.count).toBeGreaterThan(3000);
  expect(contact.contacts.every(alpha => alpha >= 125)).toBe(true);
  expect(contact.slabFace).toBe(0);
  await modes.getByRole('button', { name: 'Contact + cast', exact: true }).click();
  const cast = await coverage();
  expect(cast.count).toBeGreaterThan(contact.count + 100);
  expect(cast.slabFace).toBe(0);
  await modes.getByRole('button', { name: 'Off', exact: true }).click();
  await expect(shadow).toBeHidden();
  expect(await figure.boundingBox()).toEqual(placement);
  await modes.getByRole('button', { name: 'Contact + cast', exact: true }).click();
  await page.getByRole('button', { name: 'Random grass tile', exact: true }).click();
  const afterSwap = await coverage();
  expect(afterSwap.count).toBeGreaterThan(contact.count + 100);
  expect(afterSwap.slabFace).toBe(0);
  expect(await figure.boundingBox()).toEqual(placement);
});

test('Art Lab shows Villager idle in three contexts and scales only the tile sprite', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 768 });
  await page.goto('/#/');
  await page.getByRole('link', { name: 'Art Lab', exact: true }).click();
  await expect(page).toHaveURL(/#\/art-lab$/);
  await expect(page).toHaveTitle('Art Lab');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByRole('heading', { name: 'Art Lab', exact: true })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Study controls' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Character', exact: true }).getByRole('button', { name: 'Villager' }))
    .toHaveAttribute('aria-pressed', 'true');
  const states = page.getByRole('group', { name: 'State', exact: true });
  const idleTile = states.getByRole('button', { name: 'Idle', exact: true });
  await expect(states.getByRole('button')).toHaveText(['Idle', 'Walk', 'Alert', 'Chop', 'Foraging', 'Gather meat', 'Gather wool', 'Mining']);
  await expect(page.getByRole('complementary', { name: 'Development updates' })).toBeHidden();
  const walkTile = states.getByRole('button', { name: 'Walk', exact: true });
  await expect(idleTile).toHaveAttribute('aria-pressed', 'true');
  await expect(walkTile).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('combobox', { name: 'State', exact: true })).toHaveCount(0);
  const hero = page.getByRole('img', { name: 'Villager idle preview' });
  const tile = page.getByRole('img', { name: 'Villager on a grass tile' });
  const card = page.getByRole('article', { name: 'Villager', exact: true }).locator('canvas');
  const pixels = (selector: typeof hero) => selector.evaluate(canvas => (canvas as HTMLCanvasElement).toDataURL());
  await expect(hero).toBeVisible();
  await expect(card).toBeVisible();
  await expect(tile).toBeVisible();
  const cardBox = (await card.boundingBox())!;
  const tileBox = (await tile.boundingBox())!;
  expect(tileBox.x).toBeGreaterThan(cardBox.x + cardBox.width);
  await expect(card).toBeInViewport({ ratio: 1 });
  await expect(tile).toBeInViewport({ ratio: 1 });
  const snapshot = () => page.evaluate(() => window.__pilot?.snapshot());
  expect(await snapshot()).toMatchObject({
    tileSize: 1.5, tileCount: 1, tilePoses: [0], paused: true, cycleMs: 600, frameDurations: [100, 100, 100, 100, 100, 100],
    pose: 0, standingHeightWorld: 59 * 0.013,
  });
  const unchanged = [await pixels(hero), await pixels(card)];
  const tileAtDefault = await pixels(tile);
  const size = page.getByRole('combobox', { name: 'Tile sprite size' });
  await expect(size).toHaveValue('1.5');
  await size.selectOption('0.5');
  expect(await snapshot()).toMatchObject({ tileSize: 0.5 });
  expect(await pixels(tile)).not.toBe(tileAtDefault);
  expect([await pixels(hero), await pixels(card)]).toEqual(unchanged);
  await size.selectOption('1.5');
  expect(await pixels(tile)).toBe(tileAtDefault);
  const count = page.getByRole('combobox', { name: 'Characters on tile' });
  await count.selectOption('2');
  expect(await snapshot()).toMatchObject({ tileCount: 2, tilePoses: [0, 0] });
  const tilePair = await pixels(page.getByRole('img', { name: '2 instances of Villager on a grass tile' }));
  expect(tilePair).not.toBe(tileAtDefault);
  await count.selectOption('3');
  expect(await snapshot()).toMatchObject({ tileCount: 3, tilePoses: [0, 0, 0] });
  expect(await pixels(page.getByRole('img', { name: '3 instances of Villager on a grass tile' }))).not.toBe(tilePair);
  expect([await pixels(hero), await pixels(card)]).toEqual(unchanged);
  await page.getByRole('button', { name: 'Pause idle' }).click();
  await expect.poll(async () => new Set((await snapshot() as { tilePoses: number[] }).tilePoses).size).toBe(3);
  await page.getByRole('button', { name: 'Pause idle' }).click();
  await walkTile.press('Enter');
  const walk = page.getByRole('img', { name: 'Villager walk preview' });
  await expect(walk).toBeVisible();
  await expect(walkTile).toHaveAttribute('aria-pressed', 'true');
  await expect(walkTile).toBeFocused();
  await expect(idleTile).toHaveAttribute('aria-pressed', 'false');
  expect(await snapshot()).toMatchObject({ state: 'walk', tileCount: 3, tileSize: 1.5, paused: true, pose: 1, frameDurations: Array(8).fill(75) });
  expect(await pixels(walk)).not.toBe(unchanged[0]);
  const walkPixels = await pixels(walk);
  await page.getByRole('button', { name: 'Overlay Idle', exact: true }).click();
  expect(await pixels(walk)).not.toBe(walkPixels);
  await states.getByRole('button', { name: 'Foraging', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Villager foraging preview' })).toBeVisible();
  expect(await snapshot()).toMatchObject({ state: 'foraging', tileCount: 3, tileSize: 1.5, paused: true, pose: 0, cycleMs: 1000 });
  await idleTile.click();
  await expect(hero).toBeVisible();
  await expect(page.getByRole('button', { name: 'Overlay Idle', exact: true })).toBeHidden();
  expect(await pixels(hero)).toBe(unchanged[0]);
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Character Lab - Pixel Frog', exact: true }))
    .toHaveAttribute('href', '#/character-lab');
});

test('old gallery bookmarks open the corresponding demo or variant immediately', async ({ page }) => {
  await page.goto('/#/demo?id=opposing-cliffs');
  await expect(page).toHaveURL(/\/studies\/benches\/index\.html#\/benches\?benchLayout=opposing$/);
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await page.goto('/#/demo?id=play');
  await expect(page).toHaveURL(/#\/play\?seed=42$/);
  await expect(page.locator('.p-stage canvas')).toBeVisible();
});

test('missing demo pages recover to Home', async ({ page }) => {
  await page.goto('/#/demo?id=unknown');
  await expect(page.getByRole('alert')).toContainText('That demo is not available here.');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'a long table', exact: true })).toBeVisible();
});

test('Home uses a responsive scrolling gallery with Play as a normal card', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 960 }, { width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/#/');
    await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
    await page.locator('.p-stage').evaluate(node => { node.scrollTop = 0; });
    const newest = page.getByRole('link', { name: 'Base Shapes V4', exact: true });
    await expect(newest).toBeInViewport();
    await expect(page.locator('.p-panel')).toBeHidden();
    await page.locator('.p-stage').evaluate(node => { node.scrollTop = node.scrollHeight; });
    await expect(newest).not.toBeInViewport();
    await expect(page.getByRole('link', { name: 'UI Explorer', exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('the Play demo card opens gameplay and returns to the gallery', async ({ page }) => {
  await page.goto('/#/');
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'play');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.p-stage canvas')).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'home');
  await expect(page.getByRole('heading', { name: 'V3', exact: true })).toBeVisible();
});

test('the explorer entry path returns Home without global experience tabs', async ({ page }) => {
  await page.goto('/#/');
  await page.getByRole('navigation', { name: 'Explorers', exact: true }).getByRole('link', { name: /Character Explorer/ }).click();
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'character');
  await expect(page.getByRole('navigation', { name: 'Project', exact: true })).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'home');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
});

test('unknown explorers show a recoverable error rather than silently opening Play', async ({ page }) => {
  await page.goto('/#/missing');
  await expect(page.getByRole('alert')).toContainText('That explorer does not exist');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.locator('.pilot')).toHaveAttribute('data-route', 'home');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
});

test('UI Explorer uses the real shared controls, with functional scene toggles and sample data', async ({ page }) => {
  await page.goto('/#/ui');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await page.getByRole('button', { name: 'Levels', exact: true }).click();
  await page.getByRole('button', { name: 'Paused', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Levels', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const count = page.getByRole('slider', { name: 'Sample count', exact: true });
  await count.fill('12');
  await expect(page.getByText('Sample berries 12', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Foundations', exact: true }).click();
  await expect(page.getByText('--game-active', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Layout', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Composition', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Controls', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Paused', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const before = await page.evaluate(() => window.__pilot!.snapshot() as { seed: number });
  await page.getByRole('button', { name: 'Generate island', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__pilot!.snapshot() as { seed: number })).not.toEqual(before);
});
