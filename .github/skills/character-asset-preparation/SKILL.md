---
name: character-asset-preparation
description: Prepare static character pose PNGs and starting registration from artist-supplied transparent sheets. Use for explicit, lossless crops, visual intent review, reproducible verification, and append-only additions to a character pose manifest.
---

# Character asset preparation

Start with the [A Long Table skill](../a-long-table/SKILL.md). This workflow prepares **static** poses externally; it does not animate, normalize the silhouette, infer pose semantics, or approve art.

1. **Identify and archive the sheet.** Compare all plausible sources visually with the requested art. Confirm the original dimensions, transparency, and row order. Keep the original unchanged and archive the exact bytes under `docs/artwork/character-production/`, not under `browser/`. Pin the source SHA-256 in the recipe.
2. **Review the crop intent.** Write a version-1 JSON recipe under `recipes/`. Each pose has a stable lowercase ID, display name, reviewed `intent`, and `crop: [left, top, right, bottom]`: integer source pixel edges, left/top included and right/bottom excluded. The rectangles must not overlap. Inspect them on a neutral backdrop at native scale. Keep intended props and disconnected details; use a `preserve` entry with its source-pixel `box` and exact `solidPixels` (alpha ≥ 128) as an extra check on each important detail. A witness box checks only the chosen region; it is not content classification.
3. **Register landmarks without editing pixels.** Use crop-local source pixels (X right, Y down) for the root, image-left and image-right feet, and head rectangle. Place roots at the intended ground pivot, mark lifted feet `active: false`, and exclude props and effects from the head bounds. If there is a canonical reference, start with a uniform `scaleCorrection` based on a comparable head measurement rather than canvas height or silhouette bounds. Verify those starting values at game scale before approving them. `offset` uses world units (X right, Y up), not source pixels.
4. **Extract and review.** From the repo root, run the CLI with Python 3 and Pillow. It validates bounds, a transparent margin, nonempty alpha, outside alpha, and declared witnesses. The default (`validationAlphaMin: 1`) rejects any nonzero alpha at crop edges or outside all crops. For documented faint-alpha exceptions only, set `validationAlphaMin` between 2 and 8 with a `faintAlphaReview` note. This changes validation, never the pixels. Inspect the JSON report and **every output PNG** before accepting the batch.
5. **Append; never overwrite.** The CLI writes PNGs and a `<characterId>.prepared.json` fragment to the chosen directory exclusively. Move only new PNGs and append only unique pose entries to the existing manifest in `browser/src/character-registration/assets/`. Do not replace an approved PNG, repoint `masterPose`, or overwrite earlier registration. Use a new pose ID (and `candidate: true` when it is a candidate alternative). The fragment is review output, not a second runtime manifest. Verify the merged output with `--verify-manifest`. That mode is read-only and reports any missing/changed recipe entry or decoded pixel mismatch. If registration is subsequently tuned, a difference from the initial recipe is expected and should be reviewed rather than overwritten.

## Reproduce Young Farmer Sheet A

```sh
sheet=docs/artwork/character-production/young-farmer-core-behaviour-sheet-a.png
recipe=.github/skills/character-asset-preparation/recipes/young-farmer-sheet-a.json
python3 browser/scripts/prepare-character-poses.py "$sheet" --recipe "$recipe" --output-dir pose-review
python3 browser/scripts/prepare-character-poses.py "$sheet" --recipe "$recipe" \
  --verify-manifest browser/src/character-registration/assets/young-farmer.json
```

Sheet A is the 1536 × 1024 `YoungFarmer CoreBehaviour.png`, visually reviewed in row-major order. Carrying includes the loaded crate; Resting includes the rock and plants; Alert includes all three detached red marks. The gutters outside all crops contain 2,802 pixels at alpha 1 and 8 at alpha 2, and none at alpha 3 or higher. Each crop retains its faint fringe and hidden RGB exactly as decoded. No resampling, threshold filtering, or deletion within crops.

The original 1024 × 1536 `young-farmer-idle.png` stays canonical, with unchanged source-pixel anchors and a file SHA-256 of `d9b0913baf36046c2d4942995bef1ab6453203c62474e0063b03ffa65cad670e`. The Sheet A idle is a separate `idle-candidate`. The six new scale corrections start at `346 px / pose head-bound height`, rounded to three decimals, and retain the authored proportions and distinct pose heights. Foot contacts and pivots are visual starting estimates, not measured animation contacts.
