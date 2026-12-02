export const DEFAULT_GROUND_COLOR = '#88975c';
export type GroundColorRgb = readonly [number, number, number];

export function groundColorFromParameters(params: URLSearchParams): string {
  const [color = DEFAULT_GROUND_COLOR, ...duplicates] = params.getAll('textureColor');
  if (duplicates.length) throw new Error('Duplicate textureColor.');
  if (!/^#[a-f\d]{6}$/i.test(color)) throw new Error('Invalid textureColor.');
  return color.toLowerCase();
}

export function groundColorRgb(color: string): GroundColorRgb {
  const hex = (start: number) => parseInt(color.slice(start, start + 2), 16);
  return [hex(1), hex(3), hex(5)];
}

export function ditherFromParameters(params: URLSearchParams): boolean {
  const [value = '1', ...duplicates] = params.getAll('textureDither');
  if (duplicates.length) throw new Error('Duplicate textureDither.');
  if (value !== '0' && value !== '1') throw new Error('Invalid textureDither.');
  return value === '1';
}
