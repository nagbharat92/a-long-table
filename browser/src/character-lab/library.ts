import { action, choices, el, section, slider } from '../pilot/ui';
import { viewBar } from '../pilot/view-hud';
import { createPackArt } from '../components/pack-art';
import { libraryArt, loadPackArt, type LibraryAsset, type LibraryCategory, type LibraryFamily } from '../components/pack-catalog';
import './library.css';

type Selection = { family: LibraryFamily; variant?: string; clip: string };

function artworkView(asset: LibraryAsset, bounds: [number, number], large = false) {
  const stage = el('div', large ? 'lab-art-stage lab-art-stage-large' : 'lab-art-stage');
  const fit = Math.min(large ? 3 : 2, bounds[0] / asset.width, bounds[1] / asset.height);
  const art = createPackArt(asset, { size: fit });
  stage.append(art.element);
  return { ...art, stage };
}

export async function createAssetLibrary(signal: AbortSignal) {
  const manifest = await loadPackArt(signal);
  signal.throwIfAborted();
  const catalog = manifest.categories;
  const remembered = new Map<LibraryCategory, Selection>();

  const panel = el('section', 'lab-film lab-library');
  const lineup = el('div', 'lab-lineup lab-library-lineup');
  lineup.setAttribute('role', 'group');
  lineup.setAttribute('aria-label', 'Asset lineup');
  const showcase = el('figure', 'lab-showcase lab-library-showcase');
  const caption = el('figcaption', 'lab-caption');
  const matrix = el('section', 'lab-matrix lab-library-matrix');
  const strip = el('div', 'lab-combinations');
  const heading = el('h2');
  matrix.append(heading, strip);
  panel.append(lineup, showcase, matrix);

  const settings = section('Appearance');
  const variantControl = el('div');
  const background = choices('Preview background', [{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }], 'dark',
    value => { showcase.dataset.background = value; }, signal);
  settings.append(variantControl, background.element);
  const credit = el('p', 'p-muted');
  const source = el('a', '', 'Pixel Frog · Tiny Swords Update 010 (CC0)');
  source.href = manifest.sourceUrl;
  credit.append(source);
  const controls = el('div', 'lab-library-settings');
  controls.append(settings, credit);

  const dock = el('div', 'view-hud-row');
  const playback = viewBar('Asset playback');
  dock.append(playback);
  let category: LibraryCategory;
  let current: Selection;
  let time = 0, last = 0, raf = 0, speed = 1;
  let visible = false;
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let scale: number | undefined;
  let hero: ReturnType<typeof artworkView> | undefined;
  let samples: ReturnType<typeof artworkView>[] = [];
  const status = el('span', 'lab-art-status p-muted');
  const toggle = action(playing ? 'Pause' : 'Play', () => {
    playing = !playing;
    updatePlayback();
  }, signal);
  const next = action('Next frame', () => {
    if (!hero || hero.frames < 2) return;
    playing = false;
    time = hero.next();
    updatePlayback();
    paint();
  }, signal);
  const zoom = el('label', 'lab-field');
  const zoomInput = el('select');
  for (const [value, label] of [['', 'Fit'], ['1', '1×'], ['2', '2×'], ['4', '4×']]) {
    const option = el('option', '', label);
    option.value = value;
    zoomInput.append(option);
  }
  zoomInput.addEventListener('change', () => { scale = zoomInput.value ? Number(zoomInput.value) : undefined; paint(); }, { signal });
  zoom.append(el('span', '', 'Scale'), zoomInput);
  const tempo = slider('Playback speed', 0.25, 2, 0.25, speed, value => { speed = value; }, signal);
  playback.append(toggle, next, tempo, zoom, status);
  let viewEvents: AbortController | undefined;

  function paint() {
    hero?.draw(time, scale);
    for (const sample of samples) sample.draw(time);
    if (hero && hero.frames > 1) {
      const text = `Frame ${hero.frame()} / ${hero.frames}`;
      if (text !== status.textContent) status.textContent = text;
    }
  }
  function animate(now: number) {
    if (last) time += Math.min(80, now - last) * speed;
    last = now;
    paint();
    raf = requestAnimationFrame(animate);
  }
  function updatePlayback() {
    cancelAnimationFrame(raf);
    last = 0;
    const animated = (hero?.frames ?? 0) > 1 || samples.some(sample => sample.frames > 1);
    toggle.textContent = playing ? 'Pause' : 'Play';
    toggle.hidden = next.hidden = tempo.hidden = !animated;
    next.disabled = !hero || hero.frames < 2;
    status.hidden = next.disabled;
    panel.classList.toggle('lab-library-static', !animated);
    if (visible && playing && animated) raf = requestAnimationFrame(animate);
  }
  function choose(family: LibraryFamily): Selection {
    const variant = family.variants[0];
    return { family, variant, clip: family.clips.find(clip => libraryArt(clip, variant))!.label };
  }
  function render() {
    const focused = document.activeElement;
    const focusLabel = focused instanceof HTMLElement && (panel.contains(focused) || settings.contains(focused))
      ? focused.dataset.libraryFocus : undefined;
    viewEvents?.abort();
    viewEvents = new AbortController();
    const viewSignal = viewEvents.signal;
    const { family, variant } = current;
    const available = family.clips.flatMap(clip => {
      const art = libraryArt(clip, variant);
      return art ? [{ clip, art }] : [];
    });
    const selected = available.find(item => item.clip.label === current.clip) ?? available[0];
    current.clip = selected.clip.label;
    showcase.setAttribute('aria-label', `${family.label} ${current.clip} preview`);
    hero = artworkView(selected.art, [280, 206], true);
    caption.replaceChildren(el('strong', '', family.label),
      el('span', '', [family.clips.length > 1 ? current.clip : '', `${selected.art.width} × ${selected.art.height} px`].filter(Boolean).join(' · ')));
    showcase.replaceChildren(hero.stage, caption);
    heading.textContent = family.label;
    matrix.hidden = family.clips.length < 2;
    samples = [];

    function tile(label: string, art: LibraryAsset, key: string, selected: boolean, prominent: boolean, activate: () => void) {
      const button = action('', activate, viewSignal, prominent ? 'lab-unit' : 'lab-sample');
      button.dataset.libraryFocus = key;
      button.setAttribute('aria-pressed', String(selected));
      const view = artworkView(art, prominent ? [74, 62] : [92, 72]);
      view.stage.setAttribute('aria-hidden', 'true');
      button.append(view.stage, el('span', '', label));
      if (!prominent) samples.push(view);
      return button;
    }
    lineup.replaceChildren(...catalog.get(category)!.map(option => {
      const palette = option === family ? variant : option.variants[0];
      const art = option.clips.map(clip => libraryArt(clip, palette)).find(Boolean)!;
      return tile(option.label, art, `family:${option.label}`, option === family, true, () => {
        if (option === family) return;
        current = choose(option);
        remembered.set(category, current);
        time = 0;
        render();
      });
    }));
    strip.replaceChildren(...(matrix.hidden ? [] : available.map(({ clip, art }) =>
      tile(clip.label, art, `clip:${clip.label}`, clip.label === current.clip, false, () => {
        current.clip = clip.label;
        time = 0;
        render();
      }))));
    variantControl.replaceChildren();
    if (family.variants.length > 1) {
      const label = el('label', 'lab-field');
      const input = el('select');
      input.dataset.libraryFocus = 'variant';
      for (const option of family.variants) {
        const element = el('option', '', option);
        element.value = option;
        input.append(element);
      }
      input.value = variant!;
      input.addEventListener('change', () => { current.variant = input.value; render(); }, { signal: viewSignal });
      label.append(el('span', '', family.variantLabel), input);
      variantControl.append(label);
    }
    variantControl.hidden = !variantControl.childElementCount;
    if (focusLabel) {
      const fields = [...lineup.querySelectorAll('button'), ...strip.querySelectorAll('button'), ...variantControl.querySelectorAll('select')];
      fields.find(field => field.dataset.libraryFocus === focusLabel)?.focus({ preventScroll: true });
    }
    updatePlayback();
    paint();
  }

  function hide() {
    visible = false;
    panel.hidden = dock.hidden = controls.hidden = true;
    cancelAnimationFrame(raf);
  }
  hide();
  signal.addEventListener('abort', () => { hide(); viewEvents?.abort(); }, { once: true });
  return {
    panel, dock, controls, hide,
    show(next: LibraryCategory) {
      const families = catalog.get(next);
      if (!families?.length) throw new Error(`No artwork found for ${next}.`);
      category = next;
      current = remembered.get(next) ?? choose(families[0]);
      remembered.set(next, current);
      time = 0;
      visible = true;
      panel.hidden = dock.hidden = controls.hidden = false;
      panel.setAttribute('aria-label', `${next} previews`);
      panel.scrollTop = 0;
      render();
    },
  };
}
