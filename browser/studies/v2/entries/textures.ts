import { launch } from './launch-study';

launch('textures', {
  async textures(shell, parameters) {
    const { mountTextureStudy } = await import('./texture-study/explorer');
    shell.signal.throwIfAborted();
    return mountTextureStudy(shell, parameters);
  },
});
