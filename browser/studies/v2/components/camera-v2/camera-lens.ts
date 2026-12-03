import { button, element, selectField, slider } from '../ui-kit/ui-kit.js';

const sensorWidth = 36;
const referenceLens = 70;
const modes = [['orthographic', 'Orthographic'], ['perspective', 'Perspective']] as const;
const fields = [
  ['focalLength', 'cameraLens', 'Focal length', 28, 135, referenceLens, ' mm'],
  ['distance', 'cameraDistance', 'Camera distance', 65, 160, 100, '%'],
  ['framing', 'cameraFraming', 'Orthographic framing', 65, 160, 100, '% of Fit'],
  ['x', 'cameraX', 'Camera X', -96, 96, 0, ' u'],
  ['y', 'cameraY', 'Camera Y', -96, 96, 0, ' u'],
  ['zoomOffset', 'zoomOffset', 'Zoom offset', -50, 50, 20, '%'],
] as const;
type Lens = Record<typeof fields[number][0], number> & { mode: typeof modes[number][0] };
export const DEFAULT_CAMERA_LENS: Readonly<Lens> = Object.freeze({
  mode: 'perspective', focalLength: referenceLens, distance: 100, framing: 100, x: 0, y: 0, zoomOffset: 20,
});
const defaults = DEFAULT_CAMERA_LENS;

export function readCameraLens(params: URLSearchParams): Lens {
  const [mode = defaults.mode, ...extra] = params.getAll('cameraProjection');
  if (extra.length || (mode !== 'orthographic' && mode !== 'perspective')) throw new Error('Invalid camera projection.');
  const settings: Lens = { ...defaults, mode };
  for (const [field, key, label, min, max] of fields) {
    const [raw, ...rest] = params.getAll(key);
    if (raw === undefined) continue;
    const value = Number(raw);
    if (rest.length || !/^-?\d+$/.test(raw) || value < min || value > max) throw new Error(`${label} must be ${min} to ${max}.`);
    settings[field] = value;
  }
  return settings;
}

export function persistCameraLens(params: URLSearchParams, settings: Lens) {
  if (settings.mode === defaults.mode) params.delete('cameraProjection');
  else params.set('cameraProjection', settings.mode);
  for (const [field, key] of fields) {
    if (settings[field] === defaults[field]) params.delete(key);
    else params.set(key, String(settings[field]));
  }
}

export function perspectiveLens(settings: Lens, frameWidth: number) {
  if (settings.mode !== 'perspective') return undefined;
  return {
    focal: frameWidth * settings.focalLength / sensorWidth,
    distance: frameWidth * referenceLens / sensorWidth / (0.85 * Math.SQRT2) * settings.distance / 100,
  };
}

export function createCameraLensControls(initial: Lens, change: (settings: Lens) => void, signal: AbortSignal) {
  const root = element('div', 'p-world-stack');
  let settings = initial, disabled = false, topDown = false;
  const mode = selectField('Projection', modes, { signal, onChange(value) {
    if (value === 'orthographic' || value === 'perspective') update({ ...settings, mode: value });
  } });
  const controls = fields.map(([field, , label, min, max, , unit]) => [field, slider(label, {
    min, max, step: 1, signal, format: value => `${field === 'zoomOffset' && value > 0 ? '+' : ''}${value}${unit}`,
    onInput: value => update({ ...settings, [field]: value }),
  })] as const);
  const description = element('p', 'p-muted');
  const reset = button('Reset lens', { signal, onClick: () => update({ ...defaults }) });
  root.append(mode.root, ...controls.map(([, control]) => control.root), description, reset);
  function update(next: Lens) {
    set(next);
    change(next);
  }
  function set(next: Lens) {
    settings = next;
    mode.input.value = next.mode;
    mode.input.disabled = disabled || topDown;
    const perspective = next.mode === 'perspective';
    for (const [field, control] of controls) {
      control.setValue(next[field]);
      control.root.hidden = field === 'framing' ? perspective : (field === 'focalLength' || field === 'distance') && !perspective;
      control.input.disabled = disabled || (topDown && field !== 'zoomOffset') || control.root.hidden;
    }
    reset.disabled = disabled;
    description.textContent = topDown ? 'Top-down always uses orthographic projection.'
      : perspective ? `36 mm sensor · ${(360 / Math.PI * Math.atan(sensorWidth / (2 * next.focalLength))).toFixed(1)}° horizontal field of view at Fit. X moves sideways, Y moves vertically, and distance moves along the viewing axis (Z).`
      : 'Parallel projection. Framing changes size without changing depth.';
  }
  set(initial);
  return { root, set, setDisabled(busy: boolean, plan: boolean) { disabled = busy; topDown = plan; set(settings); } };
}
