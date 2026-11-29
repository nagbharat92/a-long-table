import { el } from '../pilot/ui';
import { APPROVED_LIGHTING_V2, LIGHT_COLORS, type LightingV2Settings } from '../lighting-v2/settings';
import type { LandCamera, LandTriangle } from '../world-family/core/landform-study';
import { createSunControls } from '../world-family/sun-controls';
import { accordion, button, checkbox, selectField, slider } from './ui-kit/ui-kit.js';
import { createSunGuide, explainLightingSlider } from './lighting-panel';

type GuideView = { triangles: readonly LandTriangle[]; camera: LandCamera; oblique: boolean };
type PanelOptions = {
  signal: AbortSignal;
  settings: LightingV2Settings;
  defaults?: LightingV2Settings;
  onChange(next: LightingV2Settings): void;
};

export function createLightingV2Panel({ signal, settings, defaults = APPROVED_LIGHTING_V2, onChange }: PanelOptions) {
  const guide = createSunGuide();
  const sessionControls = el('div', 'base-coast-view-tools');
  const rows = new Map<string, HTMLLabelElement>();
  const hints = new Map<string, ReturnType<typeof explainLightingSlider>>();
  function decorate(label: string, root: HTMLLabelElement) {
    rows.set(label, root);
    hints.set(label, explainLightingSlider(label, root));
  }
  const light = createSunControls(settings.sun, sun => onChange({ ...settings, sun }), signal, {
    terrainShadows: true,
    uiKit: {
      slider(label, min, max, step, onInput) {
        const { root } = slider(label, { min, max, step, onInput, signal });
        decorate(label, root);
        return root;
      },
      button: label => {
        const control = button(label, { signal, onClick: () => onChange({
          ...settings, skyCoolness: defaults.skyCoolness, sun: { ...defaults.sun, shadowMode: settings.sun.shadowMode },
        }) });
        control.classList.add('alt-base-reset-sun');
        return control;
      },
    },
  });
  const enabled = checkbox('Sun lighting', { checked: settings.sunEnabled, signal,
    onChange: sunEnabled => onChange({ ...settings, sunEnabled }),
  });
  const color = selectField('Light color', [
    ...LIGHT_COLORS.map(({ id, label }) => [id, label] as const), ['custom', 'Custom'],
  ], { signal, onChange(value) {
    const preset = LIGHT_COLORS.find(({ id }) => id === value);
    if (preset) onChange({ ...settings, skyCoolness: preset.skyCoolness, sun: { ...settings.sun, warmth: preset.warmth } });
  } });
  color.input.querySelector<HTMLOptionElement>('option[value="custom"]')!.disabled = true;
  sessionControls.append(enabled.root, color.root);
  const shadowMode = selectField('Terrain shadows', [
    ['off', 'Off'], ['hard', 'Crisp edges'], ['contact', 'Softer farther away'],
  ], { signal, onChange(value) {
    const sun: LightingV2Settings['sun'] = value === 'hard' || value === 'contact'
      ? { ...settings.sun, shadowMode: value } : settings.sun;
    onChange({ ...settings, sun, castShadows: value !== 'off' });
  } });
  function extraSlider(label: string, key: 'skyCoolness' | 'aoStrength' | 'aoMultiplier' | 'bounceStrength',
    min: number, max: number, step: number, format: (value: number) => string) {
    const control = slider(label, { min, max, step, signal, value: settings[key], format,
      onInput: value => onChange({ ...settings, [key]: value }),
    });
    decorate(label, control.root);
    return { ...control, set(next: number, disabled: boolean) {
      control.setValue(next);
      control.input.disabled = disabled;
      control.input.setAttribute('aria-valuetext', format(next));
    } };
  }
  const sky = extraSlider('Sky coolness', 'skyCoolness', 0, 1, 0.05, value => `${Math.round(value * 100)}%`);
  const ao = extraSlider('AO strength', 'aoStrength', 0, 100, 1, value => `${value}%`);
  const boost = extraSlider('AO multiplier', 'aoMultiplier', 1, 5, 0.1, value => `${value}×`);
  const bounce = extraSlider('Bounce strength', 'bounceStrength', 0, 100, 1, value => `${value}%`);
  rows.get('Sun intensity')!.after(rows.get('Sun warmth')!);
  rows.get('Sky fill')!.after(sky.root);
  const shadows = el('div', 'p-world-stack lighting-shadows');
  shadows.setAttribute('role', 'group');
  shadows.setAttribute('aria-label', 'Cast shadows');
  const depth = rows.get('Shadow strength')!;
  depth.before(shadows);
  shadows.append(shadowMode.root, depth, rows.get('Shadow softness')!);
  const advanced = accordion('Advanced').root;
  advanced.append(boost.root);
  shadows.after(ao.root, bounce.root, advanced);

  const direction = rows.get('Sun direction')!.querySelector('input')!;
  let view: GuideView | undefined;
  function drawGuide() {
    if (!view) return;
    const text = guide.draw(view.triangles, view.camera.center, view.camera.yaw, view.oblique, settings.sun, settings.sunEnabled);
    if (direction.getAttribute('aria-valuetext') !== text) direction.setAttribute('aria-valuetext', text);
  }
  function update(next: LightingV2Settings) {
    settings = next;
    const { sun, sunEnabled, castShadows, skyCoolness, aoStrength, aoMultiplier, bounceStrength } = settings;
    const noDirect = !sunEnabled || sun.intensity === 0;
    const noFill = !sunEnabled || sun.skyFill === 0;
    enabled.input.checked = sunEnabled;
    color.input.value = LIGHT_COLORS.find(preset => preset.warmth === sun.warmth && preset.skyCoolness === skyCoolness)?.id ?? 'custom';
    color.input.disabled = noFill && noDirect;
    shadowMode.input.value = castShadows ? sun.shadowMode : 'off';
    shadowMode.input.disabled = noDirect;
    sky.set(skyCoolness, noFill);
    ao.set(aoStrength, noFill);
    boost.set(aoMultiplier, noFill || aoStrength === 0);
    bounce.set(bounceStrength, noDirect);
    light.update(sun, !sunEnabled, !castShadows || sun.intensity === 0);
    hints.get('Shadow softness')?.(!sunEnabled ? 'Turn on Sun lighting to adjust shadows.'
      : sun.intensity === 0 ? 'Add direct sunlight to see cast shadows.'
      : !castShadows ? 'Turn on Terrain shadows to adjust the edges.'
      : sun.shadowMode === 'hard' ? 'Choose Softer farther away to adjust the edges.'
      : sun.shadowStrength === 0 ? 'Increase Cast shadow depth to see the edges.' : undefined);
    hints.get('AO multiplier')?.(!sunEnabled ? 'Turn on Sun lighting to adjust recess shading.'
      : sun.skyFill === 0 ? 'Add light from the sky to see recess shading.'
      : aoStrength === 0 ? 'Turn on Recess shading first.' : undefined);
    drawGuide();
  }
  update(settings);
  return {
    guide: guide.root, sessionControls, controls: light.content, update,
    updateView(next: GuideView) { view = next; drawGuide(); },
  };
}
