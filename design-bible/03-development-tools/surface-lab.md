# Surface Lab

**Status (2026-12-02):** Paused at the [Geometry and Surface Labs development checkpoint](../04-planning/roadmap.md#geometry-and-surface-labs-checkpoint). These are independent visual experiments, not production terrain materials.

[Surface Lab](http://127.0.0.1:5185/#/surface-lab) tests how much one terrain artwork can vary before repetition gives way to visible patchwork. The comparison is a flat, dry 7 × 7 grid of 2.50-unit square tiles, with 1.00-unit beveled blocks. Every tile uses the same grass PNG. There are no props, terrain edits, artwork imports, or terrain sets.

[Geometry Lab](geometry-lab.md) owns the column builder and artwork preparation; Surface Lab consumes its actual geometry, registration, block projection and rasterizer. The shared workspace, canonical oblique camera, Fit, Guides and viewport navigation are used without adding a mode to Geometry Lab.

## Three independent experiments

| Tab | Coordinates | Colour behaviour |
|---|---|---|
| Uniform | Grid address and seed | One signed brightness, saturation and hue adjustment per tile, applied across its top, bevels and walls. |
| Tile Noise | Tile-local XY in world units, with a deterministic offset per grid address | The mask blends from the original artwork at black to the tile's full signed adjustment at white. Different tiles get different patterns. |
| World Noise | Continuous world XY at the top plane | No per-tile colour randomization. Black applies the negative slider limits, midpoint grey is neutral and white applies the positive limits. |

Tabs keep independent settings, seed and enable state for the session; only the active tab renders. Defaults are enabled, ±11% brightness, ±9% saturation, ±3° hue and seed `902479`. Brightness multiplies RGB; saturation scales colour distance from luminance; hue uses a luminance-based RGB rotation. Turning an effect off restores the original artwork; zero colour strengths do the same unless Show mask is active. Reset restores only the active tab. Shuffle Seed advances its seed without changing the controls. Shuffle Noise chooses another family and adjusts its parameters without changing its seed or colour settings.

The inspector keeps shuffle and Reset in a footer below the scrolling settings. **Shuffle All** in either noise tab changes its seed, noise family and parameters, and all three colour strengths in one click. It keeps Show mask and the other tabs unchanged. Colour rolls stay within ±5–22% brightness, ±0–18% saturation and ±0–8° hue; the manual sliders retain their full ranges. Both shuffle actions stay in the same spot even as controls appear or disappear between noise families.

## Noise and projection

The sampler uses the existing FastNoise Lite dependency for Perlin, OpenSimplex2S, Value, cellular distance and OpenSimplex fBm. Domain warping uses two decorrelated OpenSimplex channels to displace the fBm sample point. Both noise tabs start on three-octave fBm: Tile Noise at 0.45 per world unit and World Noise at 0.16. Frequency has the same units in both tabs. Contrast scales the distance from the mask midpoint, coverage bias shifts the mask values rather than measuring affected area, and inversion flips the result. Octaves and warp strength appear only where they apply.

The renderer prepares the PNG once and caches the original rendered artwork and visible faces at draft and full resolutions. It samples a seed-stable field using the same orthographic projection and affects only visible horizontal top faces. Sidewalls and bevels keep their original artwork, so those narrow bevel borders are intentionally visible even in the continuous World Noise mask. Show mask draws the same grayscale samples used for colour. RGB is written to a separate buffer without changing the PNG, registration, geometry, depth, or alpha. Strong settings can clip highlights. The noise grids use 20 draft and 96 full sample intervals per tile width with bilinear interpolation; the finest octaves at extreme frequencies are approximate.

The demand scheduler coalesces input, caps draft raster work at 72,000 pixels, and restores up to 2× density after 120 ms of quiet. Camera changes rerasterize the shared scene on its existing worker. A separate worker builds the scalar noise field only when its parameters change; colour sliders reuse the field and the projected mask. There is no shader, new material system, or generated replacement artwork.

## Local performance check

Measured on the 49-tile scene at 1440 × 960 CSS pixels in headless Edge Canary 160, using 24 updates per slider or orbit sweep. At 2× density, Tile Noise brightness settled in 143 ms, Tile Noise frequency in 271 ms, and a World Noise warp sweep at six octaves in 461 ms. Median main-thread draft paint for those three sweeps was 0.4–0.7 ms. The first brightness draft took 42 ms with a cold draft raster. The first frequency and warp draft paints took about 7 ms, but could still display the previous mask while the requested field was in flight. The tested warped world orbit returned to full detail in 1.33 s. At 1× the corresponding settle times were 134, 250, 451 and 450 ms. Higher density and expensive settings can thus keep a coarse preview visible after interaction ends. These local observations are not a frame-rate guarantee.

## What the comparison established

- Uniform was visually useful on the flat grass grid with the provisional strengths above. It changes each tile as a whole; it does not remove repeated motifs in the source PNG.
- Tile Noise demonstrates within-tile variation, but neighbouring patterns intentionally restart. World Noise keeps the sampled field continuous across tile boundaries; it does not hide the unmodulated bevels or seams in the underlying artwork.
- The comparison did not select a production technique, validate varied terrain and materials, or establish that combining the effects would improve gameplay readability.

## Deferred surface experiments

Not implemented or scheduled: elevation masks, cavity detection, exposed-edge masks, surface orientation, water proximity, layer boundaries, noise-based gradient breakup, texture blending, grain, and decals. Reopen an experiment only when gameplay or playtesting identifies a concrete need.
