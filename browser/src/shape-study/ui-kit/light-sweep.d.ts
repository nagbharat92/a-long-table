export function lightSweep(options?: {
  signal?: AbortSignal;
  onAvailability?: (state: 'ready' | 'static' | 'unavailable') => void;
}): (surface?: Element | null) => void;
export function bindLightSweep(root: HTMLElement, signal?: AbortSignal): void;
