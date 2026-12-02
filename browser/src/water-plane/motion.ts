import { BEACH_WASH_PERIOD } from '../world-family/render/island-beach-wash';
import type { WaterPlaneSettings } from './surface';

export function createWaterMotion(signal: AbortSignal, settings: () => Readonly<WaterPlaneSettings>,
  isVisible: () => boolean, redraw: () => void, waveRate: (reduced: boolean) => number) {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let animation = 0;
  let last = 0, cloudStart = 0, waveStart = 0;
  let seconds = 0, waveSeconds = 0, speed = 0;
  let cloudsRunning = false;
  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
  }
  function sync() {
    const { animate, shadows, plane, opacity, reflections } = settings();
    const active = !signal.aborted && !document.hidden && isVisible();
    const reduced = reducedMotion.matches;
    const clouds = active && !reduced && animate && (shadows || (plane && opacity > 0 && reflections));
    const waves = active ? waveRate(reduced) : 0;
    if (clouds !== cloudsRunning) cloudStart = performance.now();
    if (waves !== speed) waveStart = performance.now();
    cloudsRunning = clouds;
    speed = waves;
    if (!clouds && !waves) stop();
    else if (!animation) {
      last = performance.now();
      animation = requestAnimationFrame(tick);
    }
  }
  function tick(now: number) {
    if (now - last >= 1000 / 30) {
      const step = (start: number) => Math.max(0, (now - Math.max(start, last)) / 1000);
      if (cloudsRunning) seconds = (seconds + step(cloudStart)) % 4096;
      if (speed) waveSeconds = (waveSeconds + Math.min(0.5, step(waveStart)) * speed) % BEACH_WASH_PERIOD;
      last = now;
      redraw();
    }
    if (animation) animation = requestAnimationFrame(tick);
  }
  document.addEventListener('visibilitychange', sync, { signal });
  reducedMotion.addEventListener('change', sync, { signal });
  signal.addEventListener('abort', stop, { once: true });
  return { seconds: () => seconds, waveSeconds: () => waveSeconds, sync, stop };
}
