import { button, element, slider } from '../ui-kit/ui-kit.js';

const fields = [
  ['wide', 'cameraWide', 'Wide framing', 50, 100, 1, 80],
  ['out', 'cameraZoomOut', 'Zoom-out time', 0.2, 5, 0.1, 1],
  ['settle', 'cameraSettle', 'Extra zoom-in time', 0.1, 5, 0.1, 0.9],
  ['wideTilt', 'wideTilt', 'Wide tilt', -10, 16, 1, 8],
  ['closeTilt', 'closeTilt', 'Close tilt', -10, 16, 1, 0],
] as const;
type Motion = Record<typeof fields[number][0], number>;
export const DEFAULT_CAMERA_MOTION: Readonly<Motion> = { wide: 80, out: 1, settle: 0.9, wideTilt: 8, closeTilt: 0 };

export function cameraClipDurations(motion: Readonly<Motion>, timing: { in: number; out: number }) {
  return {
    zoomOutStart: motion.out,
    fogInStart: timing.in / 10,
    zoomInStart: (timing.out + Math.round(motion.settle * 10)) / 10,
    fogOutStart: timing.out / 10,
  };
}

export function readCameraMotion(params: URLSearchParams): Motion {
  const result = { ...DEFAULT_CAMERA_MOTION };
  for (const [field, key, label, min, max, step] of fields) {
    const [raw, ...rest] = params.getAll(key);
    if (raw === undefined) continue;
    const value = Number(raw);
    if (rest.length || !/^-?\d+(?:\.\d)?$/.test(raw) || value < min || value > max || !Number.isInteger(value * (step === 1 ? 1 : 10))) {
      throw new Error(`${label} must be from ${min} to ${max} in steps of ${step}.`);
    }
    result[field] = value;
  }
  return result;
}

export function persistCameraMotion(params: URLSearchParams, motion: Readonly<Motion>) {
  for (const [field, key] of fields) {
    if (motion[field] === DEFAULT_CAMERA_MOTION[field]) params.delete(key);
    else params.set(key, String(motion[field]));
  }
}

export function createCameraMotionControls(initial: Motion, change: (next: Motion) => void, signal: AbortSignal) {
  const root = element('div', 'p-world-stack');
  let settings = initial;
  function update(next: Motion) {
    set(next);
    change(next);
  }
  const controls = fields.map(([field, , label, min, max, step]) => [field, slider(label, {
    min, max, step, signal,
    format: value => field === 'wide' ? `${value}% of Fit` : field.endsWith('Tilt')
      ? `${value > 0 ? '+' : ''}${value}°` : `${value.toFixed(1)} s`,
    onInput: value => update({ ...settings, [field]: value }),
  })] as const);
  const reset = button('Reset camera motion', { signal, onClick: () => update({ ...DEFAULT_CAMERA_MOTION }) });
  root.append(...controls.map(([, control]) => control.root), reset);
  function set(next: Motion) {
    settings = next;
    for (const [field, control] of controls) {
      control.setValue(next[field]);
      if (field.endsWith('Tilt')) control.input.setAttribute('aria-valuetext', next[field] === 0 ? 'Original oblique angle'
        : `${Math.abs(next[field])} degrees ${next[field] > 0 ? 'more overhead' : 'lower'}`);
    }
  }
  set(initial);
  return { root, set, setDisabled(disabled: boolean, topDown: boolean) {
    for (const [field, control] of controls) control.input.disabled = disabled || (topDown && field.endsWith('Tilt'));
    reset.disabled = disabled;
  } };
}
