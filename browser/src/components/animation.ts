export function animationFrame(animation: { frames: readonly number[]; durations: readonly number[] }, elapsed: number) {
  const duration = animation.durations.reduce((sum, frame) => sum + frame, 0);
  let time = ((elapsed % duration) + duration) % duration;
  for (let i = 0; i < animation.frames.length; i++) {
    if (time < animation.durations[i]) return i;
    time -= animation.durations[i];
  }
  return 0;
}
export const ENVIRONMENT_LOOP_MS = 1200;

export function environmentLoopTime(elapsed: number, durations: readonly number[]) {
  const sourceLoop = durations.reduce((total, duration) => total + duration, 0);
  const phase = ((elapsed % ENVIRONMENT_LOOP_MS) + ENVIRONMENT_LOOP_MS) % ENVIRONMENT_LOOP_MS;
  return phase * sourceLoop / ENVIRONMENT_LOOP_MS;
}
