export const CLIFF_PALETTE = ['#757270', '#7B8083', '#8F8C8B', '#A8A6A4', '#B9B7B6'] as const;
export const SEABED_PALETTE = ['#444D5F', '#5A6272', '#646C7D', '#717F7F', '#99A0A3'] as const;
export const BEACH_PALETTE = ['#84736A', '#A18B7D', '#BDA797', '#D8C4B1', '#EFE1CF'] as const;

export const TEXTURE_PALETTES = [
  { name: 'Green ground', colors: ['#445231', '#5C6E3D', '#88975C', '#C1BEA1', '#DDD8BC'] },
  { name: 'Sea bed', colors: SEABED_PALETTE },
  { name: 'Yellow plains', colors: ['#A29538', '#B7A54B', '#D9BA5D', '#E7D6A4', '#F2EBDF'] },
  { name: 'Forest greens', colors: ['#080813', '#1C231B', '#2F3C23', '#49573A'] },
  { name: 'Cliff faces', colors: CLIFF_PALETTE },
  { name: 'Beach', colors: BEACH_PALETTE },
] as const;
