import { grassJoiningEdges } from '../components/world-tile-surface';
import type { ShadowMode } from '../components/sprite-shadows';
import { createWorldSprite, placeWorldSprite } from '../components/world-sprite';
import { worldArtLab } from '../pilot/demo-catalog';
import { action, choices, el, type PilotController, type PilotShell } from '../pilot/ui';
import { characters } from './characters';
import { forestFloors } from './forest-art/catalog';
import { forestTerrainTiles } from './forest-terrain';
import { grassTiles } from './grass-tiles';
import './lab.css';

type Artwork = { label: string; width: number; height: number; src: string };
const categories = [
  { value: 'terrain', label: 'Terrain', ...picture(grassTiles[0]) },
  { value: 'characters', label: 'Characters', ...picture(characters[0]) },
  { value: 'forest', label: 'Forest', ...picture(forestFloors[0]) },
] as const;
type Category = (typeof categories)[number]['value'];

function picture({ src, width, height }: Artwork) {
  return { src, width, height };
}

function setPicture(image: HTMLImageElement, art: Artwork, alt = art.label) {
  image.alt = alt;
  image.width = art.width;
  image.height = art.height;
  if (image.getAttribute('src') !== art.src) image.src = art.src;
}

function drawFootprint(tile: (typeof grassTiles)[number]) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('world-art-lab-footprint');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Walkable top, six joining edges, and foot anchor');
  svg.setAttribute('viewBox', `0 0 ${tile.width} ${tile.height}`);
  const outline = document.createElementNS(svg.namespaceURI, 'polygon');
  outline.setAttribute('points', tile.surface.corners.map(({ x, y }) => `${x},${y}`).join(' '));
  svg.append(outline);
  for (const { midpoint } of grassJoiningEdges) {
    const dot = document.createElementNS(svg.namespaceURI, 'circle');
    dot.setAttribute('cx', String(midpoint.x));
    dot.setAttribute('cy', String(midpoint.y));
    dot.setAttribute('r', '7');
    svg.append(dot);
  }
  const { x, y } = tile.surface.anchor;
  const cross = document.createElementNS(svg.namespaceURI, 'path');
  cross.setAttribute('d', `M ${x - 9} ${y} h 18 M ${x} ${y - 9} v 18`);
  svg.append(cross);
  return svg;
}

function tileChoices<T extends string | number>(
  label: string, items: readonly (Artwork & { value: T })[], selected: T,
  change: (value: T) => void, shell: PilotShell,
) {
  const control = choices(label, items, selected, change, shell.signal);
  control.element.classList.add('world-art-lab-tiles');
  control.element.querySelectorAll('button').forEach((button, index) => {
    const item = items[index];
    const thumbnail = el('img');
    thumbnail.addEventListener('error', () => shell.showError(new Error(`Could not load the ${item.label} thumbnail.`)), { signal: shell.signal });
    setPicture(thumbnail, item, '');
    button.prepend(thumbnail);
  });
  return control;
}

export function mountWorldArtLab(shell: PilotShell): PilotController {
  const { root, stage, signal } = shell;
  root.classList.add('p-world-art-lab');
  const panel = root.querySelector('.p-panel');
  const error = panel?.querySelector('.p-error');
  panel?.setAttribute('hidden', '');

  const header = el('header', 'world-art-lab-header');
  header.append(el('h1', '', worldArtLab.title));
  const layout = el('div', 'world-art-lab-layout');
  const sidebar = el('aside', 'world-art-lab-sidebar');
  sidebar.setAttribute('aria-label', 'Asset library');
  const content = el('div', 'world-art-lab-content');
  const preview = el('section', 'world-art-lab-preview');
  preview.setAttribute('aria-label', 'Assembly preview');
  const composition = el('div', 'world-art-lab-composition');
  const ground = el('img', 'world-art-lab-ground');
  const footprint = drawFootprint(grassTiles[0]);
  const figurine = createWorldSprite(signal, shell.showError);
  ground.addEventListener('error', () => shell.showError(new Error(`Could not load ${ground.alt}.`)), { signal });
  composition.append(ground, figurine.element, footprint);
  preview.append(composition);

  let category: Category = 'terrain';
  let grass = 0;
  let forestFloor = 0;
  let terrainFamily: 'grass' | 'forest' = 'grass';
  let character = 0;
  let placement: ReturnType<typeof placeWorldSprite> | undefined;
  let woodland: HTMLElement | undefined;
  let loadingWoodland = false;
  const categoryTiles = tileChoices('Asset categories', categories, category, value => {
    category = value;
    render();
  }, shell);
  sidebar.append(categoryTiles.element);

  const terrainTiles = tileChoices('Grass variants', grassTiles.map((tile, value) => ({ ...tile, value })), 0, selectGrass, shell);
  terrainTiles.element.classList.add('world-art-lab-variants');
  const floorTiles = tileChoices('Forest floor variants', forestTerrainTiles.map((tile, value) => ({ ...tile, value })), 0, value => {
    forestFloor = value;
    render();
  }, shell);
  floorTiles.element.classList.add('world-art-lab-variants');
  const familyTiles = choices<'grass' | 'forest'>('Terrain family', [
    { value: 'grass', label: 'Grass' },
    { value: 'forest', label: 'Forest floor' },
  ], terrainFamily, value => { terrainFamily = value; render(); }, signal).element;
  const characterTiles = tileChoices('Character variants', characters.map((tile, value) => ({ ...tile, value })), 0, value => {
    character = value;
    render();
  }, shell);
  const controls = el('div', 'world-art-lab-ground-controls');
  const tileName = el('span', 'p-muted');
  tileName.setAttribute('aria-live', 'polite');
  const random = action('Random grass tile', () => {
    selectGrass((grass + 1 + Math.floor(Math.random() * (grassTiles.length - 1))) % grassTiles.length);
  }, signal);
  controls.append(tileName, random);
  const selection = el('div', 'world-art-lab-selection');
  selection.append(familyTiles, terrainTiles.element, floorTiles.element, characterTiles.element, controls);
  const guides = el('div', 'world-art-lab-guides');
  const label = el('label');
  const showFootprint = el('input');
  showFootprint.type = 'checkbox';
  label.append(showFootprint, ' Show tile footprint');
  const legend = el('span', 'p-muted', 'Outline: walkable top. Dots: joining edges. Cross: foot anchor.');
  guides.append(label, legend);
  showFootprint.addEventListener('change', updateFootprint, { signal });
  updateFootprint();
  const shadows = choices<ShadowMode>('Shadows', [
    { value: 'off', label: 'Off' },
    { value: 'contact', label: 'Contact' },
    { value: 'cast', label: 'Contact + cast' },
  ], 'cast', figurine.setShadowMode, signal).element;
  figurine.setShadowMode('cast');
  const shadowControls = el('div', 'world-art-lab-shadow-controls');
  shadowControls.append(el('span', 'p-muted', 'Shadows'), shadows);
  guides.append(shadowControls);
  const forest = el('div', 'world-art-lab-forest');
  content.append(selection, guides, preview, forest);
  layout.append(sidebar, content);
  stage.append(header);
  if (error) stage.append(error);
  stage.append(layout);
  render();
  window.addEventListener('resize', capNativeWidth, { signal });

  async function loadForest() {
    loadingWoodland = true;
    const loading = el('p', 'p-muted', 'Loading woodland artwork…');
    loading.setAttribute('role', 'status');
    forest.replaceChildren(loading);
    try {
      const { createForestGallery } = await import('./forest-gallery');
      if (signal.aborted) return;
      woodland = await createForestGallery(shell);
      if (!signal.aborted) forest.replaceChildren(woodland);
    } catch (cause) {
      if (!signal.aborted) {
        loading.remove();
        shell.showError(cause);
      }
    } finally { loadingWoodland = false; }
  }

  function updateFootprint() {
    footprint.classList.toggle('is-hidden', !showFootprint.checked);
    legend.hidden = !showFootprint.checked;
  }

  function selectGrass(index: number) {
    grass = index;
    terrainTiles.set(index);
    render();
  }

  function capNativeWidth() {
    const tile = selectedFloor();
    // Both layers share this cap so fitting never changes their relative size.
    const nativeWidth = tile.width / Math.max(1, placement?.scale ?? 0) / Math.max(1, window.devicePixelRatio);
    composition.style.setProperty('--assembly-native-width', `${nativeWidth}px`);
  }

  function selectedFloor() {
    return category === 'terrain' && terrainFamily === 'forest' ? forestTerrainTiles[forestFloor] : grassTiles[grass];
  }

  function render() {
    const withForest = category === 'forest';
    forest.hidden = !withForest;
    selection.hidden = guides.hidden = preview.hidden = withForest;
    if (withForest) {
      if (!woodland && !loadingWoodland) void loadForest();
      return;
    }
    const withCharacter = category === 'characters';
    const tile = selectedFloor();
    setPicture(ground, tile);
    familyTiles.hidden = withCharacter;
    terrainTiles.element.hidden = withCharacter || terrainFamily !== 'grass';
    floorTiles.element.hidden = withCharacter || terrainFamily !== 'forest';
    characterTiles.element.hidden = !withCharacter;
    controls.hidden = !withCharacter;
    shadowControls.hidden = !withCharacter;
    if (withCharacter && tileName.textContent !== tile.label) tileName.textContent = tile.label;
    placement = withCharacter ? placeWorldSprite(characters[character], tile.surface.anchor) : undefined;
    const groundTop = placement ? Math.max(0, 16 - placement.top) : 0;
    const frame = { width: tile.width, height: groundTop + tile.height };
    capNativeWidth();
    composition.style.setProperty('--assembly-aspect', String(frame.width / frame.height));
    ground.style.top = `${100 * groundTop / frame.height}%`;
    footprint.style.top = ground.style.top;
    figurine.update(placement ? {
      placement, frame,
      receiver: { width: tile.width, height: tile.height, top: groundTop, corners: tile.surface.corners },
    } : undefined);
  }

  return { destroy() {} };
}
