import '../pilot/world-family.css';
import '../pilot/study-side-panel.css';
import { el, type PilotController, type PilotShell } from '../pilot/ui';
import { mountIslandLandform } from '../world-family/island-landform';
import { waterStudyParameters } from './settings';

export async function mountWaterStudy(shell: PilotShell, parameters: URLSearchParams): Promise<PilotController> {
  shell.root.querySelector('.p-route-nav')?.remove();
  shell.root.classList.add('p-world-family', 'has-study-side-panel');
  shell.subject.append(
    el('h1', '', 'Water study'),
    el('p', 'p-muted', 'One flat island. Small shores, broad beaches and open water.'),
  );
  return mountIslandLandform(shell, waterStudyParameters(parameters), shell.signal, { waterStudy: true });
}
