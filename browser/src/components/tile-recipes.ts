import data from './tile-catalog.json';
import { animationFrame, drawAtlasFrame, drawCharacter, type createCharacterArt } from './characters';
import { drawPlacedTileProp, loadTilePropSprites, pineTileProp, treeWindPhase, type TileProp } from './tile-props';
import type { Terrain } from './hex-tile';

type Point = { x: number; y: number };
type Point3 = Point & { z: number };
export type TileView = {
  project: (point: Point3) => Point3; position: (point: Point3) => Point; scale: number;
  facesInland: (point: Point & { height: number }) => boolean; inlandXSign: (point: Point) => number;
};
export type TileFields = {
  label: string;
  kind: 'place' | 'group' | 'resource' | 'ground';
  faction: 'yours' | 'empire' | 'villagers' | 'neutral';
  count: number;
  mood: 'hostile' | 'wary' | 'friendly' | 'neutral';
  tags: readonly string[];
  links: readonly string[];
};
type Asset = { sprite: string; color: string; clip: string; size: number };
type Prop = { pine?: boolean; asset?: string; crop?: readonly number[]; width?: number; anchor?: number; facesInland?: boolean; roofPixelY?: number };
type Occupant = TileFields & { kind: 'group' | 'resource'; actor?: Asset; prop?: Prop };
type SlotPoint = Point & { width?: number; phaseMs?: number; phaseCycle?: number };
type Slot = { label: string; occupant: string; on?: string; points: readonly SlotPoint[] };
type Place = TileFields & { kind: 'place'; ground: Terrain; slots: Readonly<Record<string, Slot>>;
  alignInland?: boolean; phasePerColumn?: boolean; keepGroundProps?: boolean };
export type TileSpec = { ground: Terrain; recipe: string; occupants?: Readonly<Record<string, string | null>> };

function readFields<T extends Omit<TileFields, 'kind' | 'faction' | 'mood'> & { kind: string; faction: string; mood: string }>(
  id: string, value: T,
): TileFields {
  const { kind, faction, mood, count } = value;
  if ((kind !== 'place' && kind !== 'group' && kind !== 'resource') ||
    (faction !== 'yours' && faction !== 'empire' && faction !== 'villagers' && faction !== 'neutral') ||
    (mood !== 'hostile' && mood !== 'wary' && mood !== 'friendly' && mood !== 'neutral') ||
    !Number.isSafeInteger(count) || count < 1) throw new Error(`Invalid tile catalog fields for ${id}.`);
  return { label: value.label, kind, faction, mood, count, tags: value.tags, links: value.links };
}
const occupants = new Map<string, Occupant>(Object.entries(data.occupants).map(([id, value]) => {
  const fields = readFields(id, value);
  if (fields.kind !== 'group' && fields.kind !== 'resource') throw new Error(`Expected an occupant: ${id}.`);
  return [id, { ...value, ...fields, kind: fields.kind }];
}));
const places = new Map<string, Place>(Object.entries(data.places).map(([id, value]) => {
  const fields = readFields(id, value);
  const { ground } = value;
  if (fields.kind !== 'place' || (ground !== 'land' && ground !== 'water' && ground !== 'beach' && ground !== 'mountain'))
    throw new Error(`Invalid place: ${id}.`);
  return [id, { ...value, ...fields, kind: fields.kind, ground }];
}));

export function tileOccupant(id: string) {
  const value = occupants.get(id);
  if (!value) throw new RangeError(`Unknown occupant: ${id}.`);
  return value;
}

export const tileRecipeChoices = [...places].filter(([, place]) => place.ground === 'land' && Object.keys(place.slots).length);

export function compatibleOccupants(slot: Slot) {
  const original = tileOccupant(slot.occupant);
  return [...occupants].filter(([, item]) => item.count <= slot.points.length &&
    (slot.on ? item.kind === 'group' && item.actor :
      original.actor ? item.actor && item.kind === original.kind :
        item.prop && (item.prop.pine === original.prop?.pine) && (item.prop.roofPixelY !== undefined) === (original.prop?.roofPixelY !== undefined)));
}

export function resolveTile({ ground, recipe, occupants: overrides = {} }: TileSpec) {
  const place = places.get(recipe);
  if (!place) throw new RangeError(`Unknown place: ${recipe}.`);
  if (place.ground !== ground) throw new RangeError(`${place.label} needs ${place.ground}, not ${ground}.`);
  for (const id of Object.keys(overrides)) if (!Object.hasOwn(place.slots, id)) throw new RangeError(`Unknown slot: ${recipe}/${id}.`);
  const slots = new Map(Object.entries(place.slots).flatMap(([id, slot]) => {
    const occupantId = overrides[id] === undefined ? slot.occupant : overrides[id];
    if (occupantId === null) return [];
    if (!compatibleOccupants(slot).some(([candidate]) => candidate === occupantId))
      throw new RangeError(`${occupantId} cannot occupy ${recipe}/${id}.`);
    return [[id, { occupantId, occupant: tileOccupant(occupantId), slot }] as const];
  }));
  for (const { slot } of slots.values()) {
    if (slot.on && slots.get(slot.on)?.occupant.prop?.roofPixelY === undefined)
      throw new RangeError(`${recipe}/${slot.label} needs a rooftop structure.`);
  }
  return { ground, recipe, place, slots };
}
export type ResolvedTileRecipe = ReturnType<typeof resolveTile>;

function makeProp(prop: Prop, point: SlotPoint): TileProp {
  if (prop.pine) return pineTileProp(point.x, point.y, point.width ?? 1);
  const crop = prop.crop;
  if (!prop.asset || !crop || crop.length !== 4 || prop.width === undefined) throw new Error(`Invalid prop art: ${prop.asset}.`);
  return { id: prop.asset, x: point.x, y: point.y, width: prop.width, crop: [crop[0], crop[1], crop[2], crop[3]] };
}

type ActorArt = Awaited<ReturnType<ReturnType<typeof createCharacterArt>['load']>>;
type SpriteBounds = { left: number; top: number; right: number; bottom: number };
export type TileHit = { fields: TileFields; bounds: { x: number; y: number; width: number; height: number } };

function actorBounds({ unit, layers, animation }: ActorArt) {
  const canvas = document.createElement('canvas');
  canvas.width = unit.width; canvas.height = unit.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const bounds = new Map<number, SpriteBounds>();
  for (const frame of new Set(animation.frames)) {
    ctx.clearRect(0, 0, unit.width, unit.height);
    drawAtlasFrame(ctx, unit, frame, layers, 0, 0);
    const pixels = ctx.getImageData(0, 0, unit.width, unit.height).data;
    let left = unit.width, top = unit.height, right = 0, bottom = 0;
    for (let y = 0; y < unit.height; y++) for (let x = 0; x < unit.width; x++) {
      if (pixels[(y * unit.width + x) * 4 + 3] < 24) continue;
      left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
    }
    bounds.set(frame, { left, top, right, bottom });
  }
  return bounds;
}

export async function loadTileRecipeArt(artSource: ReturnType<typeof createCharacterArt>, signal: AbortSignal) {
  const [characters, propArt] = await Promise.all([
    Promise.all([...occupants].flatMap(([id, { actor }]) => actor ? [(async () => {
      const art = await artSource.load(actor.sprite, { color: actor.color, clip: actor.clip });
      signal.throwIfAborted();
      return [id, { ...art, bounds: actorBounds(art) }] as const;
    })()] : [])),
    loadTilePropSprites([...occupants.values()].flatMap(({ prop }) => prop ? [makeProp(prop, { x: 0, y: 0 })] : []), signal),
  ]);
  return { characters: new Map(characters), props: propArt };
}
export type TileRecipeArt = Awaited<ReturnType<typeof loadTileRecipeArt>>;

export function actorHit(bounds: SpriteBounds, at: Point, pivot: Point, size: number, mirror: boolean) {
  return { x: at.x + (mirror ? pivot.x - bounds.right : bounds.left - pivot.x) * size,
    y: at.y + (bounds.top - pivot.y) * size, width: (bounds.right - bounds.left) * size, height: (bounds.bottom - bounds.top) * size };
}

export function drawTileRecipe(ctx: CanvasRenderingContext2D, hex: Point & { height: number; col: number },
  { place, slots }: ResolvedTileRecipe, art: TileRecipeArt, elapsed: number, view: TileView, tilePhaseCycle = 0,
  hit?: (item: TileHit) => void,
) {
  const { project, position, scale } = view;
  const mirrored = view.facesInland(hex);
  const xSign = place.alignInland ? view.inlandXSign(hex) : 1;
  const order = [...slots].flatMap(([slotId, entry]) => entry.slot.on ? [] :
    entry.slot.points.slice(0, entry.occupant.count).map(point => ({ ...entry, point, slotId,
      at: project({ x: hex.x + point.x * xSign, y: hex.y + point.y, z: hex.height }),
    }))).map((entry, index) => ({ ...entry, index })).sort((a, b) => a.at.z - b.at.z);
  function drawActor(id: string, occupant: Occupant, at: Point, point: SlotPoint) {
    const { unit, layers, animation, bounds } = art.characters.get(id)!;
    const cycle = animation.durations.reduce((sum, duration) => sum + duration, 0);
    const time = elapsed > 0 ? elapsed + (point.phaseMs ?? 0) + ((point.phaseCycle ?? 0) + tilePhaseCycle) * cycle
      + (place.phasePerColumn ? hex.col * 37 : 0) : 0;
    const frame = animation.frames[animationFrame(animation, time)];
    const size = scale * occupant.actor!.size;
    drawCharacter(ctx, unit, frame, layers, { ...at, size, mirrored });
    hit?.({ fields: occupant, bounds: actorHit(bounds.get(frame)!, at, { x: unit.pivotX, y: unit.pivotY }, size, mirrored) });
  }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (const { index, at: projected, point, occupant, occupantId, slotId } of order) {
    const at = position(projected);
    const prop = occupant.prop;
    if (!prop) {
      drawActor(occupantId, occupant, at, point);
      continue;
    }
    const bounds = drawPlacedTileProp(ctx, art.props, makeProp(prop, point), at, scale,
      prop.pine && elapsed > 0 ? elapsed + treeWindPhase(hex.x, hex.y, index) : 0,
      { paced: prop.pine, mirrored: prop.facesInland && mirrored, anchor: prop.anchor });
    hit?.({ fields: occupant, bounds });
    if (prop.roofPixelY !== undefined && prop.crop) for (const entry of slots.values()) {
      if (entry.slot.on === slotId)
        drawActor(entry.occupantId, entry.occupant, { x: at.x, y: bounds.y + bounds.height * prop.roofPixelY / prop.crop[3] }, entry.slot.points[0]);
    }
  }
  ctx.restore();
}
