export const GRID_DENSITY = { min: 30, max: 360, initial: 298 } as const;
export const GRID_PINCH = {
  pinch: { min: 0, max: 70, initial: 40, param: 'cardPinch' },
  reach: { min: 50, max: 150, initial: 150, param: 'cardPinchReach' },
  falloff: { min: 0, max: 100, initial: 100, param: 'cardPinchFalloff' },
} as const;

export type CardGridSettings = { density: number };
export type CardPinchSettings = { [K in keyof typeof GRID_PINCH]: number };
export const DEFAULT_CARD_GRID: Readonly<CardGridSettings> = { density: GRID_DENSITY.initial };
export const DEFAULT_CARD_PINCH: Readonly<CardPinchSettings> = {
  pinch: GRID_PINCH.pinch.initial, reach: GRID_PINCH.reach.initial, falloff: GRID_PINCH.falloff.initial,
};

function readPercent(raw: string | null, { min, max, initial }: { min: number; max: number; initial: number }): number {
  return raw !== null && /^\d{1,3}$/.test(raw) ? Math.min(max, Math.max(min, Number(raw))) : initial;
}

export function readCardGrid(params: URLSearchParams): CardGridSettings {
  return { density: readPercent(params.get('cardDensity'), GRID_DENSITY) };
}

export function persistCardGrid(params: URLSearchParams, settings: Readonly<CardGridSettings>) {
  params.delete('cardVariation');
  params.delete('cardCoastFit');
  if (settings.density === GRID_DENSITY.initial) params.delete('cardDensity');
  else params.set('cardDensity', String(settings.density));
}

export function readCardPinch(params: URLSearchParams): CardPinchSettings {
  const { pinch, reach, falloff } = GRID_PINCH;
  return {
    pinch: readPercent(params.get(pinch.param), pinch),
    reach: readPercent(params.get(reach.param), reach),
    falloff: readPercent(params.get(falloff.param), falloff),
  };
}

export function persistCardPinch(params: URLSearchParams, settings: Readonly<CardPinchSettings>) {
  for (const key of ['pinch', 'reach', 'falloff'] as const) {
    const { initial, param } = GRID_PINCH[key];
    if (settings[key] === initial) params.delete(param);
    else params.set(param, String(settings[key]));
  }
}
