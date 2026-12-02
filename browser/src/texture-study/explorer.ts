import '../pilot/world-family.css';
import './scene.css';
import { action, el, slider, type PilotController, type PilotShell } from '../pilot/ui';
import { BEACH_COLORS, BEACH_FIELDS, BEACH_STYLES, DEFAULT_BEACH_SETTINGS, beachColorVisible, beachSettingsFromParameters, beachStyleFromParameters, persistBeachSettings } from './beach-settings';
import { CLIFF_FIELDS, CLIFF_LAYER_RANGES, DEFAULT_CLIFF_SETTINGS, cliffEdgeAccentsFromParameters, cliffParameters, cliffSettingsFromParameters, implicitCliffMode, type CliffSettings } from './cliff-settings';
import { TEXTURE_PALETTES } from './palettes';
import { mountTextureScene } from './scene';
import { DEFAULT_SEABED_SETTINGS, SEABED_COLORS, SEABED_FIELDS, persistSeabedSettings, seabedSettingsFromParameters } from './seabed-settings';
import { TEXTURE_LIGHTING, ditherFromParameters, groundColorFromParameters, groundColorRgb, lightingFromParameters } from './settings';
import { persistWaterPlane, waterPlaneFromParameters } from './water-plane';

function paletteReference() {
  const section = el('section', 'texture-palettes');
  const liveSwatches = { 'Sea bed': [], Beach: [] } as Record<'Sea bed' | 'Beach', { swatch: HTMLElement; chip: HTMLElement; code: HTMLElement }[]>;
  const heading = el('h2', 'p-label', 'Palettes');
  heading.id = 'texture-palettes-heading';
  section.setAttribute('aria-labelledby', heading.id);
  section.append(heading);
  for (const { name, colors } of TEXTURE_PALETTES) {
    const group = el('div', 'texture-palette');
    const row = el('ol', 'texture-palette-row');
    row.setAttribute('role', 'list');
    row.setAttribute('aria-label', name);
    for (const hex of name === 'Beach' ? DEFAULT_BEACH_SETTINGS.colors : colors) {
      const swatch = el('li', 'texture-swatch');
      const chip = el('span', 'texture-swatch-chip');
      chip.style.backgroundColor = hex;
      chip.setAttribute('aria-hidden', 'true');
      const code = el('code', '', hex);
      swatch.append(chip, code);
      if (name === 'Sea bed' || name === 'Beach') liveSwatches[name].push({ swatch, chip, code });
      row.append(swatch);
    }
    group.append(el('h3', '', name), row);
    section.append(group);
  }
  return {
    section,
    setColors(name: keyof typeof liveSwatches, colors: readonly string[], visible?: (index: number) => boolean) {
      liveSwatches[name].forEach(({ swatch, chip, code }, index) => {
        swatch.hidden = visible ? !visible(index) : false;
        chip.style.backgroundColor = colors[index];
        code.textContent = colors[index];
      });
    },
  };
}

type PaletteMaterial<Field extends string> = Record<Field, number> & { colors: readonly string[] };
function presetSelect<Key extends string>(name: string, choices: readonly (readonly [Key, string])[], initial: Key,
  changed: (key: Key) => void, signal: AbortSignal) {
  const label = el('label', 'texture-preset', name);
  const input = el('select');
  for (const [key, name] of choices) {
    const option = el('option', '', name);
    option.value = key;
    input.append(option);
  }
  input.value = initial;
  input.addEventListener('change', () => {
    const option = choices.find(([key]) => key === input.value);
    if (option) changed(option[0]);
  }, { signal });
  label.append(input);
  return { label, input };
}

function paletteControls<Field extends string>(shell: PilotShell, options: {
  title: string;
  reset: string;
  colorLegend: string | (() => string);
  colorNames: readonly (readonly [string, string])[];
  preset?: ReturnType<typeof presetSelect>;
  colorVisible?: (index: number) => boolean;
  groups: readonly {
    name: string;
    description?: string;
    fields: readonly (readonly [Field, string, number, number])[];
  }[];
  initial: PaletteMaterial<Field>;
  defaults: Readonly<PaletteMaterial<Field>>;
  ditherEnabled: () => boolean;
  changed: () => void;
}) {
  let settings = options.initial;
  const { signal } = shell;
  const panel = el('details', 'texture-cliff-controls');
  const body = el('div', 'texture-cliff-body');
  const colors = el('fieldset');
  colors.className = 'texture-material-fields';
  const legend = el('legend');
  colors.append(legend);
  const inputs = options.colorNames.map(([, name], index) => {
    const label = el('label', 'texture-material-color');
    const input = el('input');
    input.type = 'color';
    label.append(el('span', '', name), input);
    colors.append(label);
    input.addEventListener('input', () => {
      settings.colors = settings.colors.map((color, i) => i === index ? input.value.toUpperCase() : color);
      options.changed();
    }, { signal });
    return { label, input };
  });
  if (options.preset) body.append(options.preset.label);
  body.append(colors);
  const sliders = options.groups.flatMap(group => {
    const fields = el('fieldset');
    fields.className = 'texture-material-fields';
    fields.append(el('legend', '', group.name));
    if (group.description) fields.append(el('p', 'p-muted', group.description));
    body.append(fields);
    return group.fields.map(([field, name, min, max]) => {
      const row = slider(name, min, max, 1, settings[field], value => {
        settings = { ...settings, [field]: value };
        sync();
        options.changed();
      }, signal);
      fields.append(row);
      return { field, input: row.querySelector('input')!, output: row.querySelector('output')! };
    });
  });
  const reset = action(options.reset, () => {
    settings = { ...options.defaults };
    sync();
    options.changed();
  }, signal);
  let unavailable = false;
  function sync() {
    legend.textContent = typeof options.colorLegend === 'function' ? options.colorLegend() : options.colorLegend;
    if (options.preset) options.preset.input.disabled = unavailable;
    inputs.forEach(({ label, input }, index) => {
      label.hidden = options.colorVisible ? !options.colorVisible(index) : false;
      input.value = settings.colors[index];
      input.disabled = unavailable || label.hidden;
    });
    for (const { field, input, output } of sliders) {
      input.value = String(settings[field]);
      output.value = input.value;
      input.disabled = unavailable || (field === 'dither' && !options.ditherEnabled());
    }
    reset.disabled = unavailable;
  }
  body.append(reset);
  panel.append(el('summary', 'p-label', options.title), body);
  sync();
  return {
    panel,
    current: () => settings,
    sync,
    disable() { unavailable = true; sync(); },
  };
}

function darkeningHeightText(value: number): string {
  const distance = Math.abs(value);
  return distance === 0 ? 'Beach level' : `${distance} ${distance === 1 ? 'unit' : 'units'} ${value < 0 ? 'below' : 'above'} beach level`;
}

function cliffLayerControls(body: HTMLElement, current: () => CliffSettings['layers'],
  change: (layers: CliffSettings['layers']) => void, signal: AbortSignal) {
  const groups: HTMLFieldSetElement[] = [];
  const syncFields: (() => void)[] = [];
  const fieldset = (name: string) => {
    const group = el('fieldset');
    group.append(el('legend', '', name));
    body.append(group);
    groups.push(group);
    return group;
  };
  function color(group: HTMLElement, name: string, value: () => string, onInput: (color: string) => void) {
    const label = el('label', 'texture-material-color');
    const input = el('input');
    input.type = 'color';
    label.append(el('span', '', name), input);
    group.append(label);
    input.addEventListener('input', () => onInput(input.value.toUpperCase()), { signal });
    syncFields.push(() => { input.value = value(); });
  }
  function range(group: HTMLElement, name: string, bounds: readonly [number, number, number],
    value: () => number, onInput: (value: number) => void, valueText?: (value: number) => string) {
    const [min, max, step] = bounds;
    const row = slider(name, min, max, step, value(), newValue => {
      describeValue(newValue);
      onInput(newValue);
    }, signal);
    const input = row.querySelector('input')!, output = row.querySelector('output')!;
    function describeValue(value: number) {
      if (!valueText) return;
      output.value = valueText(value);
      input.setAttribute('aria-valuetext', output.value);
    }
    group.append(row);
    syncFields.push(() => {
      const steps = (value() - min) / step;
      input.step = Math.abs(steps - Math.round(steps)) < 1e-6 ? String(step) : 'any';
      input.value = String(value());
      output.value = input.value;
      describeValue(input.valueAsNumber);
    });
  }
  const { count, seed, contrast, bandNoise, darkeningHeight, darkeningOpacity } = CLIFF_LAYER_RANGES;
  const stone = fieldset('Rock bands');
  color(stone, 'Base rock color', () => current().baseColor, baseColor => change({ ...current(), baseColor }));
  range(stone, 'Band count', count, () => current().count, count => change({ ...current(), count }));
  const seedLabel = el('label', 'texture-material-color');
  const seedInput = el('input');
  seedInput.type = 'number';
  [seedInput.min, seedInput.max, seedInput.step] = seed.map(String);
  seedLabel.append(el('span', '', 'Band seed'), seedInput);
  stone.append(seedLabel);
  const syncSeed = () => { seedInput.value = String(current().seed); };
  syncFields.push(syncSeed);
  seedInput.addEventListener('input', () => {
    if (seedInput.value && seedInput.validity.valid) change({ ...current(), seed: seedInput.valueAsNumber });
  }, { signal });
  seedInput.addEventListener('blur', syncSeed, { signal });
  range(stone, 'Band contrast (%)', contrast, () => current().contrast, contrast => change({ ...current(), contrast }));
  range(stone, 'Band noise (%)', bandNoise, () => current().bandNoise, bandNoise => change({ ...current(), bandNoise }));

  const waterline = fieldset('Waterline');
  range(waterline, 'Darkening height', darkeningHeight, () => current().darkeningHeight,
    darkeningHeight => change({ ...current(), darkeningHeight }), darkeningHeightText);
  range(waterline, 'Darkening opacity (%)', darkeningOpacity, () => current().darkeningOpacity,
    darkeningOpacity => change({ ...current(), darkeningOpacity }));
  return {
    sync(visible: boolean, disabled: boolean) {
      groups.forEach(group => { group.hidden = !visible; group.disabled = disabled || !visible; });
      syncFields.forEach(sync => sync());
    },
  };
}

function cliffControls(shell: PilotShell, parameters: URLSearchParams, changed: () => void) {
  let settings = cliffSettingsFromParameters(parameters);
  const defaults = cliffParameters(DEFAULT_CLIFF_SETTINGS);
  const panel = el('details', 'texture-cliff-controls');
  panel.append(el('summary', 'p-label', 'Cliff material'));
  const body = el('div', 'texture-cliff-body');
  const description = el('p', 'p-muted', 'Relief height changes the shading, not the cliff shape.');
  const toggleLabel = el('label', 'landform-checkbox');
  const toggle = el('input');
  toggle.type = 'checkbox';
  const enabled = parameters.getAll('textureCliffs');
  if (enabled.length > 1 || (enabled[0] !== undefined && !['0', '1'].includes(enabled[0]))) {
    throw new Error('Invalid textureCliffs. Use 0 or 1.');
  }
  toggle.checked = enabled[0] !== '0';
  toggleLabel.append(toggle, el('span', '', 'Procedural cliff material'));
  const accentsLabel = el('label', 'landform-checkbox');
  const accents = el('input');
  accents.type = 'checkbox';
  accents.checked = cliffEdgeAccentsFromParameters(parameters);
  accentsLabel.append(accents, el('span', '', 'Lit ledge accents'));
  const techniqueLabel = el('label', '', 'Technique');
  const technique = el('select');
  for (const [value, name] of [['layers', 'Horizontal layers'], ['volume', 'World-space volume'], ['tile', 'Repeating square tile']]) {
    const option = el('option', '', name);
    option.value = value;
    technique.append(option);
  }
  techniqueLabel.append(technique);
  body.append(toggleLabel, accentsLabel, techniqueLabel, description);
  let unavailable = false;
  const rows = new Map<string, { row: HTMLLabelElement; input: HTMLInputElement; output: HTMLOutputElement }>();
  const groups = new Map<string, HTMLFieldSetElement>();
  const { signal } = shell;
  const layers = cliffLayerControls(body, () => settings.layers, next => {
    settings.layers = next;
    changed();
  }, signal);
  for (const group of ['Cliff rim', 'Structure', 'Weathering', 'Waterline', 'Surface', 'Wrapping']) {
    const fieldset = el('fieldset');
    fieldset.append(el('legend', '', group));
    groups.set(group, fieldset);
    for (const [key, name, min, max, step, fieldGroup] of CLIFF_FIELDS) {
      if (fieldGroup !== group) continue;
      const row = slider(name, min, max, step, settings[key], value => {
        settings[key] = value;
        if (key === 'waterlineHeight') describeWaterlineHeight(value);
        changed();
      }, signal);
      rows.set(key, { row, input: row.querySelector('input')!, output: row.querySelector('output')! });
      fieldset.append(row);
    }
    body.append(fieldset);
  }
  const reset = action('Reset material', () => {
    settings = { ...DEFAULT_CLIFF_SETTINGS, mode: settings.mode };
    accents.checked = false;
    sync();
    changed();
  }, signal);
  body.append(reset);
  panel.append(body);

  function describeWaterlineHeight(value: number): void {
    const { input, output } = rows.get('waterlineHeight')!;
    output.value = darkeningHeightText(value);
    input.setAttribute('aria-valuetext', output.value);
  }

  function sync(): void {
    const disabled = unavailable || !toggle.checked;
    const layered = settings.mode === 'layers';
    toggle.disabled = unavailable;
    technique.value = settings.mode;
    accentsLabel.hidden = description.hidden = layered;
    accents.disabled = disabled || layered;
    technique.disabled = reset.disabled = disabled;
    layers.sync(layered, disabled);
    for (const [group, fieldset] of groups) {
      fieldset.hidden = layered && group !== 'Cliff rim';
    }
    for (const [key, , min, , step, group] of CLIFF_FIELDS) {
      const { row, input, output } = rows.get(key)!;
      const steps = (settings[key] - min) / step;
      input.step = Math.abs(steps - Math.round(steps)) < 1e-6 ? String(step) : 'any';
      input.value = String(settings[key]);
      output.value = input.value;
      if (key === 'waterlineHeight') describeWaterlineHeight(input.valueAsNumber);
      row.hidden = layered
        ? group !== 'Cliff rim'
        : settings.mode !== 'tile' && (key === 'tileSize' || key === 'blendSharpness');
      input.disabled = disabled || row.hidden;
    }
  }
  technique.addEventListener('change', () => {
    settings.mode = technique.value === 'tile' ? 'tile' : technique.value === 'volume' ? 'volume' : 'layers';
    sync();
    changed();
  }, { signal });
  toggle.addEventListener('change', () => { sync(); changed(); }, { signal });
  accents.addEventListener('change', changed, { signal });
  sync();
  return {
    panel,
    current: (): Readonly<CliffSettings> | undefined => toggle.checked ? settings : undefined,
    edgeAccents: () => accents.checked,
    snapshot: () => ({ ...settings, enabled: toggle.checked, edgeAccents: accents.checked }),
    disable() { unavailable = true; sync(); },
    persist(next: URLSearchParams) {
      if (!toggle.checked) next.set('textureCliffs', '0');
      if (accents.checked && settings.mode !== 'layers') next.set('rockEdgeAccents', '1');
      for (const [key, value] of cliffParameters(settings)) {
        if (key !== 'rockMode' && value !== defaults.get(key)) next.set(key, value);
      }
      if (settings.mode !== implicitCliffMode(next)) next.set('rockMode', settings.mode);
    },
  };
}

function waterControls(shell: PilotShell, parameters: URLSearchParams, changed: () => void) {
  const settings = waterPlaneFromParameters(parameters);
  const { signal } = shell;
  const panel = el('details', 'texture-cliff-controls');
  const body = el('div', 'texture-cliff-body');
  let unavailable = false;
  function toggle(field: 'plane' | 'shadows' | 'reflections' | 'animate', name: string) {
    const label = el('label', 'landform-checkbox');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = settings[field];
    input.addEventListener('change', () => {
      settings[field] = input.checked;
      sync();
      changed();
    }, { signal });
    label.append(input, el('span', '', name));
    return { label, input };
  }
  const plane = toggle('plane', 'Show water plane');
  const tint = el('input');
  tint.type = 'color';
  tint.value = settings.color;
  tint.addEventListener('input', () => { settings.color = tint.value.toUpperCase(); changed(); }, { signal });
  const tintLabel = el('label', 'texture-material-color');
  tintLabel.append(el('span', '', 'Surface color'), tint);
  const opacity = slider('Opacity (%)', 0, 100, 1, settings.opacity, value => {
    settings.opacity = value;
    sync();
    changed();
  }, signal);
  const shadows = toggle('shadows', 'Cloud shadows');
  const reflections = toggle('reflections', 'Cloud reflections');
  const animate = toggle('animate', 'Animate clouds');
  function sync() {
    plane.input.disabled = shadows.input.disabled = unavailable;
    tint.disabled = opacity.querySelector('input')!.disabled = unavailable || !settings.plane;
    reflections.input.disabled = unavailable || !settings.plane || settings.opacity === 0;
    animate.input.disabled = unavailable || !settings.shadows && (reflections.input.disabled || !settings.reflections);
  }
  const surface = el('fieldset', 'texture-material-fields');
  surface.append(el('legend', '', 'Surface'), plane.label, tintLabel, opacity);
  const clouds = el('fieldset', 'texture-material-fields');
  clouds.append(el('legend', '', 'Clouds'), shadows.label, reflections.label, animate.label);
  body.append(surface, clouds);
  panel.append(el('summary', 'p-label', 'Water and clouds'), body);
  sync();
  return { panel, current: () => settings, disable() { unavailable = true; sync(); } };
}

export async function mountTextureStudy(shell: PilotShell, parameters: URLSearchParams): Promise<PilotController> {
  shell.root.classList.add('p-world-family');
  shell.root.dataset.textureStudy = 'true';
  shell.subject.append(el('h1', '', 'Island textures'),
    el('p', 'p-muted', 'Ground, cliff, beach, and seabed materials.'));
  let color = groundColorFromParameters(parameters);
  let rgb = groundColorRgb(color);
  let view = parameters.get('view') ?? '0';
  let lighting = lightingFromParameters(parameters);
  let beachStyle = beachStyleFromParameters(parameters);
  let pending = 0;
  const label = el('label', 'p-slider');
  const input = el('input');
  input.type = 'color';
  input.value = color;
  input.dataset.textureSetting = 'color';
  label.append(el('span', '', 'Ground color'), input);
  const ditherLabel = el('label', 'landform-checkbox texture-dither');
  const dither = el('input');
  dither.type = 'checkbox';
  dither.checked = ditherFromParameters(parameters);
  ditherLabel.append(dither, el('span', '', 'Dither'));
  const lightingSelect = presetSelect('Lighting', TEXTURE_LIGHTING, lighting, next => {
    lighting = next;
    updateMaterial();
  }, shell.signal);
  const controls = el('div');
  controls.append(label, ditherLabel, lightingSelect.label);
  const cliffs = cliffControls(shell, parameters, updateMaterial);
  const palettes = paletteReference();
  const ditherEnabled = () => dither.checked;
  const seabed = paletteControls(shell, {
    title: 'Seabed material', reset: 'Reset seabed', colorLegend: 'Layer colors',
    colorNames: SEABED_COLORS, groups: [{ name: 'Shading (%)', fields: SEABED_FIELDS.map(([field, name, , max]) => [field, name, 0, max]) }],
    initial: seabedSettingsFromParameters(parameters), defaults: DEFAULT_SEABED_SETTINGS, ditherEnabled,
    changed() { palettes.setColors('Sea bed', seabed.current().colors); updateMaterial(); },
  });
  const sandVisible = (index: number) => beachColorVisible(beachStyle, index);
  const beachSelect = presetSelect('Sand style', BEACH_STYLES, beachStyle, next => {
    beachStyle = next;
    beach.sync();
    refreshBeach();
  }, shell.signal);
  const beach = paletteControls(shell, {
    title: 'Beach material', reset: 'Reset beach', colorLegend: () => beachStyle === 'simple' ? 'Color' : 'Wet-to-dry colors',
    preset: beachSelect, colorVisible: sandVisible,
    colorNames: BEACH_COLORS, groups: [
      { name: 'Shape', description: '0% removes sand. 100% fills each beach to its original depth.',
        fields: BEACH_FIELDS.map(([field, name, , min, max]) => [field, name, min, max]) },
    ],
    initial: beachSettingsFromParameters(parameters), defaults: DEFAULT_BEACH_SETTINGS, ditherEnabled,
    changed: refreshBeach,
  });
  function refreshBeach() {
    palettes.setColors('Beach', beach.current().colors, sandVisible);
    updateMaterial();
  }
  const water = waterControls(shell, parameters, updateMaterial);
  palettes.setColors('Sea bed', seabed.current().colors);
  palettes.setColors('Beach', beach.current().colors, sandVisible);
  shell.toolsContent.append(controls, cliffs.panel, seabed.panel, beach.panel, water.panel, palettes.section);

  function persist(): void {
    const next = new URLSearchParams({ textureColor: color, view });
    if (dither.checked) next.set('textureDither', '1');
    if (lighting !== 'current') next.set('textureLighting', lighting);
    cliffs.persist(next);
    persistSeabedSettings(next, seabed.current());
    persistBeachSettings(next, beach.current(), beachStyle);
    persistWaterPlane(next, water.current());
    history.replaceState(null, '', `#/textures?${next}`);
  }

  const scene = mountTextureScene(shell, parameters, () => rgb, ditherEnabled, cliffs.current, seabed.current, beach.current, water.current,
    () => ({ lighting, beachStyle, edgeAccents: cliffs.edgeAccents() }), next => {
    view = String(next);
    persist();
  }, () => {
    input.disabled = true;
    dither.disabled = true;
    lightingSelect.input.disabled = true;
    cliffs.disable();
    seabed.disable();
    beach.disable();
    water.disable();
  });
  function updateMaterial(): void {
    persist();
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      scene.redraw();
    });
  }
  input.addEventListener('input', () => {
    color = input.value;
    rgb = groundColorRgb(color);
    updateMaterial();
  }, { signal: shell.signal });
  dither.addEventListener('change', () => { seabed.sync(); beach.sync(); updateMaterial(); }, { signal: shell.signal });
  shell.signal.addEventListener('abort', () => cancelAnimationFrame(pending), { once: true });
  return {
    destroy() { cancelAnimationFrame(pending); scene.destroy(); },
    snapshot: () => ({ ...scene.snapshot(), textureColor: color, textureDither: dither.checked, textureLighting: lighting, cliffMaterial: cliffs.snapshot(),
      seabedMaterial: { ...seabed.current(), colors: [...seabed.current().colors] },
      beachMaterial: { ...beach.current(), style: beachStyle, colors: [...beach.current().colors] }, waterPlane: { ...water.current() } }),
  };
}
