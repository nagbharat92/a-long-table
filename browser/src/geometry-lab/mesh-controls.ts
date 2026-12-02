import { createLabToggle } from '../pilot/lab-workspace';
import { choices, el, section, slider } from '../pilot/ui';

export type MeshDeformation = { method: 'existing' | 'mesh'; strength: number };
export type MeshView = { wire: boolean; constraints: boolean; canonicalView: boolean; extrusion: number };
export type MeshSettings = MeshDeformation & MeshView;
type Controls = Pick<MeshSettings, 'strength' | 'wire' | 'constraints'> & { method?: MeshDeformation['method'] };

export function createMeshControls(signal: AbortSignal, change: (update: Partial<Controls>) => void, full = true) {
  const element = section('Mesh deformation');
  const name = full ? 'Rendering method' : 'Composition rendering method';
  const note = el('p', 'p-muted');
  note.setAttribute('role', 'status');
  const method = choices<MeshSettings['method']>(name, [
    { value: 'existing', label: 'Existing projection' }, { value: 'mesh', label: 'Continuous mesh' },
  ], 'existing', value => change({ method: value }), signal);
  const strength = slider('Deformation strength', 0, 100, 1, 100, value => change({ strength: value / 100 }),
    signal, { resetTo: 100 });
  const input = strength.querySelector('input')!;
  const output = strength.querySelector('output')!;
  const wire = createLabToggle('Show mesh', false, value => change({ wire: value }), signal);
  const pins = createLabToggle('Show landmark constraints', false, value => change({ constraints: value }), signal);
  element.append(method.element);
  if (full) element.append(strength, wire.element, pins.element);
  element.append(note);
  return {
    element,
    strengthInput: input,
    update(state: Controls, available: boolean, message: string) {
      if (note.textContent !== message) note.textContent = message;
      const buttons = method.element.querySelectorAll('button');
      if (state.method) method.set(state.method);
      else buttons.forEach(button => button.setAttribute('aria-pressed', 'false'));
      buttons[1].disabled = !available;
      input.disabled = wire.input.disabled = pins.input.disabled = !available || state.method !== 'mesh';
      input.value = String(Math.round(state.strength * 100));
      output.value = `${input.value}%`;
      input.setAttribute('aria-valuetext', output.value);
      wire.input.checked = state.wire;
      pins.input.checked = state.constraints;
    },
  };
}
