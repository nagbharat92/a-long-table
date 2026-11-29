import { animationFrame } from './animation';
import type { LibraryAsset } from './pack-catalog';
import './pack-art.css';

export function createPackArt(asset: LibraryAsset, options: { size?: number; hue?: number; label?: string } = {}) {
  const element = document.createElement('span');
  element.className = 'pack-art';
  const image = document.createElement('img');
  image.alt = options.label ?? '';
  image.decoding = 'async';
  image.src = `${import.meta.env.BASE_URL}character-lab-art/${asset.file}`;
  if (options.hue) image.style.filter = `hue-rotate(${options.hue}deg)`;
  image.addEventListener('error', () => { element.textContent = 'Preview unavailable'; }, { once: true });
  element.append(image);
  const frames = asset.frames ?? [];
  const timing = { id: asset.id, label: asset.label, durations: frames.map(frame => frame.duration), frames: frames.map((_, i) => i) };
  let index = -1;
  let previousSize = -1;
  function draw(time: number, size = options.size ?? 1) {
    const next = frames.length > 1 ? animationFrame(timing, time) : 0;
    if (index === next && previousSize === size) return;
    index = next;
    previousSize = size;
    const { x, y } = frames[index] ?? { x: 0, y: 0 };
    element.style.width = `${Math.ceil(asset.width * size)}px`;
    element.style.height = `${Math.ceil(asset.height * size)}px`;
    image.style.transform = `scale(${size}) translate(${-x}px, ${-y}px)`;
  }
  draw(0);
  return { element, draw, frames: frames.length, frame: () => index + 1,
    next: () => timing.durations.slice(0, (index + 1) % (frames.length || 1)).reduce((sum, duration) => sum + duration, 0) };
}
