import { createTextureLowlands } from '../../texture-study/lowlands';

self.onmessage = ({ data }: MessageEvent<number>) => {
  try {
    self.postMessage({ island: createTextureLowlands(data) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
