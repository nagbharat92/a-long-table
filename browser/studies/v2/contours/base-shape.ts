export type IslandMask = Readonly<{
  type: 'mask';
  seed: number;
  width: number;
  height: number;
  step: number;
  origin: Readonly<{ x: number; y: number }>;
  samples: Uint8Array;
  outline: readonly Float32Array[];
}>;

export type CoastDistance = Readonly<Omit<IslandMask, 'type' | 'samples' | 'outline'> & {
  type: 'distance';
  samples: Float32Array;
}>;

export type IslandGuides = Readonly<{
  type: 'guides';
  inland: Float32Array;
  cliffs: Float32Array;
  crest: Float32Array;
  secondary: Float32Array;
  valley?: Float32Array;
}>;

export type ContourNodeSource = Readonly<{
  mask: IslandMask;
  guideFieldBackend?: 'webgl2' | 'cpu';
  distance?: CoastDistance;
  guides?: IslandGuides;
  noise?: ScalarPreview;
  directionalHeight?: ScalarPreview;
  erosion?: Readonly<Record<'flow' | 'wear' | 'deposits', ScalarPreview>>;
  output?: ScalarPreview;
}>;

export type ScalarPreview = Readonly<{
  samples: Float32Array; width: number; height: number; step: number;
  origin: IslandMask['origin']; displayMax: number;
}>;

export function baseShape(
  seed: number, width: number, height: number, step: number, origin: IslandMask['origin'],
  onLand: (x: number, y: number) => boolean, outline: IslandMask['outline'],
): IslandMask {
  const samples = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    samples[y * width + x] = Number(onLand((x + 0.5) * step, (y + 0.5) * step));
  }
  return { type: 'mask', seed, width, height, step, origin, samples, outline };
}
