// Coordinates in the 480 x 368 grass artwork, starting at the back corner and going clockwise.
export const grassTop = {
  corners: [
    { x: 240, y: 18 }, { x: 454, y: 100 }, { x: 454, y: 186 },
    { x: 240, y: 268 }, { x: 26, y: 186 }, { x: 26, y: 100 },
  ],
  anchor: { x: 240, y: 147 },
} as const;

export const grassJoiningEdges = grassTop.corners.map((start, index, corners) => {
  const end = corners[(index + 1) % corners.length];
  return { start, end, midpoint: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 } };
});

const [, upperRight, , front, , upperLeft] = grassTop.corners;
export function grassTileOrigin(col: number, row: number) {
  return {
    x: (col + (row & 1) / 2) * (upperRight.x - upperLeft.x),
    y: row * (front.y - upperRight.y),
  };
}
