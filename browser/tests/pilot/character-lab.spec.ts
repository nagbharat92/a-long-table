import { expect, test } from '@playwright/test';

test('Character Lab uses one lineup per category, plays clips inline and switches colors in place', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const failures: string[] = [];
  page.on('pageerror', cause => failures.push(cause.message));
  await page.goto('/#/character-lab');
  await page.getByRole('group', { name: 'Asset types' }).getByRole('button', { name: 'Warrior' }).click();
  const category = page.getByRole('combobox', { name: 'Category' });
  await category.selectOption('Buildings');
  const buildings = page.getByRole('region', { name: 'Buildings previews' });
  const lineup = buildings.getByRole('group', { name: 'Asset lineup' });
  await expect(lineup.getByRole('button')).toHaveText(['Goblin House', 'Wood Tower', 'Castle', 'House', 'Tower']);
  await expect(page.getByRole('group', { name: 'Asset types' })).toBeHidden();
  await lineup.getByRole('button', { name: 'Wood Tower' }).click();
  await expect(lineup.getByRole('button', { name: 'Wood Tower' })).toBeFocused();
  const idle = buildings.getByRole('figure', { name: 'Wood Tower Idle preview' });
  const preview = idle.locator('img');
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(preview).toHaveAttribute('src', /blue/);
  const idleTile = buildings.getByRole('button', { name: 'Idle', exact: true });
  await expect(idleTile.locator('img')).toHaveAttribute('src', /blue/);
  const color = page.getByRole('combobox', { name: 'Color', exact: true });
  await color.focus();
  await color.selectOption('Red');
  await expect(color).toBeFocused();
  await expect(preview).toHaveAttribute('src', /red/);
  await expect(idleTile.locator('img')).toHaveAttribute('src', /red/);
  await expect(idleTile).toHaveCount(1);
  await expect(buildings.getByRole('button', { name: 'Destroyed' })).toBeVisible();
  const playback = page.getByRole('group', { name: 'Asset playback' });
  await expect(playback.getByText(/^Frame 1 \//)).toBeVisible();
  const start = await idleTile.locator('img').getAttribute('style');
  await playback.getByRole('button', { name: 'Next frame' }).click();
  await expect(playback.getByText(/^Frame 2 \//)).toBeVisible();
  await expect(idleTile.locator('img')).not.toHaveAttribute('style', start!);
  const steppedFrame = await idleTile.locator('img').getAttribute('style');
  await playback.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(playback.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(idleTile.locator('img')).not.toHaveAttribute('style', steppedFrame!);
  await category.selectOption('UI');
  const ui = page.getByRole('region', { name: 'UI previews' });
  await expect(ui.getByRole('group', { name: 'Asset lineup' }).getByRole('button'))
    .toHaveText(['Banners', 'Carved panels', 'Buttons', 'Icons', 'Pointers', 'Ribbons']);
  await ui.getByRole('button', { name: 'Icons', exact: true }).click();
  await expect(ui.getByRole('button', { name: /^Icon \d+/ })).toHaveCount(10);
  await page.getByRole('combobox', { name: 'State', exact: true }).selectOption('Pressed');
  await expect(ui.getByRole('figure').locator('img')).toHaveAttribute('src', /pressed/);
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(ui.getByRole('figure')).toHaveAttribute('data-background', 'light');
  await expect(playback.getByRole('button', { name: 'Pause', exact: true })).toBeHidden();
  await playback.getByRole('combobox', { name: 'Scale' }).selectOption('2');
  await expect(ui.getByRole('figure').locator('img')).toHaveAttribute('style', /scale\(2\)/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(category).toBeInViewport();
  await expect(ui.getByRole('button', { name: 'Banners', exact: true })).toBeInViewport({ ratio: 0.9 });
  const icons = ui.getByRole('button', { name: 'Icons', exact: true });
  await icons.scrollIntoViewIfNeeded();
  await expect(icons).toBeInViewport({ ratio: 0.9 });
  await expect.poll(() => ui.evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(390);
  await category.selectOption('Characters');
  await expect(page.getByRole('heading', { name: 'Warrior animations' })).toBeVisible();
  await category.selectOption('Buildings');
  await expect(idle).toBeVisible();
  await expect(color).toHaveValue('Red');
  expect(failures).toEqual([]);
});

test('Character Lab loads the real lineup, mixes Archer parts and leaves Gameplay unchanged', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/');
  await page.getByRole('link', { name: 'Character Lab - Pixel Frog', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Character Lab - Pixel Frog', exact: true })).toBeVisible();
  const source = page.getByRole('group', { name: 'Asset types' });
  await expect(source.getByRole('button')).toHaveCount(9);
  await expect(page.locator('.lab-sample')).toHaveCount(8);
  await expect(page.getByLabel('Character', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Animation', { exact: true })).toHaveCount(0);
  await source.getByRole('button', { name: 'Warrior', exact: true }).click();
  await expect(page.locator('.lab-sample')).toHaveCount(12);
  await source.getByRole('button', { name: 'Archer', exact: true }).click();
  const color = page.getByLabel('Faction color');
  const bow = page.getByLabel('Bow color');
  await color.selectOption('yellow');
  await bow.focus();
  await bow.selectOption('red');
  await expect(bow).toBeFocused();
  await page.getByRole('button', { name: 'Shoot Diagonal Down', exact: true }).click();
  await expect(page.locator('.lab-matrix')).not.toHaveAttribute('aria-busy', 'true');
  const read = () => page.evaluate(() => window.__pilot?.snapshot());
  expect(await read()).toMatchObject({ unit: 'archer', color: 'yellow', bow: 'red', animation: 'shoot-diagonal-down', count: 10 });
  const hero = page.locator('.lab-showcase canvas');
  const frame = () => hero.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  const mixed = await frame();
  const thumbnail = () => page.getByRole('button', { name: 'Shoot Diagonal Down', exact: true }).locator('canvas')
    .evaluate((node: HTMLCanvasElement) => node.toDataURL());
  const mixedThumbnail = await thumbnail();
  await bow.selectOption('blue');
  await expect(page.locator('.lab-matrix')).not.toHaveAttribute('aria-busy', 'true');
  await expect.poll(frame).not.toBe(mixed);
  expect(await thumbnail()).not.toBe(mixedThumbnail);
  const blueThumbnail = await thumbnail();
  await color.selectOption('purple');
  await expect(page.locator('.lab-matrix')).not.toHaveAttribute('aria-busy', 'true');
  expect(await thumbnail()).not.toBe(blueThumbnail);
  await page.getByRole('button', { name: 'Next frame' }).click();
  expect(await read()).toMatchObject({ frame: 1, playing: false });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Next frame' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await source.getByRole('button', { name: 'Rowboat' }).click();
  await expect(page.locator('.lab-sample')).toHaveText(['Idle', 'North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest']);
  await expect(read()).resolves.toMatchObject({ unit: 'boat', animation: 'idle', frame: 0, showCrew: true });
  await expect(page.locator('.lab-matrix')).not.toHaveAttribute('aria-busy', 'true');
  const idle = await frame();
  await page.getByRole('button', { name: 'Next frame' }).click();
  await expect(read()).resolves.toMatchObject({ animation: 'idle', frame: 1, playing: false });
  expect(await frame()).not.toBe(idle);
  await expect(page.getByLabel('Facing', { exact: true })).toBeHidden();
  const atlas = page.getByRole('link', { name: 'Download sprite sheet' });
  const assetUrl = await atlas.getAttribute('href');
  const dimensions = await page.evaluate(async url => {
    const image = new Image();
    image.src = url!;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    return [canvas.width, canvas.height, ctx.getImageData(0, 0, 1, 1).data[3]];
  }, assetUrl);
  expect(dimensions).toEqual([640, 256, 0]);
  await page.getByRole('button', { name: 'West', exact: true }).click();
  await expect(page.locator('.lab-matrix')).not.toHaveAttribute('aria-busy', 'true');
  expect(await read()).toMatchObject({ unit: 'boat', animation: 'west', frame: 0 });
  const stationary = await frame();
  await page.getByRole('button', { name: 'Next frame' }).click();
  expect(await read()).toMatchObject({ unit: 'boat', animation: 'west', frame: 1 });
  expect(await frame()).not.toBe(stationary);
  await page.goto('/#/gameplay');
  await expect(page.getByRole('img', { name: /Hex island with three sand beaches/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gather Wood' })).toHaveCount(0);
});

test('Small island animates by default and pauses on request', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/#/character-lab');
  await page.getByRole('combobox', { name: 'Category' }).selectOption('Gameplay tiles');
  await page.getByRole('button', { name: 'Small island', exact: true }).click();
  const canvas = page.getByRole('figure', { name: 'Small island preview' }).locator('canvas');
  const pixels = () => canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  const pause = page.getByRole('checkbox', { name: 'Pause waves' });
  await expect(pause).not.toBeChecked();
  await expect(page.getByText('Loading shore waves…')).toBeHidden();
  const initial = await pixels();
  await expect.poll(pixels).not.toBe(initial);
  await pause.check();
  const still = await pixels();
  await expect.poll(pixels).toBe(still);
});

test('grass, beach and water each offer three visibly distinct tile variants', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/character-lab');
  await page.getByRole('combobox', { name: 'Category' }).selectOption('Gameplay tiles');
  for (const [tile, labels] of [
    ['Grassy land', ['Open meadow', 'Brush patch', 'Tall grass']],
    ['Sand beach', ['Open landing', 'Pebble patch', 'Dune edge']],
    ['Water', ['Deep water', 'Shallows', 'Rocky shallows']],
  ] as const) {
    await page.getByRole('group', { name: 'Gameplay tiles' }).getByRole('button', { name: tile, exact: true }).click();
    await expect(page.getByText('Loading tile details…')).toBeHidden();
    await expect(page.getByText('Loading shore waves…')).toBeHidden();
    const variants = page.getByRole('group', { name: `${tile} variations` });
    await expect(variants.getByRole('button')).toHaveText([...labels]);
    const frames = new Set<string>();
    for (const label of labels) {
      const option = variants.getByRole('button', { name: label, exact: true });
      await option.click();
      await expect(option).toHaveAttribute('aria-pressed', 'true');
      frames.add(await page.getByRole('figure', { name: `${tile} preview` }).locator('canvas')
        .evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL()));
    }
    expect(frames.size).toBe(3);
  }
});

test('Gameplay tiles compare joined corners and the original staggered strips', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/character-lab');
  await page.getByRole('combobox', { name: 'Category' }).selectOption('Gameplay tiles');
  await expect(page.getByRole('group', { name: 'Gameplay tiles' }).getByRole('button'))
    .toHaveText(['Water', 'Sand beach', 'Grassy land', 'Mountain', 'Trees', 'Small island',
      'Pasture', 'Homestead', 'Woodlot', 'Watchtower', 'Warrior post']);
  await page.getByRole('button', { name: 'Mountain', exact: true }).click();
  await expect(page.getByRole('figure', { name: 'Mountain preview' })).toContainText('Height 1 above sea level');
  await page.getByRole('button', { name: 'Small island', exact: true }).click();
  const island = page.getByRole('figure', { name: 'Small island preview' });
  const pixels = () => island.locator('canvas').evaluate((node: HTMLCanvasElement) => node.toDataURL());
  const waves = page.getByRole('checkbox', { name: 'Shore waves' });
  const stagger = page.getByRole('checkbox', { name: 'Stagger waves' });
  const joins = page.getByRole('checkbox', { name: 'Join foam corners' });
  const pause = page.getByRole('checkbox', { name: 'Pause waves' });
  await expect(pause).toBeChecked();
  await waves.uncheck();
  const dry = await pixels();
  await expect(stagger).toBeDisabled();
  await waves.check();
  await expect.poll(pixels).not.toBe(dry);
  const wavy = await pixels();
  await pause.uncheck();
  await expect.poll(pixels).not.toBe(wavy);
  await pause.check();
  const pausedJoins = await pixels();
  await expect(stagger).toBeDisabled();
  await joins.uncheck();
  expect(await pixels()).not.toBe(pausedJoins);
  const strips = await pixels();
  await stagger.uncheck();
  expect(await pixels()).not.toBe(strips);
});

test('swaps just the rooftop occupant and inspects its catalog fields', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/character-lab');
  await page.getByRole('combobox', { name: 'Category' }).selectOption('Gameplay tiles');
  await page.getByRole('button', { name: 'Watchtower', exact: true }).click();
  const rooftop = page.getByRole('combobox', { name: 'Rooftop' });
  await expect(rooftop).toHaveValue('red-archer');
  await rooftop.selectOption('villager');
  await page.getByRole('button', { name: 'Inspect tile' }).click();
  const inspector = page.getByRole('article', { name: 'Inspect' });
  await inspector.getByRole('button', { name: 'Villager', exact: true }).click();
  await expect(inspector.getByRole('heading', { name: 'Villager' })).toBeVisible();
  await expect(inspector.locator('dd')).toHaveText(['group', 'villagers', '1', 'friendly', 'civilian', 'None']);
  await inspector.getByRole('button', { name: 'Close inspect card' }).click();
  await page.getByRole('button', { name: 'Reset occupants' }).click();
  await expect(rooftop).toHaveValue('red-archer');
});

test('Rowboat can mix characters and leave seats empty without changing the hull', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/character-lab');
  await page.getByRole('group', { name: 'Asset types' }).getByRole('button', { name: 'Rowboat' }).click();
  const hero = page.getByRole('figure', { name: 'Rowboat Idle preview' }).locator('canvas');
  const pixels = () => hero.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const snapshot = () => page.evaluate(() => window.__pilot?.snapshot());
  await expect(page.locator('.lab-matrix')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('checkbox', { name: 'Water ripples' })).toHaveCount(0);
  const pawns = await pixels();
  const bow = page.getByRole('combobox', { name: 'Bow', exact: true });
  const left = page.getByRole('combobox', { name: 'Stern left' });
  const right = page.getByRole('combobox', { name: 'Stern right' });
  await expect(snapshot()).resolves.toMatchObject({ crew: ['pawn', 'pawn', 'pawn'], showCrew: true });
  await bow.selectOption('warrior');
  await left.selectOption('archer');
  await right.selectOption('');
  await expect(snapshot()).resolves.toMatchObject({ crew: ['warrior', 'archer', ''], showCrew: true });
  const mixed = await pixels();
  expect(mixed).not.toBe(pawns);
  const show = page.getByRole('checkbox', { name: 'Show passengers' });
  await show.uncheck();
  await expect(bow).toBeDisabled();
  const hull = await pixels();
  expect(hull).not.toBe(mixed);
  await show.check();
  expect(await pixels()).toBe(mixed);
  await bow.selectOption('');
  await left.selectOption('');
  expect(await pixels()).toBe(hull);
});

test('tree tiles have their own variants without changing grassy land', async ({ page }) => {
  await page.goto('/#/character-lab');
  await page.getByRole('combobox', { name: 'Category' }).selectOption('Gameplay tiles');
  const tiles = page.getByRole('group', { name: 'Gameplay tiles' });
  await tiles.getByRole('button', { name: 'Trees', exact: true }).click();
  const variants = page.getByRole('group', { name: 'Tree tile variations' });
  await expect(variants.getByRole('button')).toHaveText(['Lone pine', 'Pine pair', 'Pine grove']);
  await expect(page.getByText('Loading trees…')).toBeHidden();
  const preview = page.getByRole('figure', { name: 'Trees preview' });
  const pixels = () => preview.locator('canvas').evaluate((node: HTMLCanvasElement) => node.toDataURL());
  const lone = await pixels();
  await variants.getByRole('button', { name: 'Pine grove' }).click();
  await expect(preview).toContainText('Pine grove');
  expect(await pixels()).not.toBe(lone);
  await tiles.getByRole('button', { name: 'Grassy land', exact: true }).click();
  await expect(variants).toBeHidden();
  await expect(page.getByRole('group', { name: 'Grassy land variations' }).getByRole('button'))
    .toHaveText(['Open meadow', 'Brush patch', 'Tall grass']);
});

test('person cards loop only the selected clip and only on hover', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/#/character-lab');
  await page.getByRole('button', { name: 'Card templates' }).click();
  const card = page.getByRole('article', { name: 'Pawn', exact: true });
  const frame = await card.boundingBox();
  const canvas = card.locator('canvas');
  const pixels = () => canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  await expect(card).not.toHaveAttribute('data-preview-clip', /.+/);
  await card.hover();
  await expect(card).toHaveAttribute('data-preview-clip', 'idle');
  await page.clock.runFor(2500);
  await expect(card).toHaveAttribute('data-preview-clip', 'idle');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('.lab-matrix')).not.toHaveAttribute('aria-busy', 'true');
  await page.getByRole('button', { name: 'Card templates' }).click();
  await expect(card).not.toHaveAttribute('data-preview-clip', /.+/);
  const actionRest = await pixels();
  await card.hover();
  await expect.poll(pixels).not.toBe(actionRest);
  await page.clock.runFor(2500);
  await expect(card).toHaveAttribute('data-preview-clip', 'run');
  expect(await card.boundingBox()).toEqual(frame);
  await page.mouse.move(1, 1);
  await expect(card).not.toHaveAttribute('data-preview-clip', /.+/);
  expect(await pixels()).toBe(actionRest);
  await page.clock.runFor(500);
  expect(await pixels()).toBe(actionRest);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await card.hover();
  await expect(card).not.toHaveAttribute('data-preview-clip', /.+/);
});

test('card templates reuse the frame and show the selected person’s artwork and palette', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/character-lab');
  await page.getByRole('button', { name: 'Card templates' }).click();
  await expect(page.getByRole('heading', { name: 'Card templates' })).toBeFocused();
  const cards = page.getByRole('region', { name: 'Card templates' });
  const sail = cards.getByRole('article', { name: 'Sail' });
  await expect(sail).toContainText('Move to reachable water beside a beach.');
  await expect(sail).toContainText('On arrival: you may land a party.');
  await expect(cards.getByRole('article', { name: 'Pawn' })).toBeVisible();
  const nameplates = () => cards.locator('article').evaluateAll(nodes => nodes.map(node => {
    const title = node.querySelector('h3')!;
    const cardRect = node.getBoundingClientRect();
    const titleRect = title.getBoundingClientRect();
    const style = getComputedStyle(title);
    return {
      x: titleRect.left - cardRect.left, y: titleRect.top - cardRect.top,
      width: titleRect.width, height: titleRect.height, alignment: style.textAlign,
      background: style.backgroundColor, backgroundImage: style.backgroundImage,
      color: style.color, ornament: getComputedStyle(title, '::before').clipPath,
    };
  }));
  const [sailName, personName] = await nameplates();
  expect(sailName).toEqual(personName);
  expect(sailName.alignment).toBe('center');
  expect(sailName).toMatchObject({
    background: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', color: 'rgb(255, 255, 255)',
  });
  expect(sailName.ornament).not.toBe('none');
  const cardFace = (name: string) => cards.getByRole('article', { name }).locator('canvas')
    .evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const boatArt = await cardFace('Sail');
  const assets = page.getByRole('group', { name: 'Asset types' });
  await assets.getByRole('button', { name: 'Archer', exact: true }).click();
  await expect(page.locator('.lab-matrix')).not.toHaveAttribute('aria-busy', 'true');
  const archer = cards.getByRole('article', { name: 'Archer' });
  await expect(archer).toHaveCSS('background-color', 'rgb(23, 28, 45)');
  await expect(archer).toHaveCSS('color', 'rgb(255, 255, 255)');
  const original = await cardFace('Archer');
  await page.getByLabel('Faction color').selectOption('red');
  await expect.poll(() => cardFace('Archer')).not.toBe(original);
  expect(await cardFace('Sail')).toBe(boatArt);
  await assets.getByRole('button', { name: 'Rowboat', exact: true }).click();
  await expect(archer).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await cards.evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(390);
  const [mobileSail, mobilePerson] = await nameplates();
  expect(mobileSail).toEqual(mobilePerson);
});
