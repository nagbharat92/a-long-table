import { mountIslandExperience } from './ui/island-experience';
import type { GameView } from './render/game-view';

export function mountIslandExplorer(
  root: HTMLElement,
  parameters: URLSearchParams,
  signal: AbortSignal,
): Promise<GameView | undefined> {
  return mountIslandExperience(root, parameters, signal);
}
