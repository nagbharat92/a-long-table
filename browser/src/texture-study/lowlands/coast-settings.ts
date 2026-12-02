// These ranges still size the original GLSL ray marches, even with fixed v2 settings.
export const coastUnits = [4, 2, 1, 0.5] as const;
export const MAX_RELIEF_HEIGHT = 12;

export type CoastSettings = Record<
  | 'grid' | 'variation' | 'size' | 'seed'
  | 'coverage' | 'lobe' | 'reach' | 'channel' | 'beach'
  | 'relief' | 'heightScale' | 'spread' | 'pixel' | 'mesh'
  | 'taper' | 'ledge' | 'beachWidth'
  | 'shelfWidth' | 'shelfDepth' | 'shelfCount' | 'shelfFlow' | 'shelfBreakup' | 'reefCoverage' | 'reefGap',
  number
>;
