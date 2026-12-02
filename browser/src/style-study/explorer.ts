import '../pilot/world-family.css';
import { action, el, section, type PilotController, type PilotShell } from '../pilot/ui';
import { mountIslandLandform } from '../world-family/island-landform';
import { styleStudyParameters } from './settings';
import { createStyleFoliage } from './foliage';
import { STYLE_CHOICES, styleFromParameters, treatmentFor } from './treatments';
import { createStyleFinish, DEFAULT_STYLE_RECIPE, hasStyleAdjustments, STYLE_FIELDS, styleRecipeFromParameters, styleRecipeParameters } from './recipe';

export async function mountStyleStudy(shell: PilotShell, parameters: URLSearchParams): Promise<PilotController> {
  shell.root.classList.add('p-world-family', 'p-style-study');
  shell.previewControls.closest('.p-settings')?.replaceWith(shell.previewControls);
  shell.root.dataset.worldVersion = 'v2';
  let style = styleFromParameters(parameters);
  let recipe = styleRecipeFromParameters(parameters);
  let redrawFinish: (() => boolean) | undefined;
  const finishDraws: (() => boolean)[] = [];
  const paletteDraws: (() => void)[] = [];
  let pending = 0, revisions = 0, draws = 0;
  let supported = false;
  const inputs: HTMLInputElement[] = [];
  const refreshers: (() => void)[] = [];
  const status = el('output', 'landform-status', 'Preparing GPU finish...');
  const strengthHelp = el('p', 'p-muted');
  strengthHelp.id = 'style-strength-help';
  status.setAttribute('role', 'status');
  shell.root.dataset.style = style;
  shell.subject.append(
    el('h1', '', 'Island style study'),
    el('p', 'p-muted', 'Four palettes. Live GPU finish across cached islands.'),
  );
  const intent = section('Visual style');
  const label = el('label', 'p-world-stack');
  const select = el('select');
  select.setAttribute('aria-label', 'Visual style');
  for (const choice of STYLE_CHOICES) {
    const option = el('option', '', choice.label);
    option.value = choice.id;
    select.append(option);
  }
  select.value = style;
  const description = el('p', 'p-muted', STYLE_CHOICES.find(choice => choice.id === style)!.description);
  description.id = 'style-description';
  description.setAttribute('aria-live', 'polite');
  select.setAttribute('aria-describedby', description.id);
  label.append(select);
  intent.append(label, description);
  let redraw: (() => void) | undefined;
  function persist(): void {
    const next = new URLSearchParams(location.hash.split('?')[1] ?? '');
    next.set('style', style);
    styleRecipeParameters(recipe).forEach((value, key) => next.set(key, value));
    history.replaceState(null, '', `#/style?${next}`);
    controller?.updateStudyParameters?.(next);
  }
  function dependencies(): void {
    const adjusted = hasStyleAdjustments(recipe);
    strengthHelp.textContent = adjusted
      ? 'Strength blends your GPU adjustments over the selected palette; it does not fade the palette itself.'
      : 'No GPU adjustments to blend. Change contrast, lightness, color strength or tone banding to enable finish strength.';
    for (const input of inputs) {
      input.disabled = !supported || (input.dataset.styleSetting === 'strength' ? !adjusted : recipe.strength === 0 && adjusted)
        || (['dither', 'scale'].includes(input.dataset.styleSetting!) && recipe.bands === 0);
    }
    select.disabled = !supported;
    reset.disabled = !supported;
  }
  function unavailable(message: string): void {
    supported = false;
    status.textContent = message;
    dependencies();
  }
  function update(): void {
    revisions++;
    dependencies();
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      persist();
      if (!supported) return;
      if (redrawFinish?.()) {
        draws++;
        shell.root.dataset.styleRevision = String(revisions);
      } else unavailable('GPU editing unavailable. This view is read-only.');
    });
  }
  select.addEventListener('change', () => {
    const previous = style;
    try {
      style = styleFromParameters(new URLSearchParams({ style: select.value }));
      redraw?.();
      recipe = { ...DEFAULT_STYLE_RECIPE };
      refreshers.forEach(refresh => refresh());
      update();
      shell.root.dataset.style = style;
      description.textContent = STYLE_CHOICES.find(choice => choice.id === style)!.description;
    } catch (cause) {
      style = previous;
      select.value = previous;
      redraw?.();
      shell.showError(cause);
    }
  }, { signal: shell.signal });
  shell.sessionControls.append(intent);
  const finish = section('GPU finish');
  const stack = el('div', 'p-world-stack');
  for (const [key, title, min, max, , step] of STYLE_FIELDS) {
    const label = el('label', 'p-slider');
    const heading = el('span', 'p-slider-heading');
    const readout = el('output');
    const input = el('input');
    input.type = 'range'; input.id = `style-${key}`;
    input.setAttribute('aria-label', title);
    input.dataset.styleSetting = key;
    if (key === 'strength') input.setAttribute('aria-describedby', strengthHelp.id);
    input.min = String(min); input.max = String(max); input.step = String(step);
    readout.htmlFor = input.id;
    const refresh = () => {
      input.value = String(recipe[key]);
      readout.value = `${Number(recipe[key].toFixed(2))}${key === 'scale' ? ' px' : ''}`;
    };
    refresh(); refreshers.push(refresh); inputs.push(input);
    input.addEventListener('input', () => {
      if (!supported || !input.reportValidity() || !Number.isFinite(input.valueAsNumber)) return;
      recipe = styleRecipeFromParameters(styleRecipeParameters({ ...recipe, [key]: input.valueAsNumber }));
      refresh(); update();
    }, { signal: shell.signal });
    heading.append(el('span', '', title), readout);
    label.append(heading, input); stack.append(label);
  }
  const reset = action('Reset style', () => {
    recipe = { ...DEFAULT_STYLE_RECIPE };
    refreshers.forEach(refresh => refresh());
    update();
  }, shell.signal);
  finish.append(stack, strengthHelp, reset, status);
  shell.toolsContent.append(finish);
  dependencies();
  const controller = await mountIslandLandform(shell, styleStudyParameters(parameters), shell.signal, '/style', createStyleFoliage, {
    current: () => treatmentFor(style),
    connect: callback => { paletteDraws.push(callback); redraw = () => paletteDraws.forEach(draw => draw()); },
    finish: createStyleFinish(() => recipe),
    connectFinish: callback => { finishDraws.push(callback); redrawFinish = () => finishDraws.map(draw => draw()).every(Boolean); },
    parameters: () => styleRecipeParameters(recipe),
  });
  const gpuCanvas = shell.stage.querySelector<HTMLCanvasElement>('.island-orbit-canvas');
  const surface = shell.stage.querySelector<HTMLCanvasElement>('[data-island-surface]');
  supported = surface?.dataset.presentation === 'webgl' && Boolean(redrawFinish?.());
  status.textContent = supported
    ? 'GPU finish active. Palettes are baked starting points; sliders update uniforms only.'
    : 'GPU editing unavailable. Use the environment view with WebGL and depth textures; this view is read-only.';
  dependencies();
  gpuCanvas?.addEventListener('webglcontextlost', () => unavailable('GPU context lost. Editing is disabled; reload to retry. Your recipe is saved in the URL.'), { signal: shell.signal });
  persist();
  shell.signal.addEventListener('abort', () => cancelAnimationFrame(pending), { once: true });
  return {
    destroy() { cancelAnimationFrame(pending); controller.destroy(); },
    snapshot: () => ({
      ...controller.snapshot?.() as object,
      style, styleRecipe: { ...recipe }, styleRevisions: revisions, styleDraws: draws,
      styleRenderer: supported ? 'gpu' : 'unsupported',
    }),
  };
}
