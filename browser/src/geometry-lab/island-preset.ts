const rows = [
  '   rr  ',
  '  grrg ',
  ' gggrgp',
  ' ggggpp',
  ' ppppss',
  '  pssss',
  '   sss ',
];
const heights = [
  [3.5, 6],
  [2, 4.5, 3.75, 2.5],
  [1.5, 2.75, 3.25, 4.75, 2, .5],
  [.75, 1.75, 2.25, 1, .5, .25],
  [.25, .75, .5, .25, -.25, -.75],
  [0, -.25, -.75, -1.5, -2.25],
  [-1, -2.5, -4],
];

export type IslandZone = 'beach' | 'dune' | 'rock';
const zones: Record<string, IslandZone> = { p: 'beach', g: 'dune', r: 'rock', s: 'rock' };

export const islandColumns = rows.flatMap((row, j) => {
  let column = 0;
  return [...row].flatMap((mark, i) => mark === ' ' ? [] : [{
    address: { i: i - 3, j: j - 3 }, elevation: heights[j][column++], zone: zones[mark],
  }]);
});
