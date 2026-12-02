import type { Point } from './grid';
import { DEFAULT_CARD_PINCH, type CardPinchSettings } from './grid-settings';

const LEAD_MS = 250;
const TRAIL_MS = 110;
const SPRING_MS = 350;
const RELEASE_MS = 270;
const PEAK = 0.62;
const OVERSHOOT = 0.12;
export const GRID_SETTLE_MS = TRAIL_MS + SPRING_MS;

const unit = (value: number) => Math.min(1, Math.max(0, value));
const ease = (value: number) => 1 - (1 - unit(value)) ** 3;
const smooth = (value: number) => { const t = unit(value); return t * t * (3 - 2 * t); };

export function focusEase(ms: number, phase: number) {
  const u = unit((ms - TRAIL_MS * phase) / SPRING_MS);
  const push = u < PEAK ? (1 + OVERSHOOT) * ease(u / PEAK) : 1 + OVERSHOOT * (1 - ease((u - PEAK) / (1 - PEAK)));
  const mix = smooth(phase * 2.5);
  return ease(ms / LEAD_MS) * (1 - mix) + push * mix;
}

export const FOCUS_GLSL = `
float focusEaseOut(float t) {
  float x = 1.0-clamp(t,0.0,1.0);
  return 1.0-x*x*x;
}
float focusEase(float ms, float phase) {
  float u = clamp((ms-${TRAIL_MS}.0*phase)/${SPRING_MS}.0,0.0,1.0);
  float push = u < ${PEAK} ? (1.0+${OVERSHOOT})*focusEaseOut(u/${PEAK})
    : 1.0+${OVERSHOOT}*(1.0-focusEaseOut((u-${PEAK})/(1.0-${PEAK})));
  return mix(focusEaseOut(ms/${LEAD_MS}.0),push,smoothstep(0.0,0.4,phase));
}`;

export const GRID_RELEASE_MS = RELEASE_MS;

export type GridFocus = {
  left: number; top: number; width: number; height: number;
  point: Point; radius: number; data: Float32Array;
};

/** Inverse map: spread sample coordinates to shrink the actual visible cells around the click. */
export function createGridFocus(
  land: Uint8Array, width: number, height: number, sites: readonly Point[], point: Point,
  previous: GridFocus | undefined, age: number, settings: Readonly<CardPinchSettings> = DEFAULT_CARD_PINCH,
): GridFocus | undefined {
  if (!sites.length) return;
  const distances = sites.map(site => Math.hypot(site.x - point.x, site.y - point.y)).sort((a, b) => a - b);
  const radius = Math.max(24, Math.min(92, distances[Math.min(3, distances.length - 1)] * 3.1)) * settings.reach / 100;
  const compression = 100 / (100 - settings.pinch) - 1;
  // Keep the inverse curve increasing even at the strongest pinch and rebound.
  const falloff = settings.falloff <= 25 ? 1.85 + 0.006 * settings.falloff : 2 + (settings.falloff - 25) * 2 / 75;
  const reach = Math.ceil(radius * 1.5);
  const x = Math.floor(point.x), y = Math.floor(point.y);
  const l = Math.max(0, x - Math.ceil(radius) - 2), r = Math.min(width, x + Math.ceil(radius) + 3);
  const t = Math.max(0, y - Math.ceil(radius) - 2), b = Math.min(height, y + Math.ceil(radius) + 3);
  const cols = r - l, rows = b - t;
  let seed = -1, nearest = Infinity;
  for (let j = Math.max(t, y - 1); j < Math.min(b, y + 2); j++) {
    for (let i = Math.max(l, x - 1); i < Math.min(r, x + 2); i++) {
      const gap = Math.hypot(i + 0.5 - point.x, j + 0.5 - point.y);
      if (land[j * width + i] && gap < nearest) {
        nearest = gap;
        seed = (j - t) * cols + i - l;
      }
    }
  }
  if (seed < 0) return;

  let left = l, top = t, right = r, bottom = b;
  if (previous) {
    for (let i = 0; i < previous.data.length; i += 4) {
      if (!previous.data[i + 2] && !previous.data[i + 3] &&
        (age >= RELEASE_MS || (!previous.data[i] && !previous.data[i + 1]))) continue;
      const col = previous.left + (i / 4) % previous.width;
      const row = previous.top + Math.floor(i / 4 / previous.width);
      left = Math.max(0, Math.min(left, col - 1)); right = Math.min(width, Math.max(right, col + 2));
      top = Math.max(0, Math.min(top, row - 1)); bottom = Math.min(height, Math.max(bottom, row + 2));
    }
  }
  const w = right - left, h = bottom - top;
  const data = new Float32Array(w * h * 4);
  if (previous) {
    const remaining = 1 - ease(age / RELEASE_MS);
    for (let j = Math.max(top, previous.top); j < Math.min(bottom, previous.top + previous.height); j++) {
      for (let i = Math.max(left, previous.left); i < Math.min(right, previous.left + previous.width); i++) {
        const from = ((j - previous.top) * previous.width + i - previous.left) * 4;
        const to = ((j - top) * w + i - left) * 4;
        const distance = Math.hypot(i + 0.5 - previous.point.x, j + 0.5 - previous.point.y);
        const gain = focusEase(age, unit(distance / previous.radius)) * smooth(distance / 0.65);
        data[to] = previous.data[from] * remaining + previous.data[from + 2] * gain;
        data[to + 1] = previous.data[from + 1] * remaining + previous.data[from + 3] * gain;
      }
    }
  }

  function dry(x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y);
    return i >= 0 && j >= 0 && i < width && j < height && land[j * width + i] !== 0;
  }

  function travel(x: number, y: number, ux: number, uy: number, desired: number) {
    // Leave room for rebound and taper before water instead of borrowing cells from the other bank.
    const buffer = desired * 0.35;
    const range = (desired + buffer) / 0.72;
    for (let d = 0.5; d <= range; d += 0.5) {
      if (dry(x + ux * d, y + uy * d)) continue;
      const limit = Math.max(0, d - 0.5) * 0.72;
      const blend = Math.max(0, 1 - Math.abs(desired - limit) / buffer);
      return Math.max(0, Math.min(desired, limit) - blend * blend * buffer / 4);
    }
    return desired;
  }

  // Follow nearby connected ground, never a shortcut across water.
  const steps = new Int16Array(cols * rows).fill(-1);
  const queue = new Int32Array(steps.length);
  let tail = 0;
  function visit(i: number, j: number, step: number) {
    const index = j * cols + i;
    if (steps[index] >= 0 || !land[(j + t) * width + i + l]) return;
    steps[index] = step;
    queue[tail++] = index;
  }
  visit(seed % cols, Math.floor(seed / cols), 0);
  for (let head = 0; head < tail; head++) {
    const index = queue[head], i = index % cols, j = Math.floor(index / cols);
    const sx = i + l + 0.5, sy = j + t + 0.5;
    const dx = sx - point.x, dy = sy - point.y;
    const radial = Math.hypot(dx, dy);
    const dist = Math.max(radial, steps[index] * 0.75);
    if (compression > 0 && radial > 0 && dist < radius) {
      const ux = dx / radial, uy = dy / radial;
      const desired = compression * radial * (1 - dist / radius) ** falloff;
      const shift = travel(sx, sy, ux, uy, desired);
      const at = ((j + t - top) * w + i + l - left) * 4;
      data[at + 2] = ux * shift;
      data[at + 3] = uy * shift;
    }
    const next = steps[index] + 1;
    if (next > reach) continue;
    if (i > 0) visit(i - 1, j, next);
    if (i + 1 < cols) visit(i + 1, j, next);
    if (j > 0) visit(i, j - 1, next);
    if (j + 1 < rows) visit(i, j + 1, next);
  }

  return { left, top, width: w, height: h, point, radius, data };
}
