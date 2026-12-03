type Point = { x: number; y: number };
type Frame = Point & { scale: number };

export const sailCameraThreshold = 6;

export function gameplayCamera() {
  let current: Frame | undefined;
  let previous = 0;
  let cruiseScale: number | undefined;
  return {
    frame(neutral: Frame, required: readonly Point[], focus: Point | undefined,
      width: number, height: number, now: number, immediate: boolean, hold = false, cruising = false): Frame {
      const padding = Math.min(20, width / 12, height / 12);
      const halfWidth = width / 2 - padding, halfHeight = height / 2 - padding;
      const left = Math.min(...required.map(p => p.x)), right = Math.max(...required.map(p => p.x));
      const top = Math.min(...required.map(p => p.y)), bottom = Math.max(...required.map(p => p.y));
      const fit = Math.min(2 * halfWidth / (right - left), 2 * halfHeight / (bottom - top));
      cruiseScale = cruising ? cruiseScale ?? (current?.scale ?? neutral.scale) * .94 : undefined;
      const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
      const goalScale = Math.min(cruiseScale ?? neutral.scale * (focus ? 1.08 : 1), fit);
      const biasX = neutral.x + (focus ? (focus.x - neutral.x) * .28 : 0);
      const biasY = neutral.y + (focus ? (focus.y - neutral.y) * .28 : 0);
      const goalX = clamp(biasX, right - halfWidth / goalScale, left + halfWidth / goalScale);
      const goalY = clamp(biasY, bottom - halfHeight / goalScale, top + halfHeight / goalScale);
      const fitsCurrent = current && Math.max(right - current.x, current.x - left) * current.scale <= width / 2
        && Math.max(bottom - current.y, current.y - top) * current.scale <= height / 2;
      const blend = !current ? 1 : hold && fitsCurrent ? 0 : immediate ? 1
        : 1 - Math.exp(-Math.min(50, Math.max(0, now - previous)) / 420);
      previous = now;
      const approach = (goal: number, value = goal) => value + (goal - value) * blend;
      current = {
        scale: approach(goalScale, current?.scale),
        x: approach(goalX, current?.x),
        y: approach(goalY, current?.y),
      };
      return current;
    },
  };
}
