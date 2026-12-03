import { button, element } from '../ui-kit/ui-kit.js';
import './camera-timeline.css';

const maxDelay = 2;
const step = 0.05;
const fields = [
  ['zoomOutStart', 'zoomOutAt', 'Zoom out'],
  ['fogInStart', 'fogInAt', 'Fog in'],
  ['zoomInStart', 'zoomInAt', 'Zoom in'],
  ['fogOutStart', 'fogOutAt', 'Fog out'],
] as const;
type Clip = typeof fields[number][0];
type Starts = Record<Clip, number>;
type Lengths = Record<Clip, number>;
export const DEFAULT_CAMERA_TIMELINE: Readonly<Starts> = { zoomOutStart: 0, fogInStart: 0.2, zoomInStart: 0, fogOutStart: 0 };
const defaults = DEFAULT_CAMERA_TIMELINE;

export function readCameraTimeline(params: URLSearchParams): Starts {
  const starts = { ...defaults };
  for (const [clip, key, label] of fields) {
    const [raw, ...rest] = params.getAll(key);
    if (raw === undefined) continue;
    const seconds = Number(raw);
    if (rest.length || !/^\d+(?:\.\d{1,2})?$/.test(raw) || seconds > maxDelay || Math.round(seconds * 100) % 5 !== 0) {
      throw new Error(`${label} start must be 0 to ${maxDelay} seconds in ${step}-second steps.`);
    }
    starts[clip] = seconds;
  }
  return starts;
}

export function persistCameraTimeline(params: URLSearchParams, starts: Starts) {
  for (const [clip, key] of fields) {
    if (starts[clip] === defaults[clip]) params.delete(key);
    else params.set(key, String(starts[clip]));
  }
}

export function fogBuildProgress(progress: number): number {
  // Gather slowly, thicken in the back half, and arrive at full cover without a hard stop.
  return progress ** 3 * (4 - 3 * progress);
}

export function createCameraTimeline(initial: Starts, lengths: Lengths, change: (starts: Starts) => void, signal: AbortSignal) {
  const root = element('div', 'camera-timeline');
  let starts = initial;
  let disabled = false;
  const seconds = (value: number) => `${Number(value.toFixed(2))} s`;
  root.append(element('p', 'camera-timeline-hint', 'Drag each bar to set its start time. Bar length shows duration.'));

  function move(clip: Clip, value: number) {
    const next = Math.max(0, Math.min(maxDelay, Math.round(value * 20) / 20));
    if (next === starts[clip]) return;
    starts = { ...starts, [clip]: next };
    draw();
    change(starts);
  }

  const phases = [
    { title: 'Before swap', clips: fields.slice(0, 2) },
    { title: 'After swap', clips: fields.slice(2) },
  ].map(({ title, clips }) => {
    const group = element('div', 'camera-timeline-phase');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', title);
    const end = element('span', 'camera-timeline-end');
    const header = element('div', 'camera-timeline-header');
    header.append(element('strong', '', title), end);
    group.append(header);
    const rows = clips.map(([clip, , label]) => {
      const row = element('div', 'camera-timeline-row');
      const readout = element('span', 'camera-timeline-readout');
      const header = element('div', 'camera-timeline-header');
      header.append(element('span', '', label), readout);
      const rail = element('div', 'camera-timeline-rail');
      const bar = element('div', `camera-timeline-bar ${clip.startsWith('fog') ? 'is-fog' : 'is-zoom'}`);
      bar.setAttribute('role', 'slider');
      bar.setAttribute('aria-label', `${label} start`);
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', String(maxDelay));
      rail.append(bar);
      row.append(header, rail);
      group.append(row);
      let scale = 1;
      let drag: { pointer: number; x: number; start: number; secondsPerPixel: number } | undefined;
      bar.addEventListener('pointerdown', event => {
        if (disabled || drag || event.button !== 0) return;
        const width = rail.getBoundingClientRect().width;
        if (!width) return;
        bar.focus({ preventScroll: true });
        bar.setPointerCapture(event.pointerId);
        drag = { pointer: event.pointerId, x: event.clientX, start: starts[clip], secondsPerPixel: scale / width };
      }, { signal });
      bar.addEventListener('pointermove', event => {
        if (!disabled && drag?.pointer === event.pointerId) move(clip, drag.start + (event.clientX - drag.x) * drag.secondsPerPixel);
      }, { signal });
      bar.addEventListener('lostpointercapture', event => {
        if (drag?.pointer === event.pointerId) drag = undefined;
      }, { signal });
      bar.addEventListener('keydown', event => {
        if (disabled) return;
        const keys = new Map([
          ['ArrowLeft', starts[clip] - step], ['ArrowDown', starts[clip] - step],
          ['ArrowRight', starts[clip] + step], ['ArrowUp', starts[clip] + step],
          ['PageDown', starts[clip] - 0.25], ['PageUp', starts[clip] + 0.25],
          ['Home', 0], ['End', maxDelay],
        ]);
        const value = keys.get(event.key);
        if (value === undefined) return;
        event.preventDefault();
        move(clip, value);
      }, { signal });
      return { clip, draw(duration: number) {
        scale = duration;
        bar.tabIndex = disabled ? -1 : 0;
        bar.setAttribute('aria-disabled', String(disabled));
        bar.setAttribute('aria-valuenow', String(starts[clip]));
        bar.setAttribute('aria-valuetext', `${seconds(starts[clip])} start, ${seconds(lengths[clip])} duration`);
        bar.style.left = `${100 * starts[clip] / duration}%`;
        bar.style.width = `${100 * lengths[clip] / duration}%`;
        readout.textContent = `${seconds(starts[clip])} start · ${seconds(lengths[clip])} long`;
      } };
    });
    root.append(group);
    return { end, rows };
  });
  const reset = button('Reset clip positions', { signal, onClick() {
    starts = { ...defaults };
    draw();
    change(starts);
  } });
  root.append(reset);
  function draw() {
    for (const { end, rows } of phases) {
      const duration = Math.max(...rows.map(({ clip }) => lengths[clip])) + maxDelay;
      end.textContent = `0–${seconds(duration)}`;
      rows.forEach(row => row.draw(duration));
    }
  }
  draw();
  return {
    root,
    set(next: Starts, nextLengths: Lengths) { starts = next; lengths = nextLengths; draw(); },
    setDisabled(next: boolean) { disabled = next; reset.disabled = next; draw(); },
  };
}
