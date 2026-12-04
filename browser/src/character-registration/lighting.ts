import type { Vertex } from '../geometry-lab/geometry';
import { createLabAccordionSection, createLabField, createLabToggle } from '../pilot/lab-workspace';
import { measuredSlider } from '../pilot/terrain-lab-view';
import { el } from '../pilot/ui';
import type { Contact, Point } from './definition';

export type LitSprite = {
  image: ImageBitmap;
  root: Vertex;
  /** Ground height underneath the visual root; omit when the root is already on the ground. */
  groundZ?: number;
  depth: number;
  pivot: Point;
  feet: readonly Contact[];
  scale: number;
  across: number;
  anchor: Point;
  tilt?: number;
};

export type LightingSettings = {
  enabled: boolean;
  azimuth: number;
  elevation: number;
  tint: string;
  contact: { enabled: boolean; intensity: number; radius: number; softness: number };
  cast: { enabled: boolean; intensity: number; length: number; softness: number };
  occlusion: { enabled: boolean; intensity: number; radius: number; falloff: number; softness: number };
};

export const defaultLighting: LightingSettings = {
  enabled: true, azimuth: 115, elevation: 55, tint: '#332a1c',
  contact: { enabled: true, intensity: 0.46, radius: 0.17, softness: 0.68 },
  cast: { enabled: true, intensity: 0.25, length: 0.72, softness: 0.075 },
  occlusion: { enabled: true, intensity: 0.40, radius: 1.65, falloff: 1.35, softness: 0.60 },
};

export function mountLightingInspector(parent: HTMLElement, get: () => LightingSettings,
    change: (settings: LightingSettings, interactive?: boolean) => void, commit: () => void, signal: AbortSignal) {
  const syncs: (() => void)[] = [];
  function toggle(panel: HTMLElement, label: string, value: () => boolean, write: (value: boolean) => void) {
    const control = createLabToggle(label, value(), write, signal);
    panel.append(control.element);
    syncs.push(() => { control.input.checked = value(); });
  }
  const percentage = (value: number) => `${Math.round(value * 100)}%`;
  const number = (value: number) => String(Number(value.toFixed(3)));
  const degrees = (value: number) => `${value}°`;
  const units = (value: number) => `${number(value)} u`;
  function slider(panel: HTMLElement, label: string, min: number, max: number, step: number, initial: number,
      read: () => number, write: (value: number) => void, format = percentage) {
    const control = measuredSlider(label, min, max, step, initial, format, write, signal);
    const input = control.field.querySelector('input')!;
    input.addEventListener('change', commit, { signal });
    input.addEventListener('dblclick', commit, { signal });
    panel.append(control.field);
    syncs.push(() => control.set(read()));
  }
  const { element: lightSection, body: light } = createLabAccordionSection('Runtime lighting', true);
  toggle(light, 'Enable runtime lighting', () => get().enabled, enabled => change({ ...get(), enabled }));
  slider(light, 'Light azimuth', 0, 360, 1, defaultLighting.azimuth, () => get().azimuth,
    azimuth => change({ ...get(), azimuth }, true), degrees);
  slider(light, 'Light elevation', 20, 85, 1, defaultLighting.elevation, () => get().elevation,
    elevation => change({ ...get(), elevation }, true), degrees);
  const tint = el('input', 'p-character-light-tint');
  tint.type = 'color';
  tint.value = get().tint;
  tint.addEventListener('input', () => change({ ...get(), tint: tint.value }, true), { signal });
  tint.addEventListener('change', commit, { signal });
  syncs.push(() => { if (tint.value !== get().tint) tint.value = get().tint; });
  light.append(createLabField('Shadow tint', tint));
  parent.append(lightSection);

  function layer<T extends 'contact' | 'cast' | 'occlusion'>(key: T, title: string, label: string) {
    const { element, body: panel } = createLabAccordionSection(title, key === 'occlusion');
    const update = (patch: Partial<LightingSettings[T]>, interactive = false) =>
      change({ ...get(), [key]: { ...get()[key], ...patch } }, interactive);
    toggle(panel, `Enable ${label}`, () => get()[key].enabled, enabled => update({ enabled } as Partial<LightingSettings[T]>));
    parent.append(element);
    return (field: keyof LightingSettings[T] & string, caption: string,
        min: number, max: number, step: number, format?: (value: number) => string) => {
      slider(panel, caption, min, max, step, Number(defaultLighting[key][field]), () => Number(get()[key][field]),
        value => update({ [field]: value } as Partial<LightingSettings[T]>, true), format);
    };
  }
  const contact = layer('contact', 'Contact shadows', 'contact shadows');
  contact('intensity', 'Contact intensity', 0, 0.85, 0.01);
  contact('radius', 'Contact radius', 0.04, 0.28, 0.01, units);
  contact('softness', 'Contact softness', 0, 1, 0.01);
  const cast = layer('cast', 'Cast shadows', 'cast shadows');
  cast('intensity', 'Cast intensity', 0, 0.8, 0.01);
  cast('length', 'Cast length', 0, 1.5, 0.01, value => `${number(value)}×`);
  cast('softness', 'Cast softness', 0, 0.3, 0.005, units);
  const occlusion = layer('occlusion', 'Character occlusion', 'character occlusion');
  occlusion('intensity', 'Occlusion intensity', 0, 0.8, 0.01);
  occlusion('radius', 'Occlusion influence radius', 0.2, 2.5, 0.05, units);
  occlusion('falloff', 'Occlusion falloff', 0.5, 4, 0.05, number);
  occlusion('softness', 'Occlusion softness', 0, 1, 0.01);
  return () => syncs.forEach(sync => sync());
}
