import { launch } from './launch-study';
import { APPROVED_LIGHTING_V2 } from './lighting-v2/settings';

const title = 'Base Shapes V4';

launch('base-shapes-v4', {
  async 'base-shapes-v4'(shell, parameters, loading) {
    const { mountCameraV2 } = await import('./shape-study/camera-v2/mount');
    return mountCameraV2(shell, parameters, loading, {
      title,
      description: 'Explore the shape of the Lowlands and its coastline.',
      lighting: APPROVED_LIGHTING_V2,
      cameraControls: false,
    });
  },
}, title);
