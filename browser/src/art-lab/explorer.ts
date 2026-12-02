import { artLab } from '../pilot/demo-catalog';
import { createGameCard } from '../pilot/game-card';
import { action, el, type PilotController, type PilotShell } from '../pilot/ui';
import { viewBar } from '../pilot/view-hud';
import { createSpriteLoader, drawSprite, labCatalog, pawnIdleReference, spriteAlignment, spritePose, spriteTiming, stateName, type LabSprite } from './sprites';
import { defaultTileSize, drawTilePreview, tileFormation, tileSizes } from './tile-preview';
import './lab.css';

function surface(label?: string, className = '') {
  const canvas = el('canvas', className);
  if (label) {
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', label);
  } else canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Art Lab needs a 2D canvas.');
  let lastPaint = '';
  return {
    canvas,
    paint(key: string, draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void) {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) return;
      const ratio = window.devicePixelRatio || 1;
      const stamp = `${w}/${h}/${ratio}/${key}`;
      if (stamp === lastPaint) return;
      lastPaint = stamp;
      const bw = Math.round(w * ratio), bh = Math.round(h * ratio);
      if (canvas.width !== bw) canvas.width = bw;
      if (canvas.height !== bh) canvas.height = bh;
      ctx.setTransform(bw / w, 0, 0, bh / h, 0, 0);
      ctx.clearRect(0, 0, w, h);
      draw(ctx, w, h);
    },
  };
}

export async function mountArtLab(shell: PilotShell): Promise<PilotController> {
  const { signal, stage } = shell;
  shell.root.classList.add('art-lab');
  stage.setAttribute('role', 'region');
  stage.setAttribute('aria-label', 'Art Lab preview');
  stage.tabIndex = 0;
  const film = el('div', 'art-lab-film');
  const header = el('header', 'art-lab-header');
  const panel = shell.root.querySelector('.p-panel');
  const error = panel?.querySelector('.p-error');
  shell.previewControls.hidden = true;
  header.append(el('h1', '', artLab.title), shell.previewControls);
  film.append(header);
  if (error) film.append(error);
  stage.append(film);
  panel?.remove();

  const catalog = labCatalog();
  const first = catalog[0]?.clips[0];
  if (!first) throw new Error('Art Lab has no sprite sheets.');
  const loadFrame = createSpriteLoader();
  const loadClip = (sprite: LabSprite) => Promise.all(sprite.frames.map(loadFrame));
  const [{ idle, standingHeightWorld }, firstClip, thumbnails] = await Promise.all([
    pawnIdleReference(signal), loadClip(first), Promise.all(catalog.map(({ clips }) => loadFrame(clips[0].frames[0]))),
  ]);
  signal.throwIfAborted();
  let active = first, clip = firstClip, selection = 0, timing = spriteTiming(first, idle);
  let reference = first, referenceImage = firstClip[(first.registration?.frame ?? 1) - 1];
  let alignment = spriteAlignment(active, reference);
  const lastClip = new Map<string, LabSprite>();
  const lineup = el('div', 'p-choices art-lab-lineup');
  lineup.setAttribute('role', 'group');
  lineup.setAttribute('aria-label', 'Character');
  const portraits = catalog.map((character, index) => {
    const portrait = surface(undefined, 'art-lab-thumbnail');
    const button = action(character.label, () => {
      void selectSprite(lastClip.get(character.id) ?? character.clips[0]);
    }, signal);
    button.prepend(portrait.canvas);
    lineup.append(button);
    return { portrait, button, sprite: character.clips[0], image: thumbnails[index] };
  });

  const state = el('div', 'art-lab-state');
  const states = el('div', 'p-choices art-lab-state-tiles');
  states.setAttribute('role', 'group');
  states.setAttribute('aria-label', 'State');
  const stateButtons = new Map<LabSprite, HTMLButtonElement>();
  let stateCharacter = '';
  state.append(el('span', 'p-muted', 'State'), states);
  const settings = el('div', 'art-lab-settings');
  settings.append(state);
  const hero = surface('Sprite preview', 'art-lab-hero');
  const showcase = el('div', 'art-lab-showcase');
  const controls = viewBar('Animation playback');
  const pause = action('', togglePause, signal, 'view-hud-button art-lab-pause');
  let overlay = false;
  const compare = action('Overlay Idle', () => {
    overlay = !overlay;
    compare.setAttribute('aria-pressed', String(overlay));
    paint();
  }, signal, 'view-hud-button art-lab-pause');
  compare.setAttribute('aria-pressed', 'false');
  controls.append(pause, compare);
  showcase.append(hero.canvas, controls);
  const warning = el('p', 'p-muted');
  warning.setAttribute('role', 'status');

  const cardArt = surface();
  const cardSection = el('section', 'art-lab-context');
  const cardHeading = el('div', 'art-lab-context-heading');
  cardHeading.append(el('h2', '', 'On a card'));
  const card = createGameCard({ kind: 'person', title: first.label, art: cardArt.canvas });
  const cardTitle = card.querySelector('.p-game-card-title')!;
  cardSection.append(cardHeading, card);
  const tileArt = surface('Sprite on a grass tile', 'art-lab-tile');
  const tileSection = el('section', 'art-lab-context');
  const tileHeading = el('div', 'art-lab-context-heading');
  const sizes = el('select', 'art-lab-size');
  sizes.setAttribute('aria-label', 'Tile sprite size');
  for (const value of tileSizes) sizes.append(new Option(`${value}×`, String(value)));
  sizes.value = String(defaultTileSize);
  sizes.addEventListener('change', paint, { signal });
  const counts = el('select', 'art-lab-size');
  counts.setAttribute('aria-label', 'Characters on tile');
  for (const count of [1, 2, 3]) counts.append(new Option(String(count)));
  counts.addEventListener('change', () => {
    labelTile();
    paint();
  }, { signal });
  const countField = el('label', 'art-lab-count');
  countField.append(el('span', '', 'Count'), counts);
  const tileControls = el('div', 'art-lab-tile-controls');
  tileControls.append(sizes, countField);
  tileHeading.append(el('h2', '', 'On a tile'), tileControls);
  tileSection.append(tileHeading, tileArt.canvas);
  const contexts = el('div', 'art-lab-contexts');
  contexts.append(cardSection, tileSection);
  film.append(lineup, settings, showcase, warning, contexts);

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = motion.matches, elapsed = 0, lastTime = performance.now(), frame = 0;
  const addCheck = (text: string) => {
    const input = el('input');
    input.type = 'checkbox';
    const label = el('label', 'art-lab-check');
    label.append(input, document.createTextNode(text));
    settings.append(label);
    input.addEventListener('change', paint, { signal });
    return input;
  };
  const mirrored = addCheck('Face left');
  const anchors = addCheck('Show foot anchors');
  pause.setAttribute('aria-pressed', String(paused));
  motion.addEventListener('change', event => setPaused(event.matches), { signal });

  function labelTile() {
    const count = Number(counts.value);
    tileArt.canvas.setAttribute('aria-label', count === 1 ? `${active.label} on a grass tile`
      : `${count} instances of ${active.label} on a grass tile`);
  }
  function updateSelection() {
    for (const { button, sprite } of portraits) button.setAttribute('aria-pressed', String(sprite.id === active.id));
    if (stateCharacter !== active.id) {
      stateCharacter = active.id;
      stateButtons.clear();
      const { clips } = catalog.find(character => character.id === active.id)!;
      for (const sprite of clips) {
        stateButtons.set(sprite, action(stateName(sprite.state), () => { void selectSprite(sprite); }, signal));
      }
      states.replaceChildren(...stateButtons.values());
    }
    for (const [sprite, button] of stateButtons) button.setAttribute('aria-pressed', String(sprite === active));
    compare.hidden = active === reference || reference.state !== 'idle';
    warning.hidden = !alignment.warning;
    warning.textContent = alignment.warning;
    pause.textContent = `Pause ${stateName(active.state).toLowerCase()}`;
    hero.canvas.setAttribute('aria-label', `${active.label} ${stateName(active.state).toLowerCase()} preview`);
    labelTile();
    cardTitle.textContent = active.label;
    card.setAttribute('aria-label', active.label);
  }
  async function selectSprite(sprite: LabSprite) {
    const request = ++selection;
    lineup.removeAttribute('aria-busy');
    states.removeAttribute('aria-busy');
    if (sprite === active) {
      return;
    }
    const pending = sprite.id === active.id ? states : lineup;
    pending.setAttribute('aria-busy', 'true');
    try {
      const base = catalog.find(character => character.id === sprite.id)!.clips[0];
      const [loaded, baseImage] = await Promise.all([
        loadClip(sprite), loadFrame(base.frames[(base.registration?.frame ?? 1) - 1]),
      ]);
      if (request !== selection || signal.aborted) return;
      active = sprite;
      clip = loaded;
      reference = base;
      referenceImage = baseImage;
      alignment = spriteAlignment(active, reference);
      lastClip.set(sprite.id, sprite);
      timing = spriteTiming(sprite, idle);
      elapsed = 0;
      lastTime = performance.now();
      updateSelection();
      paint();
    } catch (cause) {
      if (request === selection && !signal.aborted) shell.showError(cause);
    } finally {
      if (request === selection) pending.removeAttribute('aria-busy');
    }
  }

  function tick(now: number) {
    if (!paused) elapsed = (elapsed + Math.max(0, now - lastTime)) % timing.cycleMs;
    lastTime = Math.max(lastTime, now);
  }
  function setPaused(next: boolean) {
    tick(performance.now());
    paused = next;
    pause.setAttribute('aria-pressed', String(paused));
    cancelAnimationFrame(frame);
    paint();
    if (!paused) frame = requestAnimationFrame(animate);
  }
  function togglePause() { setPaused(!paused); }
  function animate(now: number) {
    tick(now);
    paint();
    frame = requestAnimationFrame(animate);
  }

  function tilePoses(placements: ReturnType<typeof tileFormation>) {
    return placements.map(({ phase }) => spritePose(active, idle,
      paused && motion.matches && elapsed === 0 ? 0 : elapsed + phase * timing.cycleMs));
  }

  function paint() {
    const pose = spritePose(active, idle, elapsed);
    const tileSize = Number(sizes.value);
    const tileCount = Number(counts.value);
    const placements = tileFormation(tileCount);
    const poses = tilePoses(placements);
    const facing = mirrored.checked;
    const clipKey = `${active.id}/${active.state}`;
    const key = `${clipKey}/${pose}/${facing}`;
    const markerKey = `${key}/${anchors.checked}`;
    function sprite(ctx: CanvasRenderingContext2D, x: number, y: number, height: number, markers = false, frameIndex = pose) {
      drawSprite(ctx, clip[frameIndex], active.frames[frameIndex].anchor,
        x + alignment.offsetX * height * (facing ? -1 : 1), y, height * alignment.pixelsPerHeight, facing);
      if (!markers || !anchors.checked) return;
      for (const [width, color] of [[3, '#17272d'], [1, '#fff']] as const) {
        ctx.fillStyle = color;
        ctx.fillRect(x - 5, y - width / 2, 10, width);
        ctx.fillRect(x - width / 2, y - 5, width, 10);
      }
    }

    for (const { portrait, sprite: entry, image } of portraits) {
      if (entry.id === active.id) portrait.paint(key, (ctx, w, h) => sprite(ctx, w / 2, h * 0.93, h * 0.86));
      else portrait.paint('thumbnail', (ctx, w, h) =>
        drawSprite(ctx, image, entry.frames[0].anchor, w / 2, h * 0.93, h * 0.86 / entry.standingHeight, false));
    }
    const showOverlay = overlay && !compare.hidden;
    hero.paint(`${markerKey}/${showOverlay}`, (ctx, w, h) => {
      const feet = Math.min(h * 0.76, h - 66);
      const height = Math.min(feet - h * 0.08, w * 0.93);
      sprite(ctx, w / 2, feet, height, true);
      if (showOverlay) {
        ctx.save();
        ctx.globalAlpha = 0.35;
        const index = (reference.registration?.frame ?? 1) - 1;
        drawSprite(ctx, referenceImage, reference.frames[index].anchor, w / 2, feet, height / reference.standingHeight, facing);
        ctx.restore();
      }
    });
    cardArt.paint(key, (ctx, w, h) => sprite(ctx, w / 2, h * 0.90, Math.min(h * 0.80, w * 0.97)));
    tileArt.paint(`${clipKey}/${facing}/${anchors.checked}/${tileSize}/${tileCount}/${poses.join(',')}`, (ctx, w, h) =>
      drawTilePreview(ctx, w, h, standingHeightWorld, tileSize, placements,
        (context, x, y, height, index) => sprite(context, x, y, height, true, poses[index])));
  }

  const observer = new ResizeObserver(paint);
  [...portraits.map(({ portrait }) => portrait), hero, cardArt, tileArt].forEach(({ canvas }) => observer.observe(canvas));
  updateSelection();
  setPaused(paused);
  return {
    destroy() { cancelAnimationFrame(frame); observer.disconnect(); },
    snapshot: () => ({
      spriteId: active.id, state: active.state, tileSize: Number(sizes.value), paused, pose: spritePose(active, idle, elapsed),
      tileCount: Number(counts.value), tilePoses: tilePoses(tileFormation(Number(counts.value))),
      cycleMs: timing.cycleMs, frameDurations: timing.durations, standingHeightWorld,
    }),
  };
}
