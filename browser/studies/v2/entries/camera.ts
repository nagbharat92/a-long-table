import { launch } from './launch-study';

launch('camera', {
  async camera(shell, parameters, loading) {
    const { mountCameraV2 } = await import('./shape-study/camera-v2/mount');
    return mountCameraV2(shell, parameters, loading, {
      title: 'Camera',
      description: 'Explore camera views of the island.',
      lightingControls: true,
    });
  },
});
