# Mesh correction

**Status:** Experimental, Phase 4

Test continuous 2D deformation across the entire artwork, with shared mesh vertices and triangles. Map source landmarks to canonical targets, protect important features and allow flexible shoulder regions. Compare rigid alignment, piecewise affine warp and optional ARAP-style regularization. Reject foldovers (nonpositive Jacobian determinant) and measure stretch. Inspect lip continuity, texture distortion, alpha filtering and seams. Separate top/side warps may break the baked transition; compare rather than assume. A warp cannot recover missing surfaces or fix inconsistent lighting. Reject severe outliers instead of forcing every asset to fit.

## Geometry Lab: coarse landmark comparison

The Texturing inspector compares **Registered** (uniform registration) and **Corrected** (landmark mapping) independently. Select one square tile, import a PNG, and open **Edit landmarks** to see the full source beside a canonical rendering of the captured column. The connector mesh follows the seven actual visible vertices of that reference: four on top and three at the bottom. Source coordinates are image pixels, independent of editor pan or zoom. The starting points invert the default aspect fit, not the current Registered settings.

Each canonical triangle provides weights for interpolating the corresponding source pixels directly. The top and both visible sides share the same landmark identities along their joins. Corrections do not change the terrain or write a replacement PNG. An invalid edit is rejected without moving the other landmarks. The fixed projector retains its visibility and clay fallback rules in the normal viewport. The split preview shows the authored height even if the live terrain has since been edited. This experiment does not recover occluded pixels; it measures distortion but does not force stable areas or constrain stretch. It requires a square reference with visible sides; hexes still use Registered.

**Auto-detect landmarks** proposes a mapping from the untouched artwork. The editor remains the visual check and fallback; invalid or inconclusive results do not replace the last valid edit. See [asset registration](asset-registration.md) for the detector, diagnostics and no-browser workflow.

## Geometry Lab: continuous mesh experiment

The mesh covers the original image, including a fixed, padded border. It inserts structural pins and shared intermediate vertices along the registered top and side edges. At full strength the pins and edge samples land on the corresponding canonical points; at zero strength the image uses the existing uniform placement. A smooth Gaussian displacement field moves the remaining vertices. Trace samples influence the field by discouraging changes in the curve's local shape, not by snapping it to the straight terrain edge. Positive signed triangle area is required over the entire strength range. Together with the fixed outer boundary, this prevents a folded or overlapping mesh. Severe registrations can be rejected rather than forced to fit.

At draw time the existing projector locates each visible canonical sample in the mesh and uses barycentric weights to fetch the original PNG pixel. Shared vertices give the same interpolation along adjoining triangle edges. The existing face ownership, clipping, alpha blend, and water tint still apply. The experiment is not a silhouette completion step; it cannot create missing opaque artwork or remove a painted seam. See [Geometry Lab](../03-development-tools/geometry-lab.md#continuous-mesh-experiment) for the comparison controls and fallback.
