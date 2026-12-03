import { action, el, section, slider, type PilotController, type PilotShell } from '../pilot/ui';
import { studyTitle } from '../pilot/title';
import { viewBar } from '../pilot/view-hud';
import { createGameCard } from '../pilot/game-card';
import { createCharacterCard } from '../pilot/character-card';
import { animationAt, animationFrame, atlasUrl, characterAppearance, createCharacterArt, drawAtlasFrame as drawFrame, drawCharacter, labelColor, loadCatalog, previewAnimation, type Animation, type Character } from '../components/characters';
import { libraryCategories, type LibraryCategory } from '../components/pack-catalog';
import { boat, drawRowboat, boatIdle, boatIdleRock, boatMotion, boatRiderScale, crewIdleTime } from '../components/rowboat';
import './lab.css';

type Sprite = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; unit: Character; sheet: string; bow?: string; animation: Animation };
type Portrait = { unit: Character; sheet: string; frame: number; bow?: string };
const passengerSeats = ['Bow', 'Stern left', 'Stern right'] as const;
type Category = LibraryCategory | 'Gameplay tiles';

export async function mountCharacterLab(shell: PilotShell): Promise<PilotController> {
  const { signal } = shell;
  const characters = [...await loadCatalog(signal), boat];
  const crewCharacter = characters.find(character => character.id === 'pawn');
  if (!crewCharacter) throw new Error('Character Lab requires the Pawn sprite for the boat crew.');
  const pawn = crewCharacter;
  const pawnVariant = pawn.variants[0];
  const passengers = new Map(characters.flatMap(unit => {
    if (unit === boat || unit.group === 'Effects') return [];
    const { animation: idle, sheets } = characterAppearance(unit, { clip: unit.id === 'barrel' ? 'idle-out' : undefined });
    const cycle = idle.durations.reduce((sum, duration) => sum + duration, 0);
    return [[unit.id, { unit, idle, cycle, sheets, scale: boatRiderScale(unit.id) }] as const];
  }));
  const crewChoices = [{ id: '', label: 'Empty' },
    ...Array.from(passengers, ([id, { unit }]) => ({ id, label: unit.label }))];
  const crew = passengerSeats.map(() => pawn.id);
  const images = new Map<string, HTMLImageElement>();
  const artSource = createCharacterArt(characters);
  async function load(sheet: string) {
    images.set(sheet, await artSource.loadSheet(sheet));
  }
  await Promise.all(characters.flatMap(unit => {
    const sheet = unit.variants[0].sheet;
    return unit.modularBow ? [load(sheet), load(`${sheet}-bow`)] : [load(sheet)];
  }));
  signal.throwIfAborted();

  shell.root.classList.add('p-character-lab');
  shell.stage.classList.add('view-hud-host');
  const title = studyTitle('character-lab');
  shell.stage.setAttribute('aria-label', `${title} preview`);
  shell.subject.append(el('h1', '', title), el('p', 'p-muted', 'Compare animations and build asset variants.'));
  const settings = section('Appearance');
  const credit = el('p', 'p-muted');
  shell.toolsContent.append(settings, credit);

  const film = el('div', 'lab-film');
  const lineup = el('div', 'lab-lineup');
  lineup.setAttribute('role', 'group');
  lineup.setAttribute('aria-label', 'Asset types');
  const showcase = el('figure', 'lab-showcase');
  const caption = el('figcaption', 'lab-caption');
  const matrix = el('section', 'lab-matrix');
  const cards = el('section', 'lab-cards');
  const cardHeading = el('h2', '', 'Card templates');
  cardHeading.id = 'lab-card-templates';
  cardHeading.tabIndex = -1;
  cards.setAttribute('aria-labelledby', cardHeading.id);
  const cardGrid = el('div', 'lab-cards-grid');
  cards.append(cardHeading, cardGrid);
  const viewCards = action('Card templates', () => {
    cardHeading.focus({ preventScroll: true });
    cardHeading.scrollIntoView({ block: 'start' });
  }, signal);
  let library: Awaited<ReturnType<typeof import('./library').createAssetLibrary>> | undefined;
  let loadingLibrary: Promise<NonNullable<typeof library>> | undefined;
  let tiles: ReturnType<typeof import('./hex-library').createHexLibrary> | undefined;
  let browsing = false;
  let wanted: Category | undefined;
  let active: Category | undefined;
  const categories = ['Gameplay tiles', ...libraryCategories] as const;
  const categoryField = select('Category', ['Characters', ...categories].map(value => ({ id: value, label: value })),
    'Characters', value => { void chooseCategory(categories.find(category => category === value)); });
  shell.primary.append(categoryField);
  const dock = el('div', 'view-hud-row');
  const playback = viewBar('Animation playback');
  dock.append(playback);
  film.append(lineup, viewCards, showcase, matrix, cards);
  shell.stage.append(film, dock);

  async function chooseCategory(category?: Category) {
    wanted = category;
    if (!category) {
      if (browsing) {
        library?.hide();
        tiles?.hide();
        browsing = false;
        film.hidden = dock.hidden = settings.hidden = credit.hidden = false;
        previousTime = 0;
        if (playing) raf = requestAnimationFrame(animate);
      }
      active = undefined;
      categoryField.removeAttribute('aria-busy');
      return;
    }
    categoryField.setAttribute('aria-busy', 'true');
    try {
      if (category === 'Gameplay tiles') {
        if (!tiles) {
          const { createHexLibrary } = await import('./hex-library');
          if (signal.aborted || wanted !== category) return;
          tiles = createHexLibrary(signal);
          shell.stage.append(tiles.panel, tiles.dock);
          shell.toolsContent.append(tiles.controls);
        }
      } else if (!library) {
        loadingLibrary ??= import('./library').then(({ createAssetLibrary }) => createAssetLibrary(signal));
        const view = await loadingLibrary;
        if (signal.aborted) return;
        if (!library) {
          library = view;
          shell.stage.append(view.panel, view.dock);
          shell.toolsContent.append(view.controls);
        }
      }
      if (wanted !== category || active === category) return;
      if (category === 'Gameplay tiles') {
        library?.hide();
        tiles!.show();
      } else {
        tiles?.hide();
        library!.show(category);
      }
      active = category;
      browsing = true;
      cancelAnimationFrame(raf);
      film.hidden = dock.hidden = settings.hidden = credit.hidden = true;
    } catch (cause) {
      loadingLibrary = undefined;
      if (!signal.aborted && wanted === category) {
        categoryField.querySelector('select')!.value = active ?? 'Characters';
        shell.showError(cause);
      }
    } finally {
      if (wanted === category) categoryField.removeAttribute('aria-busy');
    }
  }

  let unit = characters[0], variant = unit.variants[0], animation = previewAnimation(variant);
  let bowColor = variant.color, facing = 1, hue = 0, speed = 1, showCrew = true;
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let time = 0, previousTime = 0, raf = 0, revision = 0;
  let hero: Sprite | undefined, samples: Sprite[] = [];
  const sailArt = el('canvas');
  const personArt = el('canvas');
  sailArt.setAttribute('aria-hidden', 'true');
  personArt.setAttribute('aria-hidden', 'true');
  const sailCard = createGameCard({
    kind: 'order', title: 'Sail', art: sailArt,
    rule: 'Move to reachable water beside a beach.',
    followUp: 'On arrival: you may land a party.',
  });
  let portrait: Omit<Portrait, 'frame'> & { facing: number; hue: number; animation: Animation } = {
    unit: pawn, sheet: pawnVariant.sheet, facing, hue, animation: previewAnimation(pawnVariant),
  };
  const personCard = createCharacterCard({ kind: 'person', title: pawn.label, art: personArt }, signal);
  cardGrid.append(sailCard, personCard.card);

  function drawAtlasFrame(ctx: CanvasRenderingContext2D, unit: Character, frame: number, sheets: string[], x: number, y: number, scale = 1) {
    drawFrame(ctx, unit, frame, art(sheets), x, y, scale);
  }

  const art = (sheets: readonly string[]) => sheets.flatMap(sheet => {
    const image = images.get(sheet);
    return image ? [image] : [];
  });

  function paintCardArt(canvas: HTMLCanvasElement, portrait: Portrait, mirror = 1, colorShift = 0) {
    const { unit, frame, sheet, bow } = portrait;
    const source = el('canvas');
    source.width = unit.width;
    source.height = unit.height;
    const raster = source.getContext('2d', { willReadFrequently: true });
    const ctx = canvas.getContext('2d');
    if (!raster || !ctx) throw new Error('Card art requires a 2D canvas.');
    drawAtlasFrame(raster, unit, frame, bow ? [sheet, bow] : [sheet], 0, 0);
    const pixels = raster.getImageData(0, 0, unit.width, unit.height).data;
    let left = unit.width, top = unit.height, right = 0, bottom = 0;
    for (let y = 0; y < unit.height; y++) for (let x = 0; x < unit.width; x++) {
      if (pixels[(y * unit.width + x) * 4 + 3] < 24) continue;
      left = Math.min(left, x); top = Math.min(top, y);
      right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
    }
    if (right <= left || bottom <= top) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    canvas.width = right - left;
    canvas.height = bottom - top;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (colorShift) ctx.filter = `hue-rotate(${colorShift}deg)`;
    if (mirror === -1) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(source, left, top, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  function drawPortrait() {
    personCard.setPortrait({ ...portrait, mirrored: portrait.facing === -1,
      layers: art(portrait.bow ? [portrait.sheet, portrait.bow] : [portrait.sheet]) });
  }

  function updatePortraitAppearance() {
    if (unit !== portrait.unit) return;
    portrait.facing = facing;
    portrait.hue = hue;
    drawPortrait();
  }

  paintCardArt(sailArt, { unit: boat, sheet: boat.variants[0].sheet, frame: previewAnimation(boat.variants[0]).frames[0] });

  function makeSprite(unit: Character, sheet: string, animation: Animation, large = false, bow?: string): Sprite {
    const canvas = el('canvas');
    canvas.width = large ? 288 : 96;
    canvas.height = large ? 240 : 88;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Character Lab requires a 2D canvas.');
    canvas.setAttribute('aria-hidden', 'true');
    return { canvas, ctx, unit, sheet, bow, animation };
  }

  function paint(sprite: Sprite, elapsed: number, mirror = 1, colorShift = 0, moving = false) {
    const { canvas, ctx, unit } = sprite;
    const frame = sprite.animation.frames[animationFrame(sprite.animation, elapsed)];
    const isBoat = unit === boat;
    const position = moving && isBoat
      ? sprite.animation.id === 'idle' ? boatIdle(elapsed) : boatMotion(frame, elapsed, 84)
      : { x: 0, y: 0, opacity: 1 };
    const zoom = Math.min(canvas.width > 100 ? 1.65 : 0.66,
      (canvas.width / 2 - 4) / Math.max(unit.pivotX, unit.width - unit.pivotX),
      (canvas.height * 0.72 - 4) / Math.max(1, unit.pivotY),
      (canvas.height * 0.28 - 4) / Math.max(1, unit.height - unit.pivotY));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (colorShift) ctx.filter = `hue-rotate(${colorShift}deg)`;
    ctx.globalAlpha = position.opacity;
    ctx.translate(canvas.width / 2 + position.x, (isBoat ? canvas.height / 2 : canvas.height * 0.72) + position.y);
    ctx.scale((isBoat ? 1 : mirror) * zoom, zoom);
    if (isBoat) {
      if (sprite.animation.id === 'idle') ctx.rotate(boatIdleRock(elapsed));
      drawRowboat(ctx, art([sprite.sheet]), { heading: frame, x: 0, y: 0,
        crew: showCrew ? crew.map(id => {
          const passenger = passengers.get(id);
          if (!passenger) return undefined;
          return (x, y, size, seat) => {
            const { unit: rider, idle, cycle, sheets, scale } = passenger;
            const filter = ctx.filter;
            ctx.filter = 'none';
            const pose = idle.frames[animationFrame(idle, crewIdleTime(elapsed, seat, cycle))];
            drawCharacter(ctx, rider, pose, art(sheets), { x, y, size: size * scale });
            ctx.filter = filter;
          };
        }) : undefined });
    } else {
      drawCharacter(ctx, unit, frame, art(sprite.bow ? [sprite.sheet, sprite.bow] : [sprite.sheet]), { x: 0, y: 0 });
    }
    ctx.restore();
  }

  const toggle = action(playing ? 'Pause' : 'Play', () => {
    playing = !playing;
    toggle.textContent = playing ? 'Pause' : 'Play';
    previousTime = 0;
    if (playing && !browsing) raf = requestAnimationFrame(animate);
    else cancelAnimationFrame(raf);
  }, signal);
  const next = action('Next frame', () => {
    if (playing) toggle.click();
    const index = animationFrame(animation, time) + 1;
    time = animation.durations.slice(0, index).reduce((sum, duration) => sum + duration, 0);
    draw();
  }, signal);
  const side = select('Facing', [{ id: '1', label: 'Original' }, { id: '-1', label: 'Mirrored' }], String(facing),
    value => { facing = Number(value); draw(); updatePortraitAppearance(); });
  const tempo = slider('Playback speed', 0.25, 2, 0.25, speed, value => { speed = value; }, signal);
  playback.append(toggle, next, side, tempo);

  function draw() {
    if (hero) paint(hero, time, facing, hue, playing || time !== 0);
    for (const sample of samples) paint(sample, time, facing, hue);
  }
  function animate(now: number) {
    if (previousTime) time += Math.min(60, now - previousTime) * speed;
    previousTime = now;
    draw();
    if (playing && !browsing) raf = requestAnimationFrame(animate);
  }

  function select(label: string, values: { id: string; label: string }[], selected: string, onSelect: (id: string) => void) {
    const wrap = el('label', 'lab-field');
    const select = el('select');
    select.setAttribute('aria-label', label);
    for (const item of values) {
      const option = el('option', '', item.label);
      option.value = item.id;
      select.append(option);
    }
    select.value = selected;
    select.addEventListener('change', () => onSelect(select.value), { signal });
    wrap.append(el('span', '', label), select);
    return wrap;
  }
  function colors(current: Character) {
    return current.variants.map(value => ({ id: value.color, label: labelColor(value.color) }));
  }
  function pickUnit(next: Character) {
    if (next === unit) return;
    unit = next;
    variant = unit.variants.find(candidate => candidate.color === variant.color) ?? unit.variants[0];
    animation = previewAnimation(variant);
    bowColor = variant.color;
    time = 0;
    renderAll();
  }
  function pickVariant(color: string) {
    const previousColor = variant.color;
    const previousAnimation = animation.id;
    variant = unit.variants.find(candidate => candidate.color === color)!;
    if (bowColor === previousColor) bowColor = color;
    animation = animationAt(variant, animation.id) ?? previewAnimation(variant);
    if (animation.id !== previousAnimation) time = 0;
    renderAll();
  }
  function pickAnimation(id: string) {
    animation = animationAt(variant, id)!;
    time = 0;
    renderAll();
  }
  function renderAll() {
    const current = ++revision;
    const active = document.activeElement;
    const activeField = active instanceof HTMLSelectElement && settings.contains(active) ? active.ariaLabel : null;
    const activeClip = active instanceof HTMLButtonElement && matrix.contains(active) ? active.dataset.clip : undefined;
    const pending = new Set([variant.sheet]);
    const bow = unit.modularBow ? `${unit.id}-${bowColor}-bow` : undefined;
    if (bow) pending.add(bow);
    const isBoat = unit === boat;
    if (unit.group === 'Knights' || unit.group === 'Goblins') {
      portrait = { unit, sheet: variant.sheet, bow, facing, hue, animation };
      personCard.card.setAttribute('aria-label', unit.label);
      personCard.card.querySelector('h3')!.textContent = unit.label;
    }
    pending.add(portrait.sheet);
    if (portrait.bow) pending.add(portrait.bow);
    side.hidden = isBoat;
    credit.textContent = isBoat ? 'Rowboat art: supplied Gemini images. ' : 'Character art: Pixel Frog, Tiny Swords Update 010 (CC0).';
    if (isBoat) {
      const sheetLink = el('a', '', 'Download sprite sheet');
      sheetLink.href = atlasUrl(variant.sheet);
      sheetLink.download = 'boat-directions.png';
      credit.append(sheetLink);
    }
    hero = makeSprite(unit, variant.sheet, animation, true, bow);
    caption.replaceChildren(el('strong', '', unit.label),
      el('span', '', [variant.color !== 'original' && labelColor(variant.color), animation.label, bow && `${labelColor(bowColor)} bow`].filter(Boolean).join(' · ')));
    showcase.replaceChildren(hero.canvas, caption);
    showcase.setAttribute('aria-label', `${unit.label} ${animation.label} preview`);
    const swatches = colors(unit);
    const fields = [];
    if (swatches.length > 1) fields.push(select('Faction color', swatches, variant.color, pickVariant));
    if (unit.modularBow) fields.push(select('Bow color', swatches, bowColor, color => { bowColor = color; renderAll(); }));
    const tint = slider('Hue shift', -180, 180, 1, hue, value => { hue = value; draw(); updatePortraitAppearance(); }, signal);
    fields.push(tint);
    if (isBoat) {
      const crewToggle = el('label', 'lab-crew');
      const checkbox = el('input');
      checkbox.type = 'checkbox';
      checkbox.checked = showCrew;
      crewToggle.append(checkbox, el('span', '', 'Show passengers'));
      const seats = el('fieldset', 'lab-seats');
      seats.disabled = !showCrew;
      seats.append(el('legend', '', 'Crew'));
      passengerSeats.forEach((seat, index) => {
        seats.append(select(seat, crewChoices, crew[index], id => { crew[index] = id; draw(); }));
      });
      checkbox.addEventListener('change', () => { showCrew = checkbox.checked; seats.disabled = !showCrew; draw(); }, { signal });
      fields.push(crewToggle, seats);
    }
    settings.replaceChildren(settings.firstElementChild!, ...fields);
    if (activeField) [...settings.querySelectorAll('select')].find(field => field.ariaLabel === activeField)?.focus({ preventScroll: true });
    for (const button of lineup.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.unit === unit.id));

    samples = [];
    const grid = el('div', 'lab-combinations');
    for (const clip of variant.animations) {
      const sample = makeSprite(unit, variant.sheet, clip, false, bow);
      samples.push(sample);
      const button = action('', () => pickAnimation(clip.id), signal, 'lab-sample');
      button.dataset.clip = clip.id;
      button.setAttribute('aria-pressed', String(clip.id === animation.id));
      button.append(sample.canvas, el('span', '', clip.label));
      grid.append(button);
    }
    matrix.replaceChildren(el('h2', '', `${unit.label} animations`), grid);
    if (activeClip) [...grid.querySelectorAll('button')].find(button => button.dataset.clip === activeClip)?.focus({ preventScroll: true });
    matrix.setAttribute('aria-busy', 'true');
    Promise.all([...pending].map(load)).then(() => {
      if (!signal.aborted && current === revision) {
        matrix.removeAttribute('aria-busy');
        draw();
        drawPortrait();
      }
    }, cause => {
      if (!signal.aborted && current === revision) {
        matrix.removeAttribute('aria-busy');
        shell.showError(cause);
      }
    });
    draw();
  }

  for (const item of characters) {
    const button = action(item.label, () => pickUnit(item), signal, 'lab-unit');
    button.dataset.unit = item.id;
    const sheet = item.variants[0].sheet;
    const preview = makeSprite(item, sheet, previewAnimation(item.variants[0]), false, item.modularBow ? `${sheet}-bow` : undefined);
    paint(preview, 0);
    button.prepend(preview.canvas);
    lineup.append(button);
  }
  renderAll();
  if (playing) raf = requestAnimationFrame(animate);
  return {
    destroy() { cancelAnimationFrame(raf); },
    snapshot: () => ({ unit: unit.id, color: variant.color, animation: animation.id, frame: animationFrame(animation, time),
      bow: unit.modularBow ? bowColor : undefined, facing, hue, playing, count: samples.length,
      ...(unit === boat ? { showCrew, crew: [...crew] } : {}) }),
  };
}
