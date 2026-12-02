import './base-ui.css';
import { face } from './ui-kit/ui-kit.js';

export function baseViewBar(bar: HTMLElement): void {
  bar.classList.add('pixel-frame', 'alt-base-bar');
  baseViewControls(bar);
}

export function baseViewControls(group: HTMLElement): void {
  for (const control of group.querySelectorAll<HTMLButtonElement>('button.view-hud-button:not(.key)')) {
    control.classList.remove('p-button');
    control.classList.add('key');
    face(control, true);
  }
}
