import { accordion, button, element, selectField, slider } from '../ui-kit/ui-kit.js';

type Bezier = readonly [number, number, number, number];
const curves = {
  settle: { label: 'Soft settle', points: [0.12, 0, 0.22, 1] },
  linear: { label: 'Linear', points: [0, 0, 1, 1] },
  ease: { label: 'Ease', points: [0.25, 0.1, 0.25, 1] },
  'ease-in': { label: 'Ease in', points: [0.42, 0, 1, 1] },
  'ease-out': { label: 'Ease out', points: [0, 0, 0.58, 1] },
  'ease-in-out': { label: 'Ease in-out', points: [0.42, 0, 0.58, 1] },
} as const satisfies Record<string, { label: string; points: Bezier }>;
type Preset = keyof typeof curves;
type Curve = Readonly<{ preset: Preset | 'custom'; points: Bezier }>;
const defaultCurve: Curve = { preset: 'settle', points: curves.settle.points };
const isPreset = (name: string): name is Preset => Object.hasOwn(curves, name);

export function fogClearProgress(curve: Curve, time: number) {
  if (time <= 0 || time >= 1 || curve.preset === 'linear') return Math.min(1, Math.max(0, time));
  const [x1, y1, x2, y2] = curve.points;
  const sample = (t: number, a: number, b: number) => t ** 3 + 3 * t * (1 - t) * (a * (1 - t) + b * t);
  // The curve's x coordinate is time; solve for the parameter before reading y.
  let lo = 0, hi = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (sample(mid, x1, x2) < time) lo = mid;
    else hi = mid;
  }
  return sample((lo + hi) / 2, y1, y2);
}

export const fogArrivalProgress = (time: number) => 1 - (1 - time) ** 2 * (1 + time / 2);

function readCurve(params: URLSearchParams): Curve {
  const [name, ...extra] = params.getAll('fogEaseOut');
  if (name === undefined) return defaultCurve;
  if (!extra.length && isPreset(name)) return { preset: name, points: curves[name].points };
  const points = name.split(',');
  if (!extra.length && points.length === 4 && points.every(point => /^(?:0(?:\.\d{1,2})?|1(?:\.0{1,2})?)$/.test(point))) {
    const [x1, y1, x2, y2] = points.map(Number);
    return { preset: 'custom', points: [x1, y1, x2, y2] };
  }
  throw new Error('Invalid fogEaseOut. Use a preset or four values from 0 to 1.');
}

// Store integer tenths of a second so the three controls always agree.
type FogTiming = Readonly<{ in: number; out: number; curve: Curve }>;
export const DEFAULT_FOG_TIMING: FogTiming = { in: 10, out: 15, curve: defaultCurve };
const minLeg = 2, maxLeg = 150;
const timingParameters = { in: 'fogTimeIn', out: 'fogTimeOut' } as const;
const legs = ['in', 'out'] as const;

export function readFogTiming(params: URLSearchParams): FogTiming {
  function read(leg: typeof legs[number]) {
    const name = timingParameters[leg];
    const [raw, ...rest] = params.getAll(name);
    if (raw === undefined) return DEFAULT_FOG_TIMING[leg];
    const ticks = Math.round(Number(raw) * 10);
    if (rest.length || !/^\d{1,2}(?:\.\d)?$/.test(raw) || ticks < minLeg || ticks > maxLeg) {
      throw new Error(`Invalid ${name}. Use 0.2 to 15 seconds.`);
    }
    return ticks;
  }
  return { in: read('in'), out: read('out'), curve: readCurve(params) };
}

export function persistFogTiming(params: URLSearchParams, timing: FogTiming) {
  for (const leg of legs) {
    const name = timingParameters[leg];
    if (timing[leg] === DEFAULT_FOG_TIMING[leg]) params.delete(name);
    else params.set(name, String(timing[leg] / 10));
  }
  if (timing.curve.preset === 'settle') params.delete('fogEaseOut');
  else params.set('fogEaseOut', timing.curve.preset === 'custom' ? timing.curve.points.join(',') : timing.curve.preset);
}

export function createFogTimingControls(initial: FogTiming, change: (next: FogTiming) => void, signal: AbortSignal) {
  const { root } = accordion('Fog timing');
  const body = element('div', 'p-world-stack');
  let timing = initial;
  let inShare = initial.in / (initial.in + initial.out);
  function update(next: FogTiming, keepSplit = false) {
    set(next, keepSplit);
    change(next);
  }
  const seconds = (value: number) => `${value.toFixed(1)} s`;
  function durationSlider(label: string, min: number, max: number, onInput: (ticks: number) => void) {
    const control = slider(label, {
      min: min / 10, max: max / 10, step: 0.1, format: seconds, signal,
      onInput: value => onInput(Math.round(value * 10)),
    });
    return { root: control.root, set(ticks: number) {
      control.setValue(ticks / 10);
      control.input.setAttribute('aria-valuetext', `${(ticks / 10).toFixed(1)} seconds`);
    } };
  }
  const total = durationSlider('Total time', 2 * minLeg, 2 * maxLeg, value => {
    const split = Math.round(value * inShare);
    const timeIn = Math.max(minLeg, value - maxLeg, Math.min(maxLeg, value - minLeg, split));
    update({ ...timing, in: timeIn, out: value - timeIn }, true);
  });
  const timeIn = durationSlider('Time in', minLeg, maxLeg, value => update({ ...timing, in: value }));
  const timeOut = durationSlider('Time out', minLeg, maxLeg, value => update({ ...timing, out: value }));
  const presets: [string, string][] = Object.entries(curves).map(([name, curve]) => [name, curve.label]);
  const clearing = selectField('Clearing curve', [...presets, ['custom', 'Custom']], { signal, onChange: name => {
    if (name === 'custom') update({ ...timing, curve: { preset: name, points: timing.curve.points } });
    else if (isPreset(name)) update({ ...timing, curve: { preset: name, points: curves[name].points } });
  } });
  const custom = element('div', 'p-world-stack');
  const handles = ['X1 (time)', 'Y1 (clearing)', 'X2 (time)', 'Y2 (clearing)'].map((label, index) => slider(label, {
    min: 0, max: 1, step: 0.01, format: value => value.toFixed(2), signal,
    onInput: value => {
      const points: [number, number, number, number] = [...timing.curve.points];
      points[index] = value;
      update({ ...timing, curve: { preset: 'custom', points } });
    },
  }));
  custom.append(...handles.map(control => control.root));
  const reset = button('Reset timing', { signal, onClick: () => update(DEFAULT_FOG_TIMING) });
  body.append(total.root, timeIn.root, timeOut.root, clearing.root, custom, reset);
  root.append(body);
  function set(next: FogTiming, keepSplit = false) {
    timing = next;
    if (!keepSplit) inShare = next.in / (next.in + next.out);
    total.set(next.in + next.out);
    timeIn.set(next.in);
    timeOut.set(next.out);
    clearing.input.value = next.curve.preset;
    custom.hidden = next.curve.preset !== 'custom';
    handles.forEach((control, index) => control.setValue(next.curve.points[index]));
  }
  set(initial);
  return { root, set };
}
