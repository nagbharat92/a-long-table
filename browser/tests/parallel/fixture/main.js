import { shared } from './shared.js';

const mode = location.hash.slice(2).split('?')[0];
const feature = mode === 'character' ? await import('./character.js') : await import('./foraging.js');
document.querySelector('h1').textContent = feature.title;
document.querySelector('#shared').textContent = shared;
window.sessionToken = crypto.randomUUID();
