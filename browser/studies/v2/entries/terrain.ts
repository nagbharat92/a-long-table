import { launch } from './launch-study';

launch('base', {
  async base(shell, parameters, loading) {
    const { prepareBaseUi } = await import('./shape-study/base-ui');
    shell.signal.throwIfAborted();
    const opening = prepareBaseUi(shell);
    opening.classList.add('base-opening');
    loading.replaceWith(opening);
    const { mountShapeStudy } = await import('./shape-study/explorer');
    shell.signal.throwIfAborted();
    return mountShapeStudy(shell, parameters, 'base');
  },
  async uplands(shell, parameters) {
    const { mountShapeStudy } = await import('./shape-study/explorer');
    shell.signal.throwIfAborted();
    return mountShapeStudy(shell, parameters, 'uplands');
  },
  async 'uplands-material'(shell, parameters) {
    const { mountUplandsStudy } = await import('./uplands-study/explorer');
    shell.signal.throwIfAborted();
    return mountUplandsStudy(shell, parameters);
  },
});
