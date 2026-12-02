# Export contract

**Status:** Proposed Phase 1 contract

Export neutral clay PNG with alpha, wireframe SVG/PNG, top mask and individual visible side masks, JSON metadata; optional GLB only if useful. All raster outputs for one configuration share dimensions, crop, origin and projection. Metadata includes schema version, geometry version, topology, full-precision world vertices, edge IDs, elevation level, anchor, camera convention, pixels per unit, projected landmarks and image dimensions. Define mask semantics (visible versus full geometric surface) explicitly. Export resolution and lighting remain experimental. Canonical export uses 40°/45° camera. No production schema frozen yet.

Phase 1 uses a provisional 96 px/world unit with 24 px padding and neutral face tones. The sprite, projected guide and all masks use a single registered frame, irrespective of zoom, pan, Top-down or exploded inspection. Individual side masks are selected by stable face ID. White mask pixels represent visible coverage after opaque terrain and character occlusion, before water tint; transparent pixels are outside that mask. The wireframe is an intentionally full-geometry diagnostic and can show edges hidden in the clay. The CPU exporter samples pixel centers, not antialiased edge coverage. No GLB is provided.
