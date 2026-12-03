import { el, type PilotController, type PilotShell } from './ui';
import { demoGroups, homeDemos, launchHref } from './demo-catalog';
import './home-gallery.css';

function thumbnail(filename: string): HTMLImageElement {
  const image = el('img');
  image.src = `${import.meta.env.BASE_URL}demo-thumbnails/${filename}.jpg`;
  image.alt = '';
  image.width = 808;
  image.height = 700;
  image.loading = 'lazy';
  return image;
}

export function mountHomeGallery(shell: PilotShell, parameters: URLSearchParams): PilotController {
  shell.root.classList.add('p-home');
  shell.stage.setAttribute('aria-label', 'Demo library');
  const header = el('header', 'p-home-header');
  const identity = el('div');
  identity.append(el('h1', '', 'a long table'), el('p', 'p-muted', 'A small world, in progress.'));
  const shortcuts = el('nav', 'p-home-shortcuts');
  shortcuts.setAttribute('aria-label', 'Demo sections');
  header.append(identity, shortcuts);
  const content = el('div', 'p-home-content');
  const navigation = el('nav', 'p-home-directory');
  navigation.setAttribute('aria-label', 'Explorers');
  for (const group of demoGroups) {
    const entries = homeDemos.filter(demo => demo.group === group.id);
    const section = el('section', 'p-home-group');
    const heading = el('h2', '', group.title);
    heading.id = `home-${group.id}`;
    heading.tabIndex = -1;
    section.setAttribute('aria-labelledby', heading.id);
    const shortcut = el('a', 'p-route-link', group.title);
    shortcut.href = `#/?section=${group.id}`;
    shortcuts.append(shortcut);
    const grid = el('div', 'p-home-grid');
    for (const demo of entries) {
      const item = el('div', 'p-home-item');
      const link = el('a', 'p-home-card');
      link.href = launchHref(demo, import.meta.env.BASE_URL);
      link.setAttribute('aria-label', demo.title);
      const caption = el('div', 'p-home-caption');
      caption.append(el('h3', '', demo.title), el('p', 'p-muted', demo.description));
      if (demo.image) link.append(thumbnail(demo.image));
      link.append(caption);
      item.append(link);
      if (demo.variations) {
        const variations = el('div', 'p-home-variations');
        for (const variant of demo.variations) {
          const variation = el('a', '', variant.title);
          variation.href = launchHref(variant, import.meta.env.BASE_URL);
          variations.append(variation);
        }
        item.append(variations);
      }
      grid.append(item);
    }
    section.append(heading, el('p', 'p-muted p-home-group-description', group.description), grid);
    navigation.append(section);
  }
  content.append(navigation);
  shell.stage.append(header, content);
  const selected = demoGroups.find(group => group.id === parameters.get('section'));
  if (selected) {
    const heading = navigation.querySelector<HTMLElement>(`#home-${selected.id}`);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'start' });
  }
  return {
    destroy: () => { shell.root.classList.remove('p-home'); },
    snapshot: () => ({ demos: homeDemos.map(demo => demo.id) }),
  };
}
