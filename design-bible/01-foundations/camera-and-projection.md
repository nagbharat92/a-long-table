# Camera and projection

**Status:** Locked camera; zoom bounds open

Orthographic, elevation 40° above horizontal, yaw 45°, no gameplay rotation. Pan and bounded zoom proposed. For world x,y,z and yaw a, elevation b, define u=s(x cos a − y sin a), v=s[(x sin a + y cos a) sin b − z cos b], plus screen origin. s is pixels per world unit. Use same convention in all exports; explicitly adapt Three.js axes. Inverse projection requires known height or ray intersection.

![Camera comparison](../diagrams/camera.svg)

30° elevation gives a 2:1 projected square diamond (26.565° is its projected edge angle); 35.264° true isometric; 40° chosen for ground visibility while retaining sculptural depth; 55° more map-like. At 45° yaw square top height/width = sin(40°) ≈0.643. Fixed camera reduces asset variants but does not eliminate occlusion. Hex orientation relative to camera and gameplay zoom still require visual validation. Development-only camera experiments must not silently change canonical exports.
