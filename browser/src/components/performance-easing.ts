import { anticipationWeight, settlingWeight } from './performance-displacement';

export type Easing = 'legacy' | 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';
export type PerformanceEasing = {
  anticipationEasing: Easing;
  movementEasing: Easing;
  settlingEasing: Easing;
  reboundStrength: number;
};

export const defaultPerformanceEasing: Readonly<PerformanceEasing> = Object.freeze({
  anticipationEasing: 'legacy', movementEasing: 'legacy', settlingEasing: 'legacy', reboundStrength: 0,
});

export function ease(choice: Easing, t: number, legacy = anticipationWeight): number {
  switch (choice) {
    case 'linear': return t;
    case 'ease-in': return t * t;
    case 'ease-out': return t * (2 - t);
    case 'ease-in-out': return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
    default: return legacy(t);
  }
}

export function reboundAmplitude(strength: number): number {
  return Number.isFinite(strength) ? 0.25 * Math.min(1, Math.max(0, strength)) : 0;
}

export function settlingWeights(t: number, choice: Easing, strength: number) {
  const remaining = (progress: number) => choice === 'legacy' ? settlingWeight(progress) : 1 - ease(choice, progress);
  const position = remaining(t);
  const amplitude = reboundAmplitude(strength);
  if (!amplitude || t <= 0 || t >= 1) return { position, visual: position };
  // Reserve only the tail for a single lobe. The slide never uses this signed weight.
  const crossing = 1 - amplitude;
  const visual = t <= crossing ? remaining(t / crossing)
    : -amplitude * Math.sin(Math.PI * (t - crossing) / (1 - crossing)) ** 2;
  return { position, visual };
}
