import '../pilot/world-family.css';
import { type PilotController, type PilotShell } from '../pilot/ui';
import { studyLayout } from '../pilot/study';
import { mountIslandLandform } from '../world-family/island-landform';
import { uplandsStudyParameters } from './settings';

export async function mountUplandsStudy(shell: PilotShell, parameters: URLSearchParams): Promise<PilotController> {
  studyLayout(shell, 'Uplands study', 'World-space stone or a repeating tile. Live GPU material and wrapping controls.');
  shell.root.dataset.worldVersion = 'v2';
  return mountIslandLandform(shell, uplandsStudyParameters(parameters), shell.signal, { uplandsStudy: true });
}
