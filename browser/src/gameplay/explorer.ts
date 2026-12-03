import { boat } from '../components/rowboat';
import { atlasUrl } from '../components/characters';
import { createGameCard } from '../pilot/game-card';
import { createCharacterCard } from '../pilot/character-card';
import { el, type PilotController, type PilotShell } from '../pilot/ui';
import { ISLAND_TURN_DURATION, QUARTER_TURN, islandTurnProgress } from '../world-family/core/island-view';
import { BOARD_COLUMNS, BOARD_ROWS, GAMEPLAY_HEXES, HEX_WIDTH, getHex, type Hex } from './board';
import { beachTarget, drawGameplayBoard, gameplayView, sailTarget, visibleLandHex } from './scene';
import { resolveTile, tileOccupant, type TileFields, type TileHit } from '../components/tile-recipes';
import { createTileInspector, hitTileItem } from '../pilot/tile-inspector';
import { populatedTiles } from './tile-placements';
import { forestOccupant, forestTileArt } from './forest-art';
import { HEX_TILE_TYPES } from '../components/terrain-tile';
import { sailCourse, sailFacing, sailProgress, sailRoutes, sailStart } from './sail';
import { landingTargets, landPerson, startingCrew } from './deploy';
import { loadCrewArt } from './crew-art';
import { loadTerrainTileArt, loadTreeTileArt, loadWaterFoam } from '../components/terrain-tile';
import './gameplay.css';
import { gameplayCamera, sailCameraThreshold } from './camera';

export async function mountGameplay(shell: PilotShell): Promise<PilotController> {
  const { signal } = shell;
  const image = new Image();
  image.src = atlasUrl(boat.variants[0].sheet);
  const [{ portraits, riders, recipeArt }, baseTileArt, trees, foam] = await Promise.all([
    loadCrewArt(signal), loadTerrainTileArt(signal), loadTreeTileArt(signal), loadWaterFoam(), image.decode(),
  ]);
  signal.throwIfAborted();
  const tileArt = { ...baseTileArt, trees };
  const canvas = el('canvas', 'gameplay-map');
  shell.root.classList.add('p-gameplay');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Hex island with three sand beaches, three Warrior posts, a pasture, a homestead, two woodlots, and two Archer towers');
  shell.stage.setAttribute('aria-label', 'Gameplay board');
  const hand = el('div', 'sail-hand');
  hand.setAttribute('role', 'group');
  hand.setAttribute('aria-label', 'Hand');
  const message = el('p', 'p-sr-only');
  message.setAttribute('role', 'status');
  const inspector = createTileInspector(signal);
  const inspectHits: TileHit[] = [];
  let keyboardTile = -1;
  const crew = startingCrew();
  const character = crew[0];
  const portrait = portraits.get(character.id)!;
  const art = portrait.cloneNode() as HTMLCanvasElement;
  art.getContext('2d')!.drawImage(portrait, 0, 0);
  const slot = el('div', 'sail-slot sail-filled');
  const pick = el('button', 'sail-pick');
  pick.type = 'button';
  pick.setAttribute('aria-label', character.name);
  pick.setAttribute('aria-pressed', 'false');
  const personCard = createCharacterCard({ title: character.name, kind: 'person', art }, signal,
    { trigger: slot, enabled: () => !pick.disabled, selected: () => pick.getAttribute('aria-pressed') === 'true',
      traveling: () => shell.root.dataset.sail === 'sailing' });
  const rider = riders.get(character.id)!;
  personCard.setPortrait({ unit: rider.unit, layers: rider.layers, animation: rider.idle });
  const { card } = personCard;
  slot.append(card, pick);
  for (let i = 0; i < 4; i++) {
    if (i === 1) { hand.append(slot); continue; }
    const empty = el('div', 'sail-slot sail-empty');
    empty.setAttribute('aria-hidden', 'true');
    empty.append(createGameCard({ kind: 'empty' }));
    hand.append(empty);
  }
  let frontCard: Element | undefined;
  for (const cardSlot of hand.children) {
    const bringToFront = () => {
      frontCard?.classList.remove('sail-front');
      cardSlot.classList.add('sail-front');
      frontCard = cardSlot;
    };
    for (const event of ['pointerenter', 'click'] as const) {
      cardSlot.addEventListener(event, bringToFront, { signal });
    }
  }
  const error = shell.root.querySelector('.p-error');
  if (error) shell.stage.append(error);
  shell.stage.append(canvas, hand, inspector.card, message);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The gameplay board needs a 2D canvas.');
  const ctx: CanvasRenderingContext2D = context;

  let yaw = 0, target = 0, animation = 0, sailing = 0;
  let phase: 'ready' | 'aiming' | 'sailing' | 'landing' | 'deployed' = 'ready';
  let departure: Animation | undefined;
  let boatHex = sailStart, personId: string | undefined;
  let selected: Hex | undefined, sailed: readonly Hex[] | undefined;
  let course: ReturnType<typeof sailCourse> | undefined;
  let at: { x: number; y: number } = sailStart, toward: typeof at = sailFacing;
  let view: ReturnType<typeof gameplayView>;
  let drag: { id: number; x: number; y: number; moved: boolean } | undefined;
  let cursor: { x: number; y: number } | undefined;
  let ignoreClick = false;
  let routes = sailRoutes(boatHex);
  let routeTiles = [...new Set([...routes.values()].flat())];
  let destinations = Array.from(routes.keys(), id => getHex(id)!);
  let beaches: ReturnType<typeof landingTargets> = [];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let idleFrame = 0;
  const idleStart = performance.now();
  const camera = gameplayCamera();
  let shortSail = false;
  function idle() {
    if (signal.aborted) return;
    if (phase !== 'sailing') draw();
    idleFrame = requestAnimationFrame(idle);
  }
  function draw() {
    const { width, height, top, left } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    const pixelsWide = Math.round(width * ratio), pixelsHigh = Math.round(height * ratio);
    if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
    if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
    ctx.setTransform(pixelsWide / width, 0, 0, pixelsHigh / height, 0, 0);
    const targeting = phase === 'aiming' || (phase === 'landing' && Boolean(personId));
    const framingBoat = at;
    const local = (phase === 'landing' && targeting ? beaches : []).map(target => target.hex);
    const focus = local.length ? {
      x: (framingBoat.x + local.reduce((sum, hex) => sum + hex.x, 0) / local.length) / 2,
      y: (framingBoat.y + local.reduce((sum, hex) => sum + hex.y, 0) / local.length) / 2,
    } : undefined;
    const reserve = Math.min(176, Math.max(100, Math.min(width * .17, height * .2))) * 1.2;
    view = gameplayView(width, Math.max(1, height - reserve), yaw, {
      camera, boat: framingBoat,
      targets: targeting || phase === 'sailing' ? [...routeTiles, ...local] : [],
      focus, now: performance.now(), immediate: reducedMotion.matches,
      hold: shortSail && (phase === 'sailing' || phase === 'landing'),
      cruising: phase === 'sailing' && !shortSail && !reducedMotion.matches,
    });
    if (cursor) {
      const point = { x: cursor.x - left, y: cursor.y - top };
      if (phase === 'aiming') selectTarget(sailTarget(view, point, destinations));
      else if (phase === 'landing' && personId) selectTarget(beachTarget(view, point, beaches.map(target => target.hex))
        ?? sailTarget(view, point, destinations));
    }
    inspectHits.length = 0;
    drawGameplayBoard(ctx, width, height, view, phase === 'aiming' || (phase === 'landing' && personId) ? destinations : [], selected,
      phase === 'aiming' || phase === 'landing' ? course?.points : undefined, { at, toward, image, idle: phase !== 'sailing' }, crew,
      phase === 'landing' && personId ? beaches : [], riders,
      reducedMotion.matches ? 0 : performance.now() - idleStart, tileArt, foam, recipeArt, item => inspectHits.push(item));
  }
  function selectTarget(hex: Hex | undefined) {
    if (hex === selected) return;
    selected = hex;
    course = undefined;
    if (phase === 'landing' && hex?.terrain !== 'water') {
      const target = beaches.find(target => target.hex === hex);
      message.textContent = target ? `${target.remaining} spaces on this beach.` : 'Choose a highlighted beach.';
      return;
    }
    const route = hex && routes.get(hex.id);
    course = route && route.length > 1 ? sailCourse(route) : undefined;
    message.textContent = hex ? 'Beach approach: release to sail.' : 'Choose highlighted water beside a beach.';
  }
  function setPhase(next: typeof phase) {
    phase = next;
    shell.root.dataset.sail = next;
    pick.setAttribute('aria-pressed', String(next === 'aiming'));
    canvas.tabIndex = next === 'sailing' ? -1 : 0;
    if (next === 'aiming' || next === 'sailing') inspector.hide();
    message.textContent = next === 'ready' ? `Play ${character.name} to choose a beach approach.` : next === 'aiming'
      ? 'Choose highlighted water beside a beach.' : next === 'sailing' ? 'Sailing…' : 'Land your character on the beach.';
    updateCrew();
  }
  function updateCrew() {
    pick.disabled = phase === 'sailing' || phase === 'deployed';
    pick.setAttribute('aria-pressed', String(phase === 'aiming' || Boolean(personId)));
    personCard.sync();
  }
  function pickPerson(id: string, keyboard = true) {
    if (phase !== 'landing' || !beaches.length || !crew.some(person => person.id === id && !person.shore)) return;
    personId = id;
    cursor = selected = undefined;
    if (keyboard) {
      selectTarget(beaches[0].hex);
      canvas.focus({ preventScroll: true });
    }
    updateCrew();
    draw();
  }
  function placePerson(hex: Hex | undefined) {
    if (!personId) return;
    const route = hex && routes.get(hex.id);
    if (route && route.length > 1) {
      sail(route, course ?? sailCourse(route));
      return;
    }
    const moved = hex && landPerson(boatHex, crew, personId, hex);
    const spentFrom = moved ? getComputedStyle(slot).transform : undefined;
    personId = cursor = selected = course = undefined;
    if (moved) {
      beaches = [];
      setPhase('deployed');
      canvas.focus({ preventScroll: true });
      spendCard(spentFrom!);
    } else updateCrew();
    message.textContent = moved ? `${character.name} ashore.` : 'That beach is not available.';
    draw();
  }
  function spendCard(from: string) {
    const remove = () => {
      slot.remove();
      hand.classList.add('sail-hand-spent');
    };
    if (reducedMotion.matches) { remove(); return; }
    const hoverPose = 'translateY(calc(2px - var(--hand-tuck)))';
    departure = slot.animate([
      { offset: 0, transform: from, opacity: 1, easing: 'cubic-bezier(.18,.65,.3,1)' },
      { offset: 115 / 410, opacity: 1, easing: 'ease-in-out' },
      { offset: 300 / 410, transform: hoverPose },
      { offset: 1, transform: hoverPose, opacity: 0 },
    ], { duration: 410, fill: 'forwards' });
    departure.onfinish = () => {
      remove();
      departure?.cancel();
      departure = undefined;
    };
  }
  function planArrival(destination: Hex) {
    const routes = sailRoutes(destination);
    return {
      destination, routes,
      destinations: Array.from(routes.keys(), id => getHex(id)!).filter(hex => hex !== destination),
      beaches: landingTargets(destination, crew),
    };
  }
  function beginLanding(plan: ReturnType<typeof planArrival>) {
    const { destination } = plan;
    boatHex = at = destination;
    routes = plan.routes;
    routeTiles = [...new Set([...routes.values()].flat())];
    destinations = plan.destinations;
    course = undefined;
    beaches = plan.beaches;
    personId = character.id;
    setPhase('landing');
    draw();
    canvas.focus({ preventScroll: true });
  }
  function cancelAim() {
    if (phase !== 'aiming') return;
    cursor = selected = undefined;
    setPhase('ready');
    draw();
    if (document.activeElement === pick) pick.blur();
  }
  function commitSail(hex: Hex | undefined) {
    if (phase !== 'aiming') return;
    const route = hex && routes.get(hex.id);
    if (!route) { cancelAim(); return; }
    if (route.length === 1) {
      sailed = route;
      cursor = selected = undefined;
      beginLanding(planArrival(route[0]));
    } else sail(route, course ?? sailCourse(route));
  }
  function sail(route: readonly Hex[], track: ReturnType<typeof sailCourse>) {
    shortSail = route.length - 1 <= sailCameraThreshold;
    const plan = planArrival(route.at(-1)!);
    sailed = route;
    cursor = selected = undefined;
    personId = character.id;
    setPhase('sailing');
    const start = performance.now();
    function advance(time: number) {
      const progress = reducedMotion.matches ? 1 : Math.min(1, Math.max(0, time - start) / track.duration);
      ({ at, toward } = track.sample(sailProgress(progress)));
      if (progress === 1) {
        beginLanding(plan);
      } else {
        draw();
        sailing = requestAnimationFrame(advance);
      }
    }
    advance(start);
  }
  function aim() {
    setPhase('aiming');
    draw();
  }
  pick.addEventListener('click', event => {
    if (ignoreClick && event.detail) return;
    if (phase === 'landing') { pickPerson(character.id); return; }
    if (phase === 'aiming') { cancelAim(); return; }
    if (phase !== 'ready') return;
    aim();
    canvas.focus({ preventScroll: true });
    if (!event.detail) {
      selectTarget(destinations[0]);
      draw();
    }
  }, { signal });
  pick.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || pick.disabled || (phase !== 'ready' && phase !== 'landing')) return;
    ignoreClick = false;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    pick.setPointerCapture(event.pointerId);
  }, { signal });
  pick.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    cursor = { x: event.clientX, y: event.clientY };
    card.style.translate = `${cursor.x - drag.x}px ${cursor.y - drag.y}px`;
    if (!drag.moved) {
      drag.moved = true;
      if (phase === 'landing') pickPerson(character.id, false);
      else aim();
    }
    cursor = { x: event.clientX, y: event.clientY };
    draw();
  }, { signal });
  function endDrag(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    const moved = drag.moved;
    drag = undefined;
    card.style.translate = '';
    if (!moved) return;
    ignoreClick = true;
    if (event.type !== 'pointerup') {
      if (phase === 'landing') placePerson(undefined);
      else cancelAim();
      return;
    }
    cursor = { x: event.clientX, y: event.clientY };
    draw();
    if (phase === 'landing') placePerson(selected);
    else commitSail(selected);
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    pick.addEventListener(event, endDrag, { signal });
  }
  function clearCardDrag() {
    if (!drag) return;
    const { id } = drag;
    drag = undefined;
    ignoreClick = true;
    card.style.translate = '';
    if (pick.hasPointerCapture(id)) pick.releasePointerCapture(id);
  }
  canvas.addEventListener('pointermove', event => {
    if (phase !== 'aiming' && !(phase === 'landing' && personId)) return;
    cursor = { x: event.clientX, y: event.clientY };
    draw();
  }, { signal });
  canvas.addEventListener('pointerleave', () => {
    if ((phase !== 'aiming' && phase !== 'landing') || drag) return;
    cursor = undefined;
    selectTarget(undefined);
    draw();
  }, { signal });
  const groundFields = (terrain: Hex['terrain']): TileFields => ({
    label: HEX_TILE_TYPES[terrain].label, kind: 'ground', faction: 'neutral', count: 1, mood: 'neutral',
    tags: [terrain], links: [],
  });
  function inspectHex(hex: Hex, opener?: HTMLElement) {
    const ground = groundFields(hex.terrain);
    const populated = populatedTiles.get(hex.id);
    const crewHere = crew.filter(person => person.shore === hex.id).map(person => tileOccupant(person.occupant));
    if (populated) {
      const { place, slots } = populated.tile;
      inspector.show(place, { related: [place, ground, ...new Set([...slots.values()].map(item => item.occupant)), ...crewHere], opener });
      return;
    }
    const trees = forestOccupant(hex.id);
    if (trees) {
      const forest = resolveTile({ ground: 'land', recipe: 'forest' }).place;
      inspector.show(forest, { related: [forest, ground, trees], opener });
    } else inspector.show(ground, { related: [ground, ...crewHere], opener });
  }
  shell.stage.addEventListener('click', event => {
    if (inspector.card.contains(event.target as Node) || slot.contains(event.target as Node)) return;
    if (phase === 'sailing') {
      personId = undefined;
      updateCrew();
      return;
    }
    if (phase !== 'aiming' && !(phase === 'landing' && personId)) {
      if (event.target !== canvas) return;
      const { left, top } = canvas.getBoundingClientRect();
      const x = event.clientX - left, y = event.clientY - top;
      const fields = hitTileItem(inspectHits, x, y);
      if (fields) { inspector.show(fields, { opener: canvas }); return; }
      const hex = visibleLandHex(view, { x, y }, true);
      if (hex) inspectHex(hex, canvas);
      else inspector.show(groundFields('water'), { opener: canvas });
      return;
    }
    cursor = { x: event.clientX, y: event.clientY };
    draw();
    if (phase === 'landing') placePerson(selected);
    else commitSail(selected);
  }, { signal });
  function rotate(step: number) {
    cancelAnimationFrame(animation);
    target += step * QUARTER_TURN;
    if (reducedMotion.matches) {
      yaw = target;
      draw();
      return;
    }
    const start = yaw, goal = target, now = performance.now();
    function advance(time: number) {
      const progress = islandTurnProgress(Math.max(0, time - now));
      yaw = start + (goal - start) * progress;
      draw();
      if (progress < 1) animation = requestAnimationFrame(advance);
    }
    animation = requestAnimationFrame(advance);
  }
  // Chromium reports trackpad pinch as Ctrl+wheel; Safari emits gesture events.
  shell.stage.addEventListener('wheel', event => {
    if (event.ctrlKey) event.preventDefault();
  }, { passive: false, signal });
  for (const gesture of ['gesturestart', 'gesturechange']) {
    shell.stage.addEventListener(gesture, event => event.preventDefault(), { passive: false, signal });
  }
  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
    if (phase === 'aiming' || (phase === 'landing' && personId)) {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (phase === 'landing') { clearCardDrag(); placePerson(undefined); }
        else { clearCardDrag(); cancelAim(); }
      } else if (event.target === canvas && event.key.startsWith('Arrow')) {
        event.preventDefault();
        cursor = undefined;
        const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
        const choices = phase === 'landing' ? [...beaches.map(target => target.hex), ...destinations] : destinations;
        const i = selected ? choices.indexOf(selected) + step : 0;
        selectTarget(choices[(i + choices.length) % choices.length]);
        draw();
      } else if (event.target === canvas && ['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        if (phase === 'landing') placePerson(selected);
        else commitSail(selected);
      }
      return;
    }
    if (event.key.toLowerCase() === 'q') rotate(-1);
    else if (event.key.toLowerCase() === 'e') rotate(1);
    else if (event.target === canvas && ['Enter', ' ', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      const choices = [...populatedTiles.keys(), ...forestTileArt.keys()];
      keyboardTile = (keyboardTile + (event.key === 'ArrowLeft' ? -1 : 1) + choices.length) % choices.length;
      inspectHex(getHex(choices[keyboardTile])!, canvas);
    }
  }, { signal: shell.signal });
  const resize = new ResizeObserver(draw);
  resize.observe(canvas);
  setPhase('ready');
  draw();
  if (!reducedMotion.matches) idleFrame = requestAnimationFrame(idle);
  return {
    destroy() {
      resize.disconnect();
      cancelAnimationFrame(idleFrame);
      departure?.cancel();
      clearCardDrag();
      for (const frame of [animation, sailing]) cancelAnimationFrame(frame);
    },
    snapshot: () => ({
      columns: BOARD_COLUMNS, rows: BOARD_ROWS, hexWidth: HEX_WIDTH, hexes: GAMEPLAY_HEXES, yaw,
      phase, boatAt: at, eligible: Array.from(routes.keys()),
      crew: crew.map(person => ({ ...person })), landing: beaches.map(({ hex, remaining }) => ({ id: hex.id, remaining })),
      route: (selected ? routes.get(selected.id) : sailed)?.map(hex => hex.id),
    }),
    worldToScreen: point => view.point(point),
  };
}
