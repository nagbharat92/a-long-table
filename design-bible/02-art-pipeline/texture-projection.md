# Texture projection

**Status:** Step 05 of Geometry Lab validates the baseline. Production projection and UV baking remain optional.

Compare 3D camera projection / UV baking onto reference geometry with continuous 2D warp. Fixed camera may make full 3D projection unnecessary. Single-view artwork cannot recover hidden surfaces, true depth or new lighting. Test whether projection improves alignment without damaging baked lip and texture continuity. Prefer export-time processing over runtime deformation. Do not build a production 3D pipeline unless comparison demonstrates benefit.

## Geometry Lab baseline

The viewing camera inspects the scene. The fixed 40° elevation / 45° yaw orthographic **projection camera** maps tile-local geometry into the captured reference frame. Tilting, orbiting, resizing or zooming the viewport never changes those source coordinates.

The reference exporter renders the selected tile's canonical footprint and the fixed 2.50-unit source height in isolation, relative to its top-center anchor, with clay faces, a padded transparent background, and a 1024 px long side. Export ignores block height, viewing camera, water, guides and neighboring tiles. The PNG embeds a versioned geometry specification in its `ALT-Terrain-Reference` text chunk.

Import PNGs uses the fixed source depth for every asset. Valid embedded metadata identifies the shape, or the active shape is used when metadata is absent. A different embedded depth is not placed. The original, reference and corrections are saved locally in the same browser and site origin.

The original PNG is decoded locally and kept separate from registration. Initial fitting preserves aspect ratio. Offsets are percentages of reference width and height; uniform scale is relative to that initial fit. Registration changes sampling, not source pixels or geometry. The fixed reference follows each block's top-center. A shorter block clips the paint; a deeper terrain column is filled with multiple blocks rather than stretching one image.

The existing CPU rasterizer blends unlit artwork into the selected tile's clay only where the fixed projection can see valid source coverage. Viewing depth still sorts terrain, water and pick targets. Back faces, projector-occluded regions and areas outside the authored column remain clay. Missing alpha remains clay unless the bounded [edge-padding pass](../03-development-tools/geometry-lab.md#texture-coverage) finds an original donor on that face with alpha 250–255. For samples at alpha 1–127 near the face boundary, eligible padding is composited behind the original foreground instead of replacing it. One image provides no hidden faces, relighting, or out-of-plane detail. The [landmark experiment](mesh-correction.md#geometry-lab-coarse-landmark-comparison) adds a separate sampling map; it is not production baking.

The [block clipping path](../03-development-tools/geometry-lab.md#fixed-artwork-source-and-clipping) samples top and corner bevels through the fixed artwork ray. Bottom bevels sample the registered wall at the cut. The same registration, deformation and reference-face padding apply.
