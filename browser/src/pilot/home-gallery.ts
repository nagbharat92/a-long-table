import { el, type PilotController, type PilotShell } from './ui';
import { demoGroups, demoHref, getDemo, homeDemos, launchHref, type Demo } from './demo-catalog';
import './home-gallery.css';

function thumbnail(demo: Demo, lazy: boolean): HTMLImageElement {
  const image = el('img');
  image.src = `${import.meta.env.BASE_URL}demo-thumbnails/${demo.image}.jpg`;
  image.alt = '';
  image.width = 808;
  image.height = 700;
  if (lazy) image.loading = 'lazy';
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
      const link = el('a', 'p-home-card');
      link.href = demo.group === 'shared' ? launchHref(demo, import.meta.env.BASE_URL) : demoHref(demo.id);
      link.setAttribute('aria-label', demo.title);
      const image = thumbnail(demo, true);
      const caption = el('div', 'p-home-caption');
      caption.append(el('h3', '', demo.title), el('p', 'p-muted', demo.description));
      link.append(image, caption);
      grid.append(link);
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

export function mountDemoPage(shell: PilotShell, parameters: URLSearchParams): PilotController {
  const demo = getDemo(parameters.get('id'));
  if (!demo) throw new Error('That demo is not available here. Return Home and choose a demo.');
  const group = demoGroups.find(item => item.id === demo.group)!;
  shell.root.classList.add('p-home', 'p-demo-page');
  shell.stage.setAttribute('aria-label', 'Demo details');
  document.title = demo.title;

  const header = el('header', 'p-home-header');
  const back = el('a', 'p-demo-back', `Back to ${group.title} demos`);
  back.href = `#/?section=${group.id}`;
  header.append(back);

  const content = el('article', 'p-home-content p-demo-content');
  const details = el('div', 'p-demo-details');
  const title = el('h1', '', demo.title);
  title.tabIndex = -1;
  const makeLink = (destination: Parameters<typeof launchHref>[0], label: string, style: string) => {
    const link = el('a', style, label);
    link.href = launchHref(destination, import.meta.env.BASE_URL);
    if (destination.app) {
      link.target = '_blank';
      link.rel = 'noopener';
    }
    return link;
  };
  const launch = makeLink(demo, 'Open demo', 'p-button p-primary');
  details.append(title, el('p', 'p-muted', demo.description), launch);
  if (demo.variations) {
    const variations = el('nav', 'p-demo-variations');
    variations.setAttribute('aria-label', 'Demo variations');
    for (const variant of demo.variations) variations.append(makeLink(variant, variant.title, 'p-route-link'));
    details.append(variations);
  }
  content.append(details, thumbnail(demo, false));
  shell.stage.append(header, content);
  title.focus({ preventScroll: true });
  return { destroy: () => { shell.root.classList.remove('p-home', 'p-demo-page'); }, snapshot: () => ({ demo: demo.id }) };
}
