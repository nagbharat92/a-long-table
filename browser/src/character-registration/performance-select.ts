import type { Easing } from '../components/performance-easing';
import { createLabField } from '../pilot/lab-workspace';
import { el } from '../pilot/ui';

export const easingOptions = [
  ['legacy', 'Legacy'], ['linear', 'Linear'], ['ease-in', 'Ease In'], ['ease-out', 'Ease Out'], ['ease-in-out', 'Ease In-Out'],
] as const satisfies readonly (readonly [Easing, string])[];

export function mountPerformanceSelect<T extends string>(panel: HTMLElement, label: string,
    options: readonly (readonly [T, string])[], read: () => T, write: (value: T) => void, signal: AbortSignal) {
  const select = el('select');
  for (const [value, name] of options) select.add(new Option(name, value));
  select.addEventListener('change', () => {
    const option = options.find(([value]) => value === select.value);
    if (option) write(option[0]);
  }, { signal });
  panel.append(createLabField(label, select));
  return () => { select.value = read(); };
}
