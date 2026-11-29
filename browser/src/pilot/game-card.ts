import { el } from './ui';
import './game-card.css';

export type GameCardOptions = ({ kind: 'empty' } | ({
  title: string;
  art: HTMLElement;
} & ({ kind: 'order'; rule: string; followUp?: string } | { kind: 'person' }))) & {
  width?: number;
  faceColor?: string;
  textColor?: string;
};

export function createGameCard(options: GameCardOptions) {
  const card = el('article', 'p-game-card p-pixel-frame');
  card.dataset.kind = options.kind;
  if (options.width !== undefined) card.style.setProperty('--game-card-width', `${options.width}px`);
  if (options.faceColor !== undefined) card.style.setProperty('--game-card-face', options.faceColor);
  if (options.textColor !== undefined) card.style.setProperty('--game-card-text', options.textColor);
  if (options.kind === 'empty') {
    card.setAttribute('aria-hidden', 'true');
    return card;
  }
  card.setAttribute('aria-label', options.title);
  const title = el('h3', 'p-game-card-title', options.title);
  const art = el('div', 'p-game-card-art');
  art.append(options.art);

  card.append(title, art);
  if (options.kind === 'order') {
    const rules = el('div', 'p-game-card-rules');
    rules.append(el('p', '', options.rule));
    if (options.followUp) rules.append(el('p', 'p-game-card-follow-up', options.followUp));
    card.append(rules);
  }
  return card;
}
