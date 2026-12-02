import type { TileFields, TileHit } from '../components/tile-recipes';
import { action, el } from './ui';
import './tile-inspector.css';

export function hitTileItem(hits: readonly TileHit[], x: number, y: number) {
  for (let i = hits.length - 1; i >= 0; i--) {
    const { bounds: b, fields } = hits[i];
    if (x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height) return fields;
  }
}

export function createTileInspector(signal: AbortSignal) {
  const card = el('article', 'p-tile-inspector p-pixel-frame');
  card.setAttribute('aria-label', 'Inspect');
  card.hidden = true;
  const header = el('div', 'p-tile-inspector-header');
  const title = el('h3');
  const close = action('Close', () => hide(true), signal);
  close.setAttribute('aria-label', 'Close inspect card');
  header.append(title, close);
  const list = el('dl');
  const related = el('div', 'p-tile-inspector-related');
  card.append(header, list, related);
  let opener: HTMLElement | undefined;
  function hide(restoreFocus = false) {
    card.hidden = true;
    if (restoreFocus) opener?.focus({ preventScroll: true });
  }
  function show(fields: TileFields, options: { related?: readonly TileFields[]; opener?: HTMLElement } = {}) {
    if (options.opener) opener = options.opener;
    const others = options.related ?? [];
    title.textContent = fields.label;
    list.replaceChildren(...[
      ['Kind', fields.kind], ['Faction', fields.faction], ['Count', String(fields.count)], ['Mood', fields.mood],
      ['Tags', fields.tags.join(', ') || 'None'], ['Links', fields.links.join(', ') || 'None'],
    ].flatMap(([label, value]) => [el('dt', '', label), el('dd', '', value)]));
    const restore = related.contains(document.activeElement);
    related.replaceChildren(...others.filter(item => item !== fields).map(item =>
      action(item.label, () => { show(item, { related: others }); }, signal)));
    card.hidden = false;
    if (options.opener || restore) close.focus({ preventScroll: true });
  }
  card.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); hide(true); }
  }, { signal });
  return { card, show, hide };
}
