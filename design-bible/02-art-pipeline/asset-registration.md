# Asset registration

**Status:** Geometry Lab automation baseline. Production approval, baking and batch management remain out of scope.

## Single-asset processing

Run from `browser/` with Node 22.12 or later, installed project dependencies and Python 3 with Pillow available:

```sh
node scripts/register-terrain-artwork.mjs \
  "$HOME/Downloads/Isometric Lush Grass Terrain Tile.png" \
  --extrusion 0.50 --output grass-registration.json
```

Use `--reference path/to/reference.json` instead of `--extrusion` when the authored reference is known from metadata. The CLI reads reference JSON, not the embedded PNG chunk. `--extrusion` constructs the current canonical square reference and is an explicit assumption, not an image-derived measurement. The command writes a report to stdout unless `--output` is supplied; it will not overwrite a report. It does not write or bake a corrected PNG. The report's `validation.valid` represents a geometry check, not approval of the art; inspect `validation.requiresReview`, warnings, and the rendering. Invalid or unsupported configurations have no mapping and return a nonzero exit status.

An agent can supply all seven semantic estimates as `--estimates path/to/estimates.json`. Add `--refine` for local image-based refinement, or omit it to validate the submitted estimates unchanged. If refinement is inconclusive, the report marks any retained valid estimates as `retained-estimates` and requests review. `tests/fixtures/geometry-guided-grass-landmarks.json` is the manual comparison for the downloaded 1435 × 1096 grass artwork in the command above. `tests/fixtures/geometry-grass-01-landmarks.json` is a separate example tied to the older repository `src/world-art-lab/grass/grass-01.png`. Neither is a ground-truth label set.

## Data contracts

- **Reference (`alt-terrain-reference/v1`).** Topology, footprint width/depth, reference extrusion, fixed orthographic camera, tile-local vertices, reference pixel frame and visible landmark IDs. The world anchor is the top center at `(0,0,0)` with Z up. The frame and landmark destinations use X right and Y down. The importer validates these derived fields against canonical geometry rather than trusting contradictory metadata.
- **Landmarks (`alt-terrain-landmarks/v1`).** `coordinateSystem: "source-image-pixels-x-right-y-down"`, `image: {width, height}`, and `landmarks` keyed by `top-back`, `top-right`, `top-front`, `top-left`, `base-right`, `base-front`, `base-left`. Each value is `{x, y}` in original, uncropped image pixels; the top-left image boundary is `(0,0)`. Decimal values are allowed. Input key ordering is irrelevant.
- **Report (`alt-terrain-registration/v1`).** Contains reference and source dimensions, accepted correspondences when valid, detector method, review IDs, warnings and validation metrics. A valid report can be passed back as `--estimates` for the same reference. Alpha-weighted coverage and out-of-image area approximate coverage of the canonical visible triangles. Per-triangle normalized area and principal stretch are relative to the neutral aspect fit. Review thresholds are heuristics, not calibrated confidence or production acceptance. The shared mesh guarantees common edge coordinates between accepted adjoining faces; it cannot guarantee that the depicted materials meet there.

The browser and CLI share `browser/src/geometry-lab/artwork-registration.ts`, which accepts decoded RGBA and a canonical reference, then returns a destination-to-source sampler and a report. Detection/refinement are separate pure operations in `landmark-detection.ts`; the manual editor compiles through the same shared mapping validator. Neither path mutates the input image. The original, Registered and Corrected views remain separate; no uniform offset or scale is applied to Corrected.

## Full cube registration

Geometry Lab imports square artwork against its 2.5 × 2.5 × 2.5 source cube. The browser decodes at the PNG's original size without cropping or resizing it. Only detection samples a working image bounded to 640 pixels on the long side; reported coordinates are mapped back to source pixels. The projection correction and layer clipping still sample the original image, and a 1-unit block still clips the reference rather than stretching it.

The original plain and decorated grass cubes both supported all six alpha edges, but the decorated import stopped at “More than one material transition could be the front top edge.” This was a false ambiguity in the unrestricted color search, not an alpha, image normalization, mesh, or coverage failure. Interior color and wall ridges could compete with the true edge because the search did not require the two lines to meet the fitted top side corners. The previous structural refinement could not help: it required the material search to return a point first.

For deep references, detection estimates the front-top neighborhood by closing the top parallelogram from the fitted silhouette. It checks that prediction against the base tip and the two fitted wall vectors, and checks the visible wall-to-top ratio against the reference. Candidate lines must extend back to their respective outer top corners and have distributed image support on both sides. The score favors intersections near the silhouette prediction, but the prediction alone cannot produce a landmark. Comparable, separated edges, weak evidence, or an incompatible outline still require review. The shallower reference and externally supplied estimate workflows retain their previous local refinement behavior.

Under **Texturing → Advanced corrections → Landmark Correction**, inspect the weakest outline and top-edge sample support, the lead over the next distinct candidate when available, and sampled canonical alpha coverage before edge padding. Scores are heuristic, not confidence probabilities. The CLI exposes the same evidence under `detection.evidence`, including the predicted and competing intersection and outline agreement when available. Ready status still requires the continuous mesh and its separate rendered coverage check with the existing padding rules. Saved imports and manual traces are not migrated on open. To retry an old failed import with no structural record, select it and choose **Auto-detect landmarks**; a supported result is prepared for composition.

| 2.5-unit source artwork | Automatic result | Sampled canonical alpha coverage before padding |
|---|---|---:|
| Plain grass, `Isometric Grassy Earth Terrain Cube.png` | Ready before and after | 98.97% → 98.97% |
| Grass with exposed soil and embedded stones, `Isometric Grassy Terrain Cube.png` | No mapping → Ready | Not measured → 99.16% |
| Bundled Pale Sand / Golden Sand / Mossy Bedrock | All Ready | 99.06% / 99.04% / 98.95% |

Headless Edge verified both original grass PNGs in the existing Lab: single cube, uniform and mixed 3 × 3 compositions, and a raised mixed stack at 0.5-, 1- and 2.5-unit block heights. Set `GEOMETRY_CUBE_FIXTURES` to the directory containing the two named PNGs to run `npm run test:browser -- geometry-artwork-robustness.spec.ts` against a built preview. The originals are not checked into the test suite. Unit fixtures cover decorations, competing transitions, missing face evidence and mismatched depth. The available older forest, snow and mixed-terrain sheets do not establish coverage for those categories at this cube projection. There was no standalone cube with flowers; flower coverage here is synthetic.

## Detector and observed results

The observations below are for the earlier shallow-slab pipeline and references, not the full-depth cube imports above.

The square detector looks for the dominant connected alpha region, then robustly fits six exterior lines within angle and position ranges suggested by the canonical silhouette. It intersects those lines to recover the exterior landmarks rather than mapping a bounding box. It fits two interior color-transition lines independently to recover `top-front`, not the alpha tip at `base-front`. Refinement restricts those searches to neighborhoods around externally supplied landmarks. Weak edge support triggers review; missing lines or competing front edges can cause the detector to abstain. Rounded lips, tall protrusions and stylized shading remain ambiguous, and seven points cannot recover overhangs or align an entire organic edge.

Automatic detection also refines the structural `top-front` corner before preparing the mesh. It measures localized changes in brightness, color and texture along both front-facing edges, then intersects two independently supported lines. The expected parallelogram guides the line search but does not supply the answer. The search is bounded by the artwork span and visible wall depth. A replacement needs broad support on both edges, a better score than the initial fit, no nearly tied competing pair, and a valid landmark mapping. Otherwise the initial point and its existing review status are retained. The registration report exposes the initial point, refined point, and fit or abstention under `detection.evidence.structuralFront`; scores are heuristics, not probabilities.

The pass runs on import and with **Auto-detect landmarks**. Re-detection can update an untouched structural front point in an existing mesh but preserves manual structural edits and material traces. Restoring a saved artwork does not rerun detection.

- **Guided grass:** `Isometric Lush Grass Terrain Tile.png` (1435 × 1096) was evaluated against the 0.50-unit square specification. The nearby legacy export `terrain-square-0-0-reference.png` has the matching canonical 1024 × 782 frame. The final CLI measured about 99.1% alpha-weighted destination coverage for both automatic and hand-edited landmarks. The automatic front-top was within about 4 source pixels of the manual estimate; the largest corner difference was about 22 pixels. Both kept the baked grass-to-soil transition visible, without a shared-face crack in the rendered view. The automatic side corners showed modestly more stretch than the manual comparison.
- **Uniform comparison:** Neutral aspect fit left visible clay at the sides. In a bounded search at 1% steps (scale 100–110%, offsets −2% to +2%), 107% scale / 0% X / −2% Y retained the most source alpha among settings with at least 99% sampled destination coverage. It used about 92% of sampled source alpha and visibly moved or trimmed peripheral details compared with landmark correction. These are sampled comparison metrics, not general acceptance thresholds.
- **Older art:** A CLI check of 27 full grass and forest frames against the same 0.50 square specification returned 24 geometrically valid mappings, all flagged for review. `grass-01`, `grass-02`, and `forest-art/forest-01` and `forest-02` mapped but showed uncertain corners or excessive face distortion. `grass-05`, `grass-07`, and `forest-terrain/forest-07` abstained because multiple material transitions competed. Nine additional `forest-art/t01` through `t09` images did not support six slab edges. None of these legacy results establish that the artwork was authored for this reference.
