import { HEX_WIDTH, HEX_ROW_HEIGHT, type Terrain } from '../components/hex-tile';
import { drawWaterFoamEdge, foamPhase, loadWaterFoam, type WaterFoam } from '../components/water-foam';
import { loadMountainRocks } from '../components/mountain-rocks';
import { createCharacterArt, loadCatalog } from '../components/characters';
import { boatRiderScale } from '../components/rowboat';
import { loadTileProps, tilePropVariants } from '../components/tile-props';
import { drawIslandShore } from '../components/shore-joins';
import { drawShallowWater, drawTerrainTile, drawTerrainTileDetails, hexTileGeometry, HEX_TILE_TYPES, joinShoreEdges,
  loadTreeTileArt, mountainRockVariant, terrainTileVariants, treeTileVariants, type TreeTileVariantId } from '../components/terrain-tile';
import { action, el, section } from '../pilot/ui';
import { viewBar, viewChoices } from '../pilot/view-hud';
import { projectLandVertex } from '../world-family/core/landform-study';
import { compatibleOccupants, drawTileRecipe, loadTileRecipeArt, resolveTile, tileRecipeChoices,
  type ResolvedTileRecipe, type TileFields, type TileHit, type TileRecipeArt } from '../components/tile-recipes';
import { createTileInspector, hitTileItem } from '../pilot/tile-inspector';
import './hex-library.css';

const mountainRockRecipes = terrainTileVariants.mountain;

const terrains = Object.keys(HEX_TILE_TYPES) as Terrain[];
const previews = terrains.map(terrain => hexTileGeometry({ x: 0, y: 0, terrain }));
const treePreview = [hexTileGeometry({ x: 0, y: 0, terrain: 'land' })];
type ScalePawn = Awaited<ReturnType<ReturnType<typeof createCharacterArt>['load']>>;
const pawnAnchor = { x: .70, y: .20, z: HEX_TILE_TYPES.land.height };
const islandIndex = terrains.length;
const treeIndex = islandIndex + 1;
const recipeIndex = treeIndex + 1;
const recipePreview = [previews[terrains.indexOf('land')]];
type Projection = 'oblique' | 'plan';
const directions = [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]] as const;
const islandLayout: readonly [number, number, Terrain][] = [
  [-1, 0, 'beach'], [0, -1, 'land'], [1, -1, 'mountain'], [0, 0, 'mountain'], [1, 0, 'mountain'],
  [-1, 1, 'beach'], [0, 1, 'land'], [1, 1, 'beach'], [0, 2, 'beach'],
];
const terrainByCell = new Map(islandLayout.map(([q, r, terrain]) => [`${q},${r}`, terrain]));
const islandShallows = [...new Map(islandLayout.flatMap(([q, r]) => directions.flatMap(([dq, dr]) => {
  const x = q + dq, y = r + dr, key = `${x},${y}`;
  return terrainByCell.has(key) ? [] : [[key, { x: (x + y / 2) * HEX_WIDTH, y: y * HEX_ROW_HEIGHT }] as const];
}))).values()];
const island = islandLayout.map(([q, r, terrain]) => hexTileGeometry({
  x: (q + r / 2) * HEX_WIDTH, y: r * HEX_ROW_HEIGHT, terrain,
  neighbors: directions.map(([dx, dy]) => ({ terrain: terrainByCell.get(`${q + dx},${r + dy}`) ?? 'water' })),
}));
const coastline = joinShoreEdges(island.flatMap(tile => tile.shore.map(([a, b]) => [a, b] as const)));
const mountainVariants = new Map(island.map((tile, i) => [tile, mountainRockVariant(islandLayout[i][0], islandLayout[i][1])]));
const shoreSample = [
  previews[terrains.indexOf('water')],
  hexTileGeometry({ x: -HEX_WIDTH, y: 0, terrain: 'beach',
    neighbors: [undefined, { terrain: 'water' }] }),
];
// Axial (2, -1) borders mountain, not a beach approach.
const offshoreRock = hexTileGeometry({ x: 1.5 * HEX_WIDTH, y: -HEX_ROW_HEIGHT, terrain: 'water' });
const islandProps = new Map([
  [island[1], { variant: 2, turn: 0 }],
  [island[6], { variant: 1, turn: 0 }],
  [island[7], { variant: 2, turn: -Math.PI / 2 }],
  [island[8], { variant: 1, turn: Math.PI / 3 }],
]);
type TilePropArt = Awaited<ReturnType<typeof loadTileProps>>;

function paint(canvas: HTMLCanvasElement, tiles: typeof previews, projection: Projection,
  waves?: { foam: WaterFoam; elapsed: number; stagger: boolean; joined: boolean },
  rocks?: readonly HTMLImageElement[], rockVariant = 0,
  props?: { art: TilePropArt; variant: number; elapsed: number },
  trees?: { art: TilePropArt; variant: TreeTileVariantId; pawn?: ScalePawn; elapsed?: number },
  recipe?: { art: TileRecipeArt; tile: ResolvedTileRecipe; elapsed: number; hit?: (item: TileHit) => void },
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const project = (point: typeof previews[number]['mark']) => projectLandVertex(point, projection);
  // Frame all four defaults together so profile height is comparable across selections.
  const points = (tiles === island || tiles === shoreSample ? tiles : previews)
    .flatMap(({ top, walls }) => [...top, ...walls.flat()]).map(project);
  if (tiles === treePreview) {
    // Include all canopy bounds so changing variants never changes the scale comparison.
    for (const recipe of treeTileVariants) for (const tree of recipe.props) {
      const base = project({ x: tree.x, y: tree.y, z: HEX_TILE_TYPES.land.height });
      points.push({ ...base, x: base.x - tree.width / 2, y: base.y - tree.width * tree.crop[3] / tree.crop[2] * .87 },
        { ...base, x: base.x + tree.width / 2 });
    }
    if (tiles === recipePreview) {
      const base = project({ x: 0, y: 0, z: HEX_TILE_TYPES.land.height });
      points.push({ ...base, y: base.y - 2.45 }, { ...base, x: base.x - 1.55 }, { ...base, x: base.x + 1.55 });
    }
  }
  const left = Math.min(...points.map(p => p.x)), right = Math.max(...points.map(p => p.x));
  const top = Math.min(...points.map(p => p.y)), bottom = Math.max(...points.map(p => p.y));
  const scale = 0.8 * Math.min(canvas.width / (right - left), canvas.height / (bottom - top));
  const position = (point: { x: number; y: number }) => ({
    x: (point.x - (left + right) / 2) * scale + canvas.width / 2,
    y: (point.y - (top + bottom) / 2) * scale + canvas.height / 2,
  });
  const toScreen = (point: typeof previews[number]['mark']) => position(project(point));
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (tiles === island) {
    ctx.fillStyle = HEX_TILE_TYPES.water.top;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawShallowWater(ctx, islandShallows, toScreen);
    if (waves?.joined) {
      for (const loop of coastline) {
        drawIslandShore(ctx, waves.foam, loop.map(p => position(project({ ...p, z: 0 }))), waves.elapsed);
      }
    } else if (waves) {
      let segment = 0;
      for (const tile of tiles) for (const [a, b] of tile.shore) {
        drawWaterFoamEdge(ctx, waves.foam, position(project(a)), position(project(b)),
          { elapsed: waves.elapsed, phase: foamPhase(segment++, waves.stagger), depth: 6 });
      }
    }
    if (props) drawTerrainTileDetails(ctx, offshoreRock, { props: props.art }, project, position, scale,
      { variant: 'rocky-shallows', elapsed: props.elapsed });
  }
  const drawOrder = tiles === shoreSample ? tiles : [...tiles].sort((a, b) =>
    project({ ...a.mark, z: 0 }).z - project({ ...b.mark, z: 0 }).z);
  for (const tile of drawOrder) {
    const placement = tiles === shoreSample || tiles === treePreview || tiles === recipePreview ? undefined : tile.terrain === 'mountain'
      ? { variant: mountainVariants.get(tile) ?? rockVariant, turn: 0 }
      : tiles === island ? islandProps.get(tile) : { variant: props?.variant ?? 0, turn: 0 };
    drawTerrainTile(ctx, tile, project, position, { art: { rocks, props: props?.art, trees: trees?.art }, scale,
      details: trees ? { variant: trees.variant, elapsed: trees.elapsed } : tiles === shoreSample && tile.terrain === 'water'
        ? { variant: 'shore-water' } : placement && {
        variant: terrainTileVariants[tile.terrain][placement.variant].id, rotation: placement.turn, elapsed: props?.elapsed,
      } });
    if (tiles === shoreSample && tile.terrain === 'water' && waves) {
      for (const [a, b] of shoreSample[1].shore) drawWaterFoamEdge(ctx, waves.foam, toScreen(a), toScreen(b),
        { elapsed: waves.elapsed * (2 / 3), depth: 7, opacity: .8 });
    }
    if (trees?.pawn) {
      const at = toScreen(pawnAnchor);
      trees.pawn.draw(ctx, { ...at, size: scale * .015 * boatRiderScale('pawn') });
    }
  }
  if (recipe) drawTileRecipe(ctx, { x: 0, y: 0, height: HEX_TILE_TYPES.land.height, col: 0 }, recipe.tile, recipe.art,
    recipe.elapsed, { project, position, scale, facesInland: () => false, inlandXSign: () => 1 }, 0, recipe.hit);
}

function previewCanvas(width: number, height: number) {
  const canvas = el('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

export function createHexLibrary(signal: AbortSignal) {
  signal.throwIfAborted();
  const panel = el('section', 'lab-film lab-hex-library');
  panel.setAttribute('aria-label', 'Gameplay tile previews');
  const lineup = el('div', 'lab-lineup lab-hex-lineup');
  lineup.setAttribute('role', 'group');
  lineup.setAttribute('aria-label', 'Gameplay tiles');
  const showcase = el('figure', 'lab-showcase');
  const hero = previewCanvas(288, 192);
  const caption = el('figcaption', 'lab-caption');
  const name = el('strong');
  const height = el('span');
  caption.append(name, height);
  showcase.append(hero, caption);
  panel.append(lineup, showcase);
  const rockVariants = el('div', 'lab-lineup lab-mountain-variants');
  rockVariants.setAttribute('role', 'group');
  rockVariants.setAttribute('aria-label', 'Mountain rock variations');
  panel.append(rockVariants);
  const propVariants = el('div', 'lab-lineup lab-mountain-variants');
  propVariants.setAttribute('role', 'group');
  panel.append(propVariants);

  const controls = section('Gameplay defaults');
  controls.append(el('p', 'p-muted', `Every tile is ${HEX_WIDTH} world units wide. In Small island, foam appears only where land borders water.`));
  const waveSettings = el('div');
  const rockSettings = el('div');
  const treeSettings = el('div');
  const rockStatus = el('p', 'p-muted');
  rockStatus.setAttribute('role', 'status');
  const status = el('p', 'p-muted');
  status.setAttribute('role', 'status');
  function checkbox(text: string, checked: boolean, container = waveSettings) {
    const label = el('label', 'lab-crew');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = checked;
    label.append(input, el('span', '', text));
    container.append(label);
    return input;
  }
  const waves = checkbox('Shore waves', true);
  const joined = checkbox('Join foam corners', true);
  const stagger = checkbox('Stagger waves', true);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const paused = checkbox('Pause waves', reduced.matches);
  const showRocks = checkbox('Mountain rocks', true, rockSettings);
  const showPawn = checkbox('Show Pawn for scale', true, treeSettings);
  const propStatus = el('p', 'p-muted');
  propStatus.setAttribute('role', 'status');
  const recipeControls = el('div', 'lab-tile-recipe-controls');
  const inspector = createTileInspector(signal);
  const recipeChoices = tileRecipeChoices;
  const draftOverrides = new Map<string, Record<string, string | null>>();
  const recipeHits: TileHit[] = [];
  let recipeArt: TileRecipeArt | undefined;
  let recipePending = false;
  let resolvedRecipe: ResolvedTileRecipe | undefined;
  rockSettings.append(rockStatus);
  waveSettings.append(status);
  controls.append(rockSettings, waveSettings, treeSettings, recipeControls, propStatus, inspector.card);

  let selected = 0;
  let selectedTree: TreeTileVariantId = 'lone-pine';
  let trees: TilePropArt | undefined;
  let pawn: ScalePawn | undefined;
  let loadingTrees = false;
  let selectedRock = 0;
  const selectedProp = { water: 0, beach: 0, land: 0 };
  let projection: Projection = 'oblique';
  let visible = false;
  let foam: WaterFoam | undefined;
  let pending = false;
  let rocks: HTMLImageElement[] | undefined;
  let rocksPending = false;
  let props: TilePropArt | undefined;
  let propsPending = false;
  let raf = 0;
  let elapsed = 0;
  let lastFrame: number | undefined;
  const dock = el('div', 'view-hud-row');
  const bar = viewBar('Tile view');
  const view = viewChoices('Projection', [{ value: 'oblique', label: 'Oblique' }, { value: 'plan', label: 'Plan' }],
    projection, value => { projection = value; render(); }, signal);
  bar.append(view.element);
  dock.append(bar);

  const buttons = terrains.map((terrain, index) => {
    const button = action('', () => { selected = index; render(); }, signal, 'lab-unit');
    const thumbnail = previewCanvas(76, 62);
    paint(thumbnail, [previews[index]], 'oblique');
    button.append(thumbnail, el('span', '', HEX_TILE_TYPES[terrain].label));
    lineup.append(button);
    return button;
  });
  const treeButton = action('', () => { selected = treeIndex; render(); }, signal, 'lab-unit');
  const treeThumbnail = previewCanvas(76, 62);
  paint(treeThumbnail, treePreview, 'oblique');
  treeButton.append(treeThumbnail, el('span', '', 'Trees'));
  lineup.append(treeButton);
  const islandButton = action('', () => { selected = islandIndex; render(); }, signal, 'lab-unit');
  const islandThumbnail = previewCanvas(76, 62);
  paint(islandThumbnail, island, 'oblique');
  islandButton.append(islandThumbnail, el('span', '', 'Small island'));
  lineup.append(islandButton);
  const recipeButtons = recipeChoices.map(([id, place], index) => {
    const thumbnail = previewCanvas(76, 62);
    paint(thumbnail, recipePreview, 'oblique');
    const button = action('', () => { selected = recipeIndex + index; inspector.hide(); render(); }, signal, 'lab-unit');
    button.append(thumbnail, el('span', '', place.label));
    lineup.append(button);
    return { id, place, button, thumbnail };
  });
  function showRecipeInspect(fields: TileFields | undefined = resolvedRecipe?.place, opener?: HTMLElement) {
    if (!fields || !resolvedRecipe) return;
    inspector.show(fields, { related: [resolvedRecipe.place, ...new Set([...resolvedRecipe.slots.values()].map(item => item.occupant))], opener });
  }
  hero.addEventListener('click', event => {
    if (selected < recipeIndex || !resolvedRecipe) return;
    const rect = hero.getBoundingClientRect();
    showRecipeInspect(hitTileItem(recipeHits, (event.clientX - rect.left) * hero.width / rect.width,
      (event.clientY - rect.top) * hero.height / rect.height));
  }, { signal });
  const rockTiles = mountainRockRecipes.map(({ label }, index) => {
    const thumbnail = previewCanvas(164, 120);
    const button = action('', () => { selectedRock = index; draw(); }, signal, 'lab-unit');
    button.append(thumbnail, el('span', '', label));
    rockVariants.append(button);
    return { button, thumbnail };
  });
  function draw() {
    const isIsland = selected === islandIndex;
    if (selected >= recipeIndex) {
      recipeHits.length = 0;
      paint(hero, recipePreview, projection, undefined, undefined, 0, undefined, undefined,
        recipeArt && resolvedRecipe && { art: recipeArt, tile: resolvedRecipe, elapsed: reduced.matches ? 0 : elapsed,
          hit: item => recipeHits.push(item) });
      rockVariants.hidden = true;
      return;
    }
    if (selected === treeIndex) {
      paint(hero, treePreview, projection, undefined, undefined, 0, undefined,
        trees && { art: trees, variant: selectedTree, pawn: showPawn.checked ? pawn : undefined, elapsed: reduced.matches ? 0 : elapsed });
      rockVariants.hidden = true;
      return;
    }
    const terrain = terrains[selected];
    const isMountain = terrain === 'mountain';
    const shore = terrain === 'water' && selectedProp.water === 1;
    const waveArt = foam && { foam, elapsed, stagger: stagger.checked, joined: joined.checked };
    paint(hero, isIsland ? island : shore ? shoreSample : [previews[selected]], projection,
      (isIsland && waves.checked || shore) ? waveArt : undefined,
      showRocks.checked ? rocks : undefined, selectedRock,
      props && { art: props, elapsed, variant: isIsland || isMountain ? 0 : selectedProp[terrain] });
    rockVariants.hidden = !isMountain || !showRocks.checked || !rocks;
    if (!rockVariants.hidden) rockTiles.forEach(({ button, thumbnail }, index) => {
      button.setAttribute('aria-pressed', String(index === selectedRock));
      paint(thumbnail, [previews[selected]], projection, undefined, rocks, index);
    });
    if (isMountain && showRocks.checked && rocks) {
      height.textContent = `Height 1 above sea level · ${mountainRockRecipes[selectedRock].label}`;
    }
  }
  const propButtons = Object.entries(tilePropVariants).map(([name, variants]) => {
    const terrain = name as keyof typeof selectedProp;
    return [terrain, variants.map(({ label }, index) => {
      const thumbnail = previewCanvas(164, 120);
      const button = action('', () => { selectedProp[terrain] = index; render(); }, signal, 'lab-unit');
      button.append(thumbnail, el('span', '', label));
      return { button, thumbnail };
    })] as const;
  });
  const propGroups = new Map(propButtons);
  const treeButtons = treeTileVariants.map(({ id, label }) => {
    const thumbnail = previewCanvas(164, 120);
    const button = action('', () => { selectedTree = id; render(); }, signal, 'lab-unit');
    button.append(thumbnail, el('span', '', label));
    return { id, button, thumbnail };
  });
  function animate(now: number) {
    if (lastFrame !== undefined) elapsed += now - lastFrame;
    lastFrame = now;
    draw();
    raf = requestAnimationFrame(animate);
  }
  function render() {
    const isIsland = selected === islandIndex;
    const isTree = selected === treeIndex;
    const currentRecipe = recipeButtons[selected - recipeIndex];
    const terrain = terrains[selected];
    const tile = HEX_TILE_TYPES[terrain];
    const propGroup = terrain !== 'mountain' ? propGroups.get(terrain) : undefined;
    const shore = Boolean(propGroup?.length && terrain === 'water' && selectedProp.water === 1);
    name.textContent = currentRecipe?.place.label ?? (isTree ? 'Trees' : isIsland ? 'Small island' : tile.label);
    height.textContent = currentRecipe ? `Grassy land · ${currentRecipe.id}`
      : isTree ? treeTileVariants.find(recipe => recipe.id === selectedTree)!.label
      : isIsland ? 'Water-exposed edges' : `Height ${tile.height} above sea level`;
    if (terrain && terrain !== 'mountain') height.textContent += ` · ${tilePropVariants[terrain][selectedProp[terrain]].label}`;
    showcase.setAttribute('aria-label', `${name.textContent} preview`);
    buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === selected)));
    islandButton.setAttribute('aria-pressed', String(isIsland));
    treeButton.setAttribute('aria-pressed', String(isTree));
    recipeButtons.forEach(({ button }, index) => button.setAttribute('aria-pressed', String(selected === recipeIndex + index)));
    waveSettings.hidden = !isIsland;
    rockSettings.hidden = !isIsland && terrains[selected] !== 'mountain';
    treeSettings.hidden = !isTree;
    recipeControls.hidden = !currentRecipe;
    if (currentRecipe) {
      const { id, place } = currentRecipe;
      const overrides = draftOverrides.get(id) ?? {};
      resolvedRecipe = resolveTile({ ground: place.ground, recipe: id, occupants: overrides });
      const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.recipeControl : undefined;
      function update(slotId: string, value: string | null) {
        const next = { ...overrides, [slotId]: value };
        for (const [dependent, slot] of Object.entries(place.slots)) if (slot.on === slotId && value === null) next[dependent] = null;
        draftOverrides.set(id, next);
        inspector.hide();
        render();
      }
      const fields = Object.entries(place.slots).map(([slotId, slot]) => {
        const label = el('label', 'lab-field');
        const select = el('select');
        select.dataset.recipeControl = slotId;
        const options = [['', 'Empty'], ...compatibleOccupants(slot).map(([occupantId, item]) => [occupantId, item.label])];
        for (const [value, text] of options) {
          const option = el('option', '', text);
          option.value = value;
          select.append(option);
        }
        select.value = resolvedRecipe?.slots.get(slotId)?.occupantId ?? '';
        select.disabled = Boolean(slot.on && !resolvedRecipe?.slots.has(slot.on));
        select.addEventListener('change', () => update(slotId, select.value || null), { signal });
        label.append(el('span', '', slot.label), select);
        return label;
      });
      const inspect = action('Inspect tile', () => showRecipeInspect(undefined, inspect), signal);
      inspect.dataset.recipeControl = 'inspect';
      const reset = action('Reset occupants', () => { draftOverrides.delete(id); inspector.hide(); render(); }, signal);
      reset.dataset.recipeControl = 'reset';
      reset.disabled = !Object.keys(overrides).length;
      recipeControls.replaceChildren(...fields, inspect, reset);
      if (focused) [...recipeControls.querySelectorAll<HTMLElement>('[data-recipe-control]')]
        .find(node => node.dataset.recipeControl === focused && !node.matches(':disabled'))?.focus({ preventScroll: true });
    } else {
      resolvedRecipe = undefined;
      inspector.hide();
    }
    propVariants.hidden = !propGroup && !isTree;
    if (isTree) {
      propVariants.setAttribute('aria-label', 'Tree tile variations');
      if (propVariants.firstElementChild !== treeButtons[0].button)
        propVariants.replaceChildren(...treeButtons.map(({ button }) => button));
      for (const { id, button, thumbnail } of treeButtons) {
        button.setAttribute('aria-pressed', String(id === selectedTree));
        paint(thumbnail, treePreview, projection, undefined, undefined, 0, undefined, trees && { art: trees, variant: id });
      }
    } else if (propGroup && terrain !== 'mountain') {
      propVariants.setAttribute('aria-label', `${tile.label} variations`);
      if (propVariants.firstElementChild !== propGroup[0].button) propVariants.replaceChildren(...propGroup.map(({ button }) => button));
      const waveArt = foam && { foam, elapsed: 0, stagger: false, joined: false };
      propGroup.forEach(({ button, thumbnail }, index) => {
        button.setAttribute('aria-pressed', String(index === selectedProp[terrain]));
        const waterEdge = terrain === 'water' && index === 1;
        paint(thumbnail, waterEdge ? shoreSample : [previews[selected]], projection,
          waterEdge ? waveArt : undefined, undefined, 0, props && { art: props, elapsed: 0, variant: index });
      });
    }
    joined.disabled = paused.disabled = !waves.checked;
    stagger.disabled = !waves.checked || joined.checked;
    cancelAnimationFrame(raf);
    lastFrame = undefined;
    draw();
    if (visible && !recipeArt && !recipePending) {
      recipePending = true;
      if (currentRecipe) propStatus.textContent = 'Loading populated tiles…';
      void loadCatalog(signal).then(catalog => loadTileRecipeArt(createCharacterArt(catalog), signal)).then(art => {
        if (signal.aborted) return;
        recipeArt = art;
        if (propStatus.textContent === 'Loading populated tiles…') propStatus.textContent = '';
        for (const { id, place, thumbnail } of recipeButtons) paint(thumbnail, recipePreview, 'oblique',
          undefined, undefined, 0, undefined, undefined, { art, tile: resolveTile({ ground: place.ground, recipe: id }), elapsed: 0 });
        render();
      }, cause => {
        recipePending = false;
        if (!signal.aborted) propStatus.textContent = `Populated tiles unavailable: ${cause instanceof Error ? cause.message : String(cause)}`;
      });
    }
    if (visible && isTree && !trees && !loadingTrees) {
      loadingTrees = true;
      propStatus.textContent = 'Loading trees…';
      void Promise.all([loadTreeTileArt(signal), loadCatalog(signal).then(catalog => createCharacterArt(catalog).load('pawn'))])
        .then(([art, unit]) => {
        if (signal.aborted) return;
        trees = art;
        pawn = unit;
        propStatus.textContent = '';
        paint(treeThumbnail, treePreview, 'oblique', undefined, undefined, 0, undefined, { art, variant: 'pine-pair' });
        render();
      }, () => {
        loadingTrees = false;
        if (!signal.aborted) propStatus.textContent = 'Trees unavailable. Select another tile and return to retry.';
      });
    }
    if (visible && (propGroup || isIsland) && !props && !propsPending) {
      propsPending = true;
      propStatus.textContent = 'Loading tile details…';
      void loadTileProps(signal).then(art => {
        props = art;
        if (signal.aborted) return;
        propStatus.textContent = '';
        render();
      }, () => {
        propsPending = false;
        if (!signal.aborted) propStatus.textContent = 'Tile details unavailable. Select another tile and return to retry.';
      });
    }
    if (visible && !rockSettings.hidden && showRocks.checked && !rocks && !rocksPending) {
      rocksPending = true;
      rockStatus.textContent = 'Loading mountain rocks…';
      void loadMountainRocks(signal).then(images => {
        rocks = images;
        if (signal.aborted) return;
        rockStatus.textContent = '';
        draw();
      }, () => {
        rocksPending = false;
        if (!signal.aborted) rockStatus.textContent = 'Mountain rocks unavailable. Toggle them off and on to retry.';
      });
    }
    if (!visible) return;
    const movingProps = props && (isIsland || terrain === 'water' && selectedProp.water === 2);
    const needsFoam = isIsland && waves.checked || terrain === 'water';
    if (((currentRecipe && recipeArt || isTree && trees) && !reduced.matches)
      || (movingProps || foam && (isIsland && waves.checked || shore)) && !paused.checked) raf = requestAnimationFrame(animate);
    if (!needsFoam) return;
    if (!foam && !pending) {
      pending = true;
      status.textContent = 'Loading shore waves…';
      void loadWaterFoam().then(art => {
        foam = art;
        if (signal.aborted) return;
        status.textContent = '';
        render();
      }, () => {
        pending = false;
        if (!signal.aborted) status.textContent = 'Shore waves unavailable. Toggle them off and on to retry.';
      });
    }
  }
  waves.addEventListener('change', render, { signal });
  showRocks.addEventListener('change', render, { signal });
  showPawn.addEventListener('change', render, { signal });
  joined.addEventListener('change', render, { signal });
  paused.addEventListener('change', render, { signal });
  stagger.addEventListener('change', render, { signal });
  reduced.addEventListener('change', event => { paused.checked = event.matches; render(); }, { signal });
  function hide() {
    visible = false;
    cancelAnimationFrame(raf);
    panel.hidden = dock.hidden = controls.hidden = true;
  }
  render();
  hide();
  signal.addEventListener('abort', hide, { once: true });
  return {
    panel, dock, controls, hide,
    show() {
      if (!signal.aborted) {
        visible = true;
        panel.hidden = dock.hidden = controls.hidden = false;
        render();
      }
    },
  };
}
