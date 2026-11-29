type Point = { x: number; y: number };
type Vertex = Point & { z: number };

export const HEX_TILE_TYPES = {
  water: { label: 'Water', height: 0, top: '#376077', wall: '#376077' },
  beach: { label: 'Sand beach', height: 0.25, top: '#d3b780', wall: '#8d6447' },
  land: { label: 'Grassy land', height: 0.5, top: '#79a863', wall: '#5a7d53' },
  mountain: { label: 'Mountain', height: 1, top: '#777d8e', wall: '#464b63' },
} as const;
export type Terrain = keyof typeof HEX_TILE_TYPES;
export const HEX_BASE_HEIGHT = HEX_TILE_TYPES.water.height;
export const HEX_WIDTH = 2;
export const HEX_RADIUS = HEX_WIDTH / Math.sqrt(3);
export const HEX_ROW_HEIGHT = HEX_RADIUS * 1.5;
export const HEX_CORNERS = [
  { x: 0, y: -HEX_RADIUS }, { x: HEX_WIDTH / 2, y: -HEX_RADIUS / 2 },
  { x: HEX_WIDTH / 2, y: HEX_RADIUS / 2 }, { x: 0, y: HEX_RADIUS },
  { x: -HEX_WIDTH / 2, y: HEX_RADIUS / 2 }, { x: -HEX_WIDTH / 2, y: -HEX_RADIUS / 2 },
] as const;
export const HEX_WATER_GRID = { idle: '#a9c5ba38', active: '#b9d1c958' } as const;
const ink = '#171c2d';

type Surface = { terrain: Terrain; height?: number };
type Colors = { top: string; wall: string; outline: string; coast: string };
export type HexTileProps = Surface & Point & {
  width?: number;
  colors?: Partial<Colors>;
  // Slots correspond to HEX_CORNERS edges; an absent neighbor exposes the base.
  neighbors?: readonly (Surface | undefined)[];
};

export function hexTop(center: Point, height: number, width = HEX_WIDTH): Vertex[] {
  const size = width / HEX_WIDTH;
  return HEX_CORNERS.map(({ x, y }) => ({ x: center.x + x * size, y: center.y + y * size, z: height }));
}

export function hexTileGeometry({ x, y, terrain, height = HEX_TILE_TYPES[terrain].height, width = HEX_WIDTH,
  colors, neighbors }: HexTileProps) {
  const style = HEX_TILE_TYPES[terrain];
  const palette: Colors = {
    top: style.top, wall: style.wall, outline: terrain === 'water' ? HEX_WATER_GRID.idle : '#171c2d55',
    coast: '#a9c5ba', ...colors,
  };
  const top = hexTop({ x, y }, height, width);
  const walls: Vertex[][] = [];
  const shore: Vertex[][] = [];
  top.forEach((a, i) => {
    const b = top[(i + 1) % top.length];
    const next = neighbors?.[i];
    const bottom = next?.height ?? (next ? HEX_TILE_TYPES[next.terrain].height : HEX_BASE_HEIGHT);
    if (bottom < height) walls.push([a, b, { ...b, z: bottom }, { ...a, z: bottom }]);
    if (terrain !== 'water' && next?.terrain === 'water') shore.push([{ ...a, z: HEX_BASE_HEIGHT }, { ...b, z: HEX_BASE_HEIGHT }]);
  });
  const size = width / HEX_WIDTH;
  const mark = { x: x - 0.26 * size, y: y + 0.19 * size, z: height };
  return { terrain, palette, top, walls, shore, mark };
}
export type HexTileGeometry = ReturnType<typeof hexTileGeometry>;

export function appendHexPath(ctx: CanvasRenderingContext2D, points: readonly Point[]) {
  points.forEach(({ x, y }, i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
}

// A repeated water cell owns three of its six edges; its neighbors own the other three.
export function appendHexWaterGridCell(ctx: CanvasRenderingContext2D, center: Point, toScreen: (point: Vertex) => Point) {
  for (let i = 0; i <= 3; i++) {
    const corner = HEX_CORNERS[i];
    const { x, y } = toScreen({ x: center.x + corner.x, y: center.y + corner.y, z: HEX_BASE_HEIGHT });
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
}

export function drawHexPolygon(ctx: CanvasRenderingContext2D, points: readonly Point[], color: string, outline: string) {
  ctx.beginPath();
  appendHexPath(ctx, points);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

export function drawHexCoast(ctx: CanvasRenderingContext2D, tile: HexTileGeometry, toScreen: (point: Vertex) => Point) {
  for (const edge of tile.shore) {
    ctx.beginPath();
    appendHexPath(ctx, edge.map(toScreen));
    ctx.strokeStyle = tile.palette.coast;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

export function drawHexTile<Projected extends Point>(ctx: CanvasRenderingContext2D, tile: HexTileGeometry,
  project: (point: Vertex) => Projected, position: (point: Projected) => Point,
  { top = tile.palette.top, wall = tile.palette.wall, outline = tile.palette.outline }: {
    top?: string; wall?: string; outline?: string;
  } = {}) {
  for (const face of tile.walls) {
    const points = face.map(project);
    if (points[1].x < points[0].x) drawHexPolygon(ctx, points.map(position), wall, ink);
  }
  drawHexPolygon(ctx, tile.top.map(project).map(position), top, outline);
}
