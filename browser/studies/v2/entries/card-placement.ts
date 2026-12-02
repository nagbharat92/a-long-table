import { launch } from './launch-study';

launch('card-placement', {
  async 'card-placement'(shell, parameters, loading) {
    const { prepareBaseUi } = await import('./shape-study/base-ui');
    shell.signal.throwIfAborted();
    shell.root.classList.add('has-study-side-panel');
    const opening = prepareBaseUi(shell, true, 'Card Placement');
    opening.classList.add('base-opening');
    loading.replaceWith(opening);
    const { mountShapeStudy } = await import('./shape-study/explorer');
    shell.signal.throwIfAborted();
    return mountShapeStudy(shell, parameters, 'base');
  },
});
