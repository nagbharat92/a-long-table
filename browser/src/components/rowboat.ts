import { drawAtlasFrame, type Character } from './characters';

const diagonal = Math.SQRT1_2;
const headings = [
  ['North', 0, -1], ['Northeast', diagonal, -diagonal], ['East', 1, 0],
  ['Southeast', diagonal, diagonal], ['South', 0, 1], ['Southwest', -diagonal, diagonal],
  ['West', -1, 0], ['Northwest', -diagonal, -diagonal],
] as const;
const steps = 32;
const frameMs = 62.5;
const travelMs = steps * frameMs;

// Aft and forward standing points read from each atlas cell, in heading order.
const deckSpans = [
  [[77, 89], [77, 49]], [[45, 84], [94, 53]], [[45, 67], [110, 67]], [[50, 51], [101, 80]],
  [[77, 39], [77, 81]], [[106, 53], [62, 75]], [[112, 65], [51, 65]], [[111, 84], [70, 55]],
] as const;
// Full hull measurements from the middle of the stern rim to the bow tip.
const hullSpans = [[0, 68], [80, 59], [126, 0], [105, 56], [0, 72], [102, 43], [129, 0], [79, 57]] as const;
const referenceHullLength = 118;
const depthCompression = 2 / 3;
const crewFormation = [[17, 0], [-9, -11], [-9, 11]] as const;
const previewFormation = [[20, 0], [-13, -12], [-13, 12]] as const;
export const boatPassengerScale = 1.08;
const passengerSize: Record<string, number> = { warrior: 0.86, archer: 0.94, torch: 0.94, tnt: 0.86 };
export const boatRiderScale = (id: string) => boatPassengerScale * (passengerSize[id] ?? 1);

export function crewIdleTime(elapsed: number, index: number, cycleMs: number) {
  return elapsed + index * cycleMs / crewFormation.length;
}

export function boatIdle(elapsed: number) {
  return { x: 0, y: -1.5 * (1 - Math.cos(elapsed / 2000 * Math.PI * 2)) / 2, opacity: 1 };
}

export function boatIdleRock(elapsed: number) {
  return Math.sin(elapsed / 2000 * Math.PI * 2) * 0.045;
}

export function boatDeck(heading: number, formation: readonly (readonly [number, number])[] = crewFormation) {
  const [[ax, ay], [bx, by]] = deckSpans[heading];
  const dx = bx - ax, dy = by - ay;
  const [hullX, hullY] = hullSpans[heading];
  const scale = referenceHullLength / Math.hypot(hullX, hullY / depthCompression);
  const length = Math.hypot(dx, dy / depthCompression);
  const forwardX = dx / length, forwardY = dy / depthCompression / length;
  return {
    x: (ax + bx) / 2,
    y: (ay + by) / 2,
    scale,
    passengers: formation.map(([forward, across], index) => ({
      index,
      x: forwardX * forward - forwardY * across,
      y: (forwardY * forward + forwardX * across) * depthCompression,
    }))
      .sort((a, b) => a.y - b.y),
  };
}

export function boatPreviewDeck(heading: number) {
  return boatDeck(heading, previewFormation);
}

export const boat: Character = {
  id: 'boat', label: 'Rowboat', group: 'Boats', width: 160, height: 128,
  pivotX: 80, pivotY: 70, columns: 4, modularBow: false,
  variants: [{
    color: 'original',
    sheet: 'boat-2-directions',
    animations: [
      { id: 'idle', label: 'Idle', frames: Array<number>(steps).fill(3), durations: Array<number>(steps).fill(frameMs) },
      ...headings.map(([label], frame) => ({
        id: label.toLowerCase(), label, frames: Array<number>(steps).fill(frame), durations: Array<number>(steps).fill(frameMs),
      })),
    ],
  }],
};

export function boatMotion(heading: number, elapsed: number, distance: number) {
  const [, x, y] = headings[heading];
  const progress = ((elapsed % travelMs) + travelMs) % travelMs / travelMs;
  return {
    x: x * (progress - 0.5) * distance,
    y: y * (progress - 0.5) * distance,
    opacity: Math.min(1, progress * 10, (1 - progress) * 10),
  };
}

export function drawRowboat(ctx: CanvasRenderingContext2D, hull: readonly CanvasImageSource[],
  options: {
    heading: number; x: number; y: number; size?: number;
    formation?: readonly (readonly [number, number])[];
    crew?: readonly (((x: number, y: number, size: number, seat: number) => void) | undefined)[];
  }) {
  const { heading, x, y, crew } = options;
  const size = options.size ?? 1;
  const deck = options.formation ? boatDeck(heading, options.formation) : boatPreviewDeck(heading);
  const hullSize = size * deck.scale;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  drawAtlasFrame(ctx, boat, heading, hull, x - deck.x * hullSize, y - deck.y * hullSize, hullSize);
  for (const spot of deck.passengers) crew?.[spot.index]?.(x + spot.x * size, y + spot.y * size, size, spot.index);
  ctx.restore();
}
