export function controlPosition(value: number, min: number, max: number, logarithmic = false): number {
  return 100 * (logarithmic ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min));
}

export function controlValue(position: number, min: number, max: number, logarithmic = false): number {
  const fraction = position / 100;
  return Number((logarithmic ? min * (max / min) ** fraction : min + (max - min) * fraction).toFixed(6));
}

export const SHELF_SIZE_CONTROLS = new Set(['shelfScale', 'warpScale', 'channelScale', 'detailScale', 'channelStretch']);
export const WATER_SIZE_CONTROLS = new Set(['noiseScale', 'waveScale']);
