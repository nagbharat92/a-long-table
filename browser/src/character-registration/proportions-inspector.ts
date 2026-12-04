import { adjustProportions, neutralProportions, proportionRange, type Proportions, type ProportionTarget } from '../components/performance-proportions';
import { createLabToggle } from '../pilot/lab-workspace';
import { measuredSlider } from '../pilot/terrain-lab-view';
import { action } from '../pilot/ui';

export function mountProportions(panel: HTMLElement, defaults: ProportionTarget,
    read: () => ProportionTarget, write: (value: ProportionTarget, interactive?: boolean) => void,
    commit: () => void, signal: AbortSignal) {
  const { min, max, step } = proportionRange;
  const axes: (keyof Proportions)[] = ['horizontal', 'vertical'];
  const sliders = axes.map(axis => {
    const slider = measuredSlider(axis === 'horizontal' ? 'Horizontal scale' : 'Vertical scale',
      min, max, step, defaults[axis], value => `${value.toFixed(2)}×`,
      value => write(adjustProportions(read(), axis, value), true), signal);
    const input = slider.field.querySelector('input')!;
    for (const event of ['change', 'dblclick']) input.addEventListener(event, commit, { signal });
    panel.append(slider.field);
    return slider;
  });
  const linked = createLabToggle('Preserve apparent area', read().preserveArea, preserveArea => {
    const value = { ...read(), preserveArea };
    write(preserveArea ? adjustProportions(value, 'horizontal', value.horizontal) : value);
  }, signal);
  panel.append(linked.element, action('Reset proportions', () => write({ ...read(), ...neutralProportions }), signal));
  return () => {
    const value = read();
    sliders.forEach((slider, index) => slider.set(value[axes[index]]));
    linked.input.checked = value.preserveArea;
  };
}
