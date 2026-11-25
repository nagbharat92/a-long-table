import { launch } from './launch-study';

launch('style', {
  async style(shell, parameters) {
    const { mountStyleStudy } = await import('./style-study/explorer');
    shell.signal.throwIfAborted();
    return mountStyleStudy(shell, parameters);
  },
});
