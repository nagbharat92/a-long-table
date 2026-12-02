import type { createTextureLowlands } from '../../texture-study/lowlands';

type Island = ReturnType<typeof createTextureLowlands>;

export async function buildCameraIsland(seed: number, signal: AbortSignal): Promise<Island> {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./camera-island.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Island>((resolve, reject) => {
      const finish = (error?: Error, island?: Island) => {
        clearTimeout(timeout);
        signal.removeEventListener('abort', abort);
        if (error) reject(error);
        else if (island) resolve(island);
        else reject(new Error('Island generation returned no terrain.'));
      };
      const abort = () => finish(new DOMException('Island generation cancelled.', 'AbortError'));
      const timeout = setTimeout(() => finish(new Error('Island generation timed out. Try again.')), 30000);
      signal.addEventListener('abort', abort, { once: true });
      worker.onmessage = ({ data }: MessageEvent<{ island: Island } | { error: string }>) => {
        if ('error' in data) finish(new Error(`Island generation failed: ${data.error}`));
        else finish(undefined, data.island);
      };
      worker.onerror = event => finish(new Error(event.message || 'The island generation worker could not start.'));
      worker.onmessageerror = () => finish(new Error('The island generation worker could not send the terrain.'));
      try { worker.postMessage(seed); }
      catch (error) { finish(error instanceof Error ? error : new Error(String(error))); }
    });
  } finally { worker.terminate(); }
}

export function animateCameraFog(
  duration: number,
  motion: MediaQueryList,
  signal: AbortSignal,
  draw: (progress: number) => void,
): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    let request = 0;
    let start: number | undefined;
    function clean() {
      cancelAnimationFrame(request);
      document.removeEventListener('visibilitychange', skipIfNeeded);
      motion.removeEventListener('change', skipIfNeeded);
      signal.removeEventListener('abort', abort);
    }
    function abort() { clean(); reject(signal.reason); }
    function sample(progress: number) {
      try { draw(progress); }
      catch (error) { clean(); reject(error); return; }
      if (progress === 1) { clean(); resolve(); }
      else request = requestAnimationFrame(frame);
    }
    function frame(now: number) {
      start ??= now;
      sample(Math.min(1, (now - start) / duration));
    }
    function skipIfNeeded() {
      if (document.hidden || motion.matches) sample(1);
    }
    signal.addEventListener('abort', abort, { once: true });
    document.addEventListener('visibilitychange', skipIfNeeded);
    motion.addEventListener('change', skipIfNeeded);
    if (document.hidden || motion.matches) sample(1);
    else request = requestAnimationFrame(frame);
  });
}
