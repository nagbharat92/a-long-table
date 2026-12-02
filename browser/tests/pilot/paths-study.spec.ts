import { expect, test } from '@playwright/test';
import { center, cliffHeight, descentForHeight, frontageLimits, frontages, pathsSites, project } from '../../src/paths-study/island';
import { depthSpan, paintOrder, signedArea, terrainForHeight } from '../../src/paths-study/mesh';

test('Paths adds and removes actual terrain faces without moving the openings or camera', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', error => errors.push(error));
  await page.goto('/#/paths');
  await expect(page).toHaveTitle('Paths');
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  await expect(page.locator('.pilot')).toHaveClass(/alt-ui/);
  await expect(panel).toHaveClass(/pixel-frame/);
  await expect(panel).toHaveCSS('background-color', 'rgb(24, 47, 51)');
  await panel.getByText('Preview settings', { exact: true }).click();
  await expect(panel.getByRole('group', { name: 'Frame study' })).toHaveCount(0);
  const island = page.getByRole('img', { name: /Small island with a .* descent/ });
  const height = page.getByRole('slider', { name: 'Cliff height' });
  const readGeometry = () => island.evaluate(svg => ({
    view: svg.getAttribute('viewBox'),
    shore: svg.querySelector('.paths-shore')!.getAttribute('points'),
    switchbacks: svg.getAttribute('data-switchbacks'),
    faces: [...svg.querySelectorAll<SVGPolygonElement>('.paths-descent-piece')].map(piece => ({
      kind: piece.dataset.piece,
      points: Array.from(piece.points, ({ x, y }) => ({ x, y })),
    })),
  }));
  await expect(height).toHaveValue('18');
  await expect(panel.locator('.field output')).toHaveText('18 wu');
  await expect(height).toHaveAccessibleDescription('The coastline stays fixed as the cliff rises.');
  await expect(page.getByRole('slider')).toHaveCount(1);
  const initial = await readGeometry();
  expect(initial.shore?.split(' ')).toHaveLength(27);
  await height.press('Home');
  await expect(height).toHaveValue('1');
  await expect(panel.locator('.field output')).toHaveText('1 wu');
  await expect(height).toHaveAttribute('aria-valuetext', '1 world unit');
  const low = await readGeometry();
  await height.fill('29');
  const highDiagonal = await readGeometry();
  expect(highDiagonal.faces.length - low.faces.length).toBe(6);
  expect(highDiagonal.switchbacks).toBe('0');
  await height.press('ArrowRight');
  await expect(height).toHaveValue('30');
  await expect(island).toHaveAccessibleName('Small island with a switchback descent');
  const folded = await readGeometry();
  expect(folded.switchbacks).toBe('1');
  expect(folded.faces.filter(face => face.kind === 'shelf')).not.toEqual(highDiagonal.faces.filter(face => face.kind === 'shelf'));
  await height.press('ArrowLeft');
  expect(await readGeometry()).toEqual(highDiagonal);
  await height.press('End');
  await expect(page).toHaveURL(/#\/paths\?height=40$/);
  const high = await readGeometry();
  expect(high.faces.length).toBeGreaterThan(folded.faces.length);
  for (const [geometry, value] of [[low, 1], [highDiagonal, 29], [folded, 30], [high, 40]] as const) {
    expect([geometry.view, geometry.shore]).toEqual([initial.view, initial.shore]);
    expect(geometry.faces.filter(face => face.kind === 'foot')).toEqual(initial.faces.filter(face => face.kind === 'foot'));
    const entry = (data: typeof initial) => data.faces.filter(face => face.kind === 'entry').flatMap(face => face.points);
    entry(geometry).forEach(({ x, y }, i) => {
      expect(x).toBe(entry(initial)[i].x);
      expect(y + value * 0.88).toBeCloseTo(entry(initial)[i].y + 18 * 0.88, 1);
    });
  }
  await page.reload();
  await expect(height).toHaveValue('40');
  expect(await readGeometry()).toEqual(high);
  expect(errors).toEqual([]);
});

test('Changing the cliff edge keeps the same height and the long edge snaps later in both directions', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', error => errors.push(error));
  await page.goto('/#/paths?height=30');
  const edge = page.getByRole('combobox', { name: 'Cliff edge' });
  const height = page.getByRole('slider', { name: 'Cliff height' });
  const island = page.getByRole('img', { name: /island with a .* descent/ });
  await expect(edge).toHaveValue('short');
  await expect(island).toHaveAttribute('data-switchbacks', '1');
  await edge.focus();
  await expect(edge).toBeFocused();
  await edge.selectOption('long');
  await expect(edge).toHaveValue('long');
  await expect(height).toHaveValue('30');
  await expect(island).toHaveAttribute('data-switchbacks', '0');
  await height.fill('37');
  await expect(island).toHaveAccessibleName('Long-edge island with a single cliffside descent');
  const diagonal = await island.innerHTML();
  await height.press('ArrowRight');
  await expect(height).toHaveValue('38');
  await expect(island).toHaveAttribute('data-switchbacks', '1');
  await page.reload();
  await expect(edge).toHaveValue('long');
  await expect(height).toHaveValue('38');
  await expect(island).toHaveAttribute('data-switchbacks', '1');
  await height.press('ArrowLeft');
  await expect(island).toHaveAttribute('data-switchbacks', '0');
  expect(await island.innerHTML()).toBe(diagonal);
  expect(errors).toEqual([]);
});

for (const [frontage, label] of frontages) {
  test(`${label}: runs gain length without reshaping the fixed shelf, then add a level hairpin`, () => {
    checkRunGrowth(frontage);
  });
  test(`${label}: all slider heights have connected, non-overlapping plan faces inside the shoreline`, () => {
    checkMesh(frontage);
  });
}

function checkRunGrowth(frontage: typeof frontages[number][0]) {
  const reference = descentForHeight(18, frontage).pieces;
  const site = pathsSites[frontage];
  const turnAt = frontage === 'short' ? 30 : 38;
  expect(site.above.limit).toBe(frontage === 'short' ? 'end' : 'corner');
  expect(site.below.limit).toBe('end');
  expect(site.maxRun * frontageLimits.grade).toBeGreaterThanOrEqual(turnAt - 1);
  expect(site.maxRun * frontageLimits.grade).toBeLessThan(turnAt);
  const planOnly = (stations: typeof reference[number]['stations']) => stations.map(({ inner, outer }) => ({ inner, outer }));
  let previousLength = 0;
  for (let height = cliffHeight.min; height <= cliffHeight.max; height++) {
    const { switchback, pieces } = descentForHeight(height, frontage);
    const [entry, traverse, shelf, wedge, foot] = pieces;
    expect(entry).toEqual(reference[0]);
    expect(foot).toEqual(reference[4]);
    expect(switchback).toBe(height >= turnAt);
    if (!switchback) expect(planOnly(shelf.stations)).toEqual(planOnly(reference[2].stations));
    const level = shelf.stations[0].level;
    expect(shelf.stations.every(station => station.level === level)).toBe(true);
    expect(traverse.stations.at(-1)!.level).toBe(level);
    expect(wedge.stations[0].level).toBe(level);
    const length = [traverse, wedge].reduce((sum, { stations }) => sum + stations.slice(1).reduce((run, station, i) => {
      const [x, y] = center(stations[i]);
      const [u, v] = center(station);
      expect(station.level).toBeLessThan(stations[i].level);
      const span = Math.hypot(u - x, v - y);
      expect(height * (stations[i].level - station.level) / span).toBeLessThanOrEqual(frontageLimits.grade);
      return run + span;
    }, 0), 0);
    expect(length).toBeGreaterThan(previousLength);
    previousLength = length;
    expect(project(center(traverse.stations[0])).x).toBeGreaterThan(project(center(traverse.stations.at(-1)!)).x);
    expect(project(center(wedge.stations.at(-1)!)).x > project(center(wedge.stations[0])).x).toBe(switchback);
  }
}

function checkMesh(frontage: typeof frontages[number][0]) {
  const shore = pathsSites[frontage].rim.map(project);
  const epsilon = 1e-7;
  for (let height = cliffHeight.min; height <= cliffHeight.max; height++) {
    const { tops, walls } = terrainForHeight(height, frontage);
    const faces = [...tops, ...walls];
    expect(paintOrder(faces)).toHaveLength(faces.length);
    for (const { vertices } of tops) expect(signedArea(vertices)).toBeGreaterThan(epsilon);
    const xs = [...new Set([...tops.flatMap(face => face.vertices), ...shore].map(({ x }) => x))].sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) {
      if (xs[i] - xs[i - 1] < epsilon) continue;
      // On each open strip the polygon edges are linear. Check both ends of the strip.
      for (const fraction of [1e-6, 1 - 1e-6]) {
        const x = xs[i - 1] + fraction * (xs[i] - xs[i - 1]);
        const spans = tops.map(({ kind, vertices }) => ({ kind, span: depthSpan(vertices, x) }))
          .filter(({ span }) => Number.isFinite(span[0])).sort((a, b) => a.span[0] - b.span[0]);
        const [back, front] = depthSpan(shore, x);
        for (let j = 0; j < spans.length; j++) {
          const { kind, span: [near, far] } = spans[j];
          const desc = `${height} wu, x=${x}, ${kind}, spans=${JSON.stringify(spans)}`;
          expect(near, desc).toBeGreaterThanOrEqual(back - epsilon);
          expect(far, desc).toBeLessThanOrEqual(front + epsilon);
          if (j) expect(near, desc).toBeGreaterThanOrEqual(spans[j - 1].span[1] - epsilon);
        }
      }
    }

    const route = tops.filter(face => face.kind !== 'cap');
    const joins = route.map(({ vertices }) => new Set(vertices.map((a, i) => {
      const b = vertices[(i + 1) % vertices.length];
      return [a, b].map(({ x, y, level }) => `${x.toFixed(7)},${y.toFixed(7)},${level.toFixed(7)}`).sort().join(':');
    })));
    const reached = new Set([0]);
    for (const i of reached) {
      joins.forEach((edges, j) => { if ([...edges].some(edge => joins[i].has(edge))) reached.add(j); });
    }
    expect(reached.size, `${height} wu`).toBe(route.length);
    expect(walls.some(wall => wall.kind === 'cliff' && wall.vertices[2].level > 0)).toBe(true);
  }
}
