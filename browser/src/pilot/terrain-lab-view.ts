import { createLabToolbarPopover } from './lab-workspace';
import { action, slider } from './ui';

export function measuredSlider(
  label: string, min: number, max: number, step: number, initial: number, format: (value: number) => string,
  change: (value: number) => void, signal: AbortSignal,
) {
  const field = slider(label, min, max, step, initial, value => {
    showValue(value);
    change(value);
  }, signal, { resetTo: initial });
  const input = field.querySelector('input')!;
  const output = field.querySelector('output')!;
  function showValue(value: number) {
    const text = format(value);
    output.value = text;
    input.setAttribute('aria-valuetext', text);
  }
  showValue(initial);
  return { field, set(value: number) { input.value = String(value); showValue(value); } };
}

export function terrainCameraControls(signal: AbortSignal, initial: { yaw: number; elevation: number }, actions: {
  yaw: (value: number) => void; elevation: (value: number) => void; reset: () => void;
}) {
  const camera = createLabToolbarPopover('Camera', signal);
  const degrees = (value: number) => `${value}°`;
  const elevation = measuredSlider('Camera elevation', 5, 90, 1, initial.elevation, degrees, actions.elevation, signal);
  const yaw = measuredSlider('Camera yaw', 0, 360, 1, initial.yaw, degrees, actions.yaw, signal);
  camera.content.append(elevation.field, yaw.field, action('Reset camera', () => {
    elevation.set(initial.elevation);
    yaw.set(initial.yaw);
    actions.reset();
  }, signal));
  return camera.element;
}

export function fitTerrainView(
  bounds: { x: number; y: number; width: number; height: number }, width: number, height: number, clearance: number,
) {
  const padding = Math.min(42, width * .075, height * .075);
  const verticalPadding = Math.min(height / 4, Math.max(padding, clearance));
  return { x: bounds.x, y: bounds.y, scale: Math.min(
    (width - 2 * padding) / bounds.width, (height - 2 * verticalPadding) / bounds.height,
  ) };
}
