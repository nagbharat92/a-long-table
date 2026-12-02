import './benches.css';
import { el, type PilotShell } from '../pilot/ui';
import { button } from '../shape-study/ui-kit/ui-kit.js';

export async function mountBenches(shell: PilotShell, parameters: URLSearchParams) {
  const sidebar = shell.root.querySelector<HTMLElement>('.p-panel')!;
  const header = sidebar.querySelector<HTMLElement>('.p-panel-header')!;
  const lowlands = el('div', 'benches-lowlands');
  lowlands.append(sidebar.querySelector<HTMLElement>('.p-panel-scroll')!);
  const benchControls = el('div', 'p-panel-scroll');
  benchControls.setAttribute('aria-label', 'Bench controls');
  const panels = [
    { key: 'benches', label: 'Benches', panel: benchControls },
    { key: 'lowlands', label: 'Lowlands', panel: lowlands },
  ];
  const tabs = el('div', 'benches-tabs');
  tabs.role = 'tablist';
  tabs.setAttribute('aria-label', 'Terrain layers');
  const controls = panels.map(({ key, label, panel }, index) => {
    const tab = button(label, { signal: shell.signal, onClick: () => select(index) });
    tab.id = `benches-tab-${key}`;
    tab.role = 'tab';
    panel.id = `benches-panel-${key}`;
    panel.role = 'tabpanel';
    panel.setAttribute('aria-labelledby', tab.id);
    tab.setAttribute('aria-controls', panel.id);
    tabs.append(tab);
    return tab;
  });
  function select(index: number) {
    shell.root.dataset.benchesTab = panels[index].key;
    controls.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      panels[i].panel.hidden = i !== index;
    });
  }
  tabs.addEventListener('keydown', event => {
    const index = controls.findIndex(tab => tab === event.target);
    if (index < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1
      : event.key === 'ArrowLeft' ? (index - 1 + controls.length) % controls.length
      : event.key === 'ArrowRight' ? (index + 1) % controls.length : undefined;
    if (next === undefined) return;
    event.preventDefault();
    select(next);
    controls[next].focus();
  }, { signal: shell.signal });
  shell.subject.append(el('h1', '', 'Benches'));
  header.after(tabs, ...panels.map(({ panel }) => panel));
  shell.stage.setAttribute('aria-label', 'Shared island scene');
  select(0);

  try {
    const { mountShapeStudy } = await import('../shape-study/explorer');
    shell.signal.throwIfAborted();
    return await mountShapeStudy({
      ...shell,
      showError(cause) {
        const tabHadFocus = tabs.contains(document.activeElement);
        select(1);
        if (tabHadFocus) controls[1].focus();
        shell.showError(cause);
      },
    }, parameters, 'lowlands', benchControls);
  } catch (cause) {
    select(1);
    throw cause;
  }
}
