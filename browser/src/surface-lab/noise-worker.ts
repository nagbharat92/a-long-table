import type { Address } from '../geometry-lab/geometry';
import { buildNoiseAtlas, type NoiseAtlas, type NoiseSettings, type NoiseSpace } from './noise';

export type NoiseRequest = { space: NoiseSpace; settings: NoiseSettings; addresses: readonly Address[]; draft: boolean };
export type NoiseResponse = { atlas: NoiseAtlas; generationMs: number } | { error: string };

self.addEventListener('message', ({ data }: MessageEvent<NoiseRequest>) => {
  try {
    const start = performance.now();
    const atlas = buildNoiseAtlas(data.space, data.settings, data.addresses, data.draft ? 20 : 96);
    globalThis.postMessage({ atlas, generationMs: performance.now() - start } satisfies NoiseResponse,
      { transfer: [atlas.samples.buffer] });
  } catch (error) {
    globalThis.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies NoiseResponse);
  }
});
