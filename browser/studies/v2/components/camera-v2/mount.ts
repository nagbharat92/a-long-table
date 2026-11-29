import type { LightingV2Settings } from '../../lighting-v2/settings';
import type { PilotShell } from '../../pilot/ui';
import type { createTextureLowlands } from '../../texture-study/lowlands';
import { prepareBaseUi } from '../base-ui';

type Island = ReturnType<typeof createTextureLowlands>;

export interface CameraV2Study {
  title: string;
  description: string;
  lighting?: LightingV2Settings;
  lightingControls?: boolean;
  cameraControls?: boolean;
  environment?: URLSearchParams;
  terrain?: {
    generate(seed: number): Island;
    build(seed: number, signal: AbortSignal): Promise<Island>;
  };
}

export async function mountCameraV2(
  shell: PilotShell, parameters: URLSearchParams, loading: { replaceWith(node: HTMLElement): void }, study: CameraV2Study,
) {
  shell.signal.throwIfAborted();
  shell.root.classList.add('has-study-side-panel');
  const opening = prepareBaseUi(shell, true, study.title);
  opening.classList.add('base-opening');
  loading.replaceWith(opening);
  const { mountShapeStudy } = await import('../explorer');
  shell.signal.throwIfAborted();
  return mountShapeStudy(shell, parameters, 'base', study);
}
