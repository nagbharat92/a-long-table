import { launch } from './launch-study';

launch('benches', {
  async benches(shell, parameters) {
    const { mountBenches } = await import('./benches-study/explorer');
    shell.signal.throwIfAborted();
    return mountBenches(shell, parameters);
  },
  async paths(shell, parameters) {
    const { mountPathsStudy } = await import('./paths-study/explorer');
    shell.signal.throwIfAborted();
    return mountPathsStudy(shell, parameters);
  },
});
