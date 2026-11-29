import { launch } from './launch-study';

launch('cloud-shapes', {
  async 'cloud-shapes'(shell, parameters, loading) {
    const { prepareBaseUi } = await import('./shape-study/base-ui');
    shell.signal.throwIfAborted();
    const opening = prepareBaseUi(shell);
    opening.classList.add('base-opening');
    loading.replaceWith(opening);
    const { mountShapeStudy } = await import('./shape-study/explorer');
    shell.signal.throwIfAborted();
    return mountShapeStudy(shell, parameters, 'base');
  },
});
