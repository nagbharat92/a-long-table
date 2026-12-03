import { createWorldSprite, placeWorldSprite } from '../components/world-sprite';
import { el, type PilotController, type PilotShell } from '../pilot/ui';
import { BOARD_COLUMNS, BOARD_ROWS, GAMEPLAY_HEXES } from '../gameplay/board';
import { populatedTiles } from '../gameplay/tile-placements';
import { characters } from '../world-art-lab/characters';
import { grassTiles } from '../world-art-lab/grass-tiles';
import { grassCells, grassVariant, islandCells, tileOrigin, tileSurfaceCenter } from './layout';
import '../gameplay/gameplay.css';
import './island-tiles.css';

const { width: artWidth, height: artHeight } = grassTiles[0];
const origins = islandCells.map(tileOrigin);
const left = Math.min(...origins.map(point => point.x));
const top = Math.min(...origins.map(point => point.y));
const boardWidth = Math.max(...origins.map(point => point.x)) + artWidth - left;
const boardHeight = Math.max(...origins.map(point => point.y)) + artHeight - top;

export async function mountGameplayTiles(shell: PilotShell): Promise<PilotController> {
  const { root, stage, signal } = shell;
  const images = await Promise.all(grassTiles.map(async tile => {
    const image = new Image(tile.width, tile.height);
    image.src = tile.src;
    await image.decode();
    return image;
  }));
  signal.throwIfAborted();
  const placements = grassCells.map(hex => {
    const variant = grassVariant(hex, grassTiles.length);
    return { hex: hex.id, variant: grassTiles[variant].id, image: images[variant], ...tileOrigin(hex) };
  });
  const villager = characters.find(asset => asset.id === 'villager');
  if (!villager) throw new Error('The World Art Lab Villager asset is missing.');
  const tile = grassTiles[0];
  const villagers = placements.flatMap(({ hex, x, y }) => {
    const place = populatedTiles.get(hex)?.tile;
    if (!place || !Array.from(place.slots.values()).some(slot => slot.occupantId === villager.id)) return [];
    const frame = el('div', 'gameplay-tiles-villager');
    frame.dataset.hex = hex;
    const sprite = createWorldSprite(signal, shell.showError);
    sprite.update({
      placement: placeWorldSprite(villager, tile.surface.anchor),
      frame: tile,
      receiver: { width: artWidth, height: artHeight, top: 0, corners: tile.surface.corners },
    });
    sprite.setShadowMode('cast');
    frame.append(sprite.element);
    return [{ frame, x, y }];
  });
  root.classList.add('p-gameplay', 'p-gameplay-tiles');
  stage.setAttribute('aria-label', 'Gameplay island tiles');
  const canvas = el('canvas', 'gameplay-map');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Hex island with illustrated grass tiles and blank spaces for beach, water, and rocks.');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The island tiles need a 2D canvas.');
  const ctx: CanvasRenderingContext2D = context;
  const error = root.querySelector('.p-error');
  if (error) stage.append(error);
  stage.append(canvas, ...villagers.map(({ frame }) => frame));

  let scale = 1, offsetX = 0, offsetY = 0;
  function draw() {
    const { width, height } = canvas.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    const ratio = window.devicePixelRatio || 1;
    const pixelsWide = Math.round(width * ratio), pixelsHigh = Math.round(height * ratio);
    if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
    if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
    ctx.setTransform(pixelsWide / width, 0, 0, pixelsHigh / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const padding = Math.min(24, width / 12, height / 12);
    scale = Math.min((width - padding * 2) / boardWidth, (height - padding * 2) / boardHeight, 1 / ratio);
    offsetX = (width - boardWidth * scale) / 2 - left * scale;
    offsetY = (height - boardHeight * scale) / 2 - top * scale;
    ctx.imageSmoothingQuality = 'high';
    for (const { image, x, y } of placements) {
      ctx.drawImage(image, offsetX + x * scale, offsetY + y * scale, artWidth * scale, artHeight * scale);
    }
    for (const { frame, x, y } of villagers) {
      frame.style.left = `${offsetX + x * scale}px`;
      frame.style.top = `${offsetY + y * scale}px`;
      frame.style.width = `${artWidth * scale}px`;
      frame.style.height = `${artHeight * scale}px`;
    }
  }
  const resize = new ResizeObserver(draw);
  resize.observe(canvas);
  draw();
  return {
    destroy: () => resize.disconnect(),
    snapshot: () => ({
      columns: BOARD_COLUMNS, rows: BOARD_ROWS, hexes: GAMEPLAY_HEXES,
      grass: placements.map(({ hex, variant }) => ({ hex, variant })),
      centers: GAMEPLAY_HEXES.map(hex => {
        const { x, y } = tileSurfaceCenter(hex);
        return { hex: hex.id, x: offsetX + x * scale, y: offsetY + y * scale };
      }),
    }),
  };
}
