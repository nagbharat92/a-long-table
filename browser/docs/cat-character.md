# Cat character

## Goal and boundaries

Build an original upright cat using Bunny's family proportions, with species
identity expressed through ears, muzzle, palette and tail. Retain the common animation sampler,
contact solver, transform hierarchy and renderers. Extend the rig family with an
optional tail, not a copied cat animation implementation.

This is a Character Explorer character. Gameplay remains the original bunny.
Bunny's experimental alternating Walk remains Bunny-only. No quadruped gait,
procedural coat patterns, cheek circles, new dependencies or recipe import.

## Reference and art direction

Reference material read on October 28, 2026:

- [CFA British Shorthair](https://cfa.org/breed/british-shorthair/):
  solid blue, cream, lilac and other coat-color families. These inform an authored
  palette selection, not an exact breed simulation.
- [British Shorthair overview](https://en.wikipedia.org/wiki/British_Shorthair):
  a broad, robust domestic-cat reference. Historical and breed claims are not
  engineering requirements.

The GCCF page attempted during reference research returned 404; the TICA page
returned 403. Neither is used as evidence. No photographs, reference pixels,
traced silhouettes or existing fictional characters are incorporated.

| Feature | Original design direction |
|---|---|
| Silhouette | Bunny's oversized head, compact torso and short paws, with small triangular ears and a visible curled tail. |
| Proportions | Share Bunny's head silhouette, torso width and limb scale within the existing 18 x 29 source grid. |
| Head | Low-set eyes, small warm nose and a quiet cat mouth. No cream bear muzzle or decorative cheek patches. |
| Ears | Short pointed ears with a restrained inset; no rabbit folding controls. |
| Belly | Unmarked, rounded, softly shaded. Feet sit behind it rather than crossing it. |
| Tail | Thick but not bushy. Rise beside the body, curl inward at the tip, retain negative space and hide the root behind the torso. |
| Color | Blue velvet first; Apricot, Milk, Lilac, Silver, Fawn, Peach cream and Dusk alternatives. |
| Surface | Flat pixel masses, consistent dark outline and restrained upper-left light. No noise texture. |
| Expression | Neutral, Happy, Sleepy and Curious, each with a complete eye/blink treatment. |
| Neckwear | None by default; Collar and Bandana fit below the jaw, independently of expression and ears. |

Review the character enlarged and at 2x source size. Readability at gameplay
scale matters more than adding whiskers or extra pixels. Avoid an angry brow,
a rectangular head, a visible belt across the belly, or a tail that reads as a
third leg, handle or squirrel puff.

## Shared architecture

### Optional node, not a new rig family

The eight core `RigPartId` values remain stable. `RigNodeId` additionally permits
`tail`. Cat alone registers that ninth node as a child of Body, behind the other
layers. Bunny and Bear do not acquire a dummy tail or new saved pose fields.

`rigPose` and `rigTransform` explicitly reject missing optional nodes. Creation
populates its part selector from the active species registration, so Cat's tail
gets the same pivot, angle, position, shape, inspection and export controls as
other parts. Switching species saves the entire setup independently.

Authored-artwork helpers are shared by Bear and Cat. `family-artwork.ts` supplies
their shared head silhouette, torso and limbs, measured against Bunny rather
than sampled or resized from its source. Ears, muzzle and tail are separate
species artwork. All parts retain complete, overlapping silhouettes. The common artwork
interface supplies normal layers, motion layers and replaceable facial features.
The original Bear helper extraction preserved its output byte for byte. The
later three-quarter correction intentionally updates both species' artwork.

### Motion

Cat uses the common hop tracks, interpolation, contact-solving and blink clock.
Its profile sets body/head angle amplitudes to 0.8, shape to 0.62, lift to 0.9,
idle bob to 0.65 and short-ear response to 0.08 relative to Bunny.

An optional tail trails the shared body's damped response during the hop and
has a delayed idle sway. Local motion is bounded below the tail's trial limit.
The curl is a single rigid cutout, not a segmented spline or mesh simulation.
The algorithm is conditional on the registered node, not on a cat-specific
animation function. Large future tails may require more nodes or canvas space.

The existing setup composition remains exploratory: large manual pivot, offset
or shape edits are not guaranteed to preserve all contacts or clean outlines.

### Explorer and persistence

`species=cat` opens directly in Customization, Creation or Motion, including
without a seed. `colorSeed=0` reproduces the initial generated blue cat.
Appearance version 9 identifies Cat; the rig source names `cat-artwork-v3`.
Tail registration, parenting and edited setup are included in both downloads.

Switching species retains each one's appearance and rig edits in this session.
A seed URL does not restore manual edits. Downloads record them, but import
remains unimplemented. Reload/Home starts fresh as before.

## Acceptance and review

1. Common and open motion composites reproduce the source exactly.
2. All nine parts have real pixels; all eight assembled joint centers are covered.
3. Every palette, expression and neckwear option renders without leaving stale
   eye pixels or splitting cloth between limbs.
4. Sample 100 phases, three locomotion weights, four cadences and both facings.
   Validate poses and bounds; planted soles return to the registered floor.
5. Tail motion is continuous across the hop seam, remains bounded and accepts
   manual setup edits without changing another part's setup.
6. Open every tab directly, edit/export the tail, switch through all species,
   verify retained edits, mirrored motion and unchanged gameplay artwork.
7. Type-check and run focused shared-rig, motion, walk and artwork tests.
   Build a separate immutable review snapshot; do not overwrite existing previews.
8. Visually inspect the static and moving cat at enlarged and small scales,
   with all expressions, neckwear and both facings. Numeric joint checks alone
   are not a guarantee of attractive outlines.

The original preview was a separate production build on port 5215. The v2
three-quarter review remains on port 5219; the v3 family-proportions build is
frozen on port 5221, not a live-updating development tab.
Later source edits do not update it. It does not alter other
preview servers, and no new preview-management system is installed.

## Implementation and review record

### Shared family proportions

Bharat confirmed that all animals must belong to one visual family. This
supersedes the original pear-shaped Cat body and v2's preservation of the old
proportions. V3 shares Bunny's head silhouette, compact torso width, joint
placements and limb scale. Bear and Cat use the same authored anatomy template;
species identity comes from ears, muzzle, palette and Cat's tail.

Cat's smaller nose and eye anchors follow Bunny's low-set three-quarter face.
The short ear tips remain pointed. Neckwear moves below the shared jaw; the curl
is lowered and shortened to remain visible beside the compact torso without
touching the head or becoming a closed handle. Its root remains hidden at the
same body attachment. Motion anchors are updated, but the sampler, contact
solver and species motion amplitudes are not replaced.

| V3 preflight | Result and scope |
|---|---|
| Family proportions | Passed: exact Bunny head alpha/bounds, matching torso width and body/head/limb joints, shared Bear/Cat body and limb masks, and unchanged Bunny source. |
| Focused regressions | Passed: 105 tests in 12 files, covering artwork, expressions/blinks, neckwear, ear markings, three-quarter direction, open tail, registration, rigs, shared hop/contacts and Bunny Walk. |
| Browser integration | Passed: eight headless Edge Canary scenarios across all tabs, species state, exports and mirrored motion. |
| Frozen-build visual review | Reviewed 24 species/expression/neckwear combinations at enlarged and 2x source size, all 16 palettes, six hop phases per species, both facings and Idle/Hop/Shallows. No page exceptions observed; debug hooks absent. |
| Narrow layout | Passed for Cat Customization at 390 x 844: no horizontal overflow or visible alert. Existing vertical scrolling retained. |
| Build | Passed: TypeScript, fixture integrity and the repository's current build checks. Snapshot JavaScript: 1,854,232 bytes raw / 559,043 gzip. No dependency or budget changes were made by the family-proportions work. |
| Outside scope | Not verified: full repository browser suite, complete accessibility audit, gameplay integration, arbitrary manual rig edits or production deployment. No UI structure, interaction controls or typography were changed. |

### Three-quarter coherence correction

Bharat's October 28 review supersedes the straight-on Cat and Bear drawings.
Bunny is the view-direction reference: offset the muzzle toward the far side
and leave more visible near cheek. Cat v2 moves eyes, nose, mouth and neckwear
leftward, reduces the far ear, arm and foot, and strengthens the quiet near-side
plane. The far ear sits one row lower. Registrations follow those silhouettes;
the curl, tail root, foot contacts and shared animation implementation stay intact.

The four expressions and closed eyelids are fitted to the turned face, avoiding
the outer contour. New regression coverage checks directional relationships,
all palettes/expressions and registration coverage, rather than preserving the
rejected straight-on Bear golden. The results below describe the initial v1
implementation and are retained as history, not certification of v2.

| V2 preflight | Result and scope |
|---|---|
| Direction and preserved behavior | Passed: 102 focused tests across 11 files, including all eight palettes/four expressions, eye-to-contour clearance, artwork registration, exact approved Bunny pixels, shared rig, contacts and motion. |
| Browser integration | Passed: eight headless Edge Canary scenarios across species selection, all three tabs, independent edits, downloads and mirrored motion. |
| Static visual review | Reviewed the final frozen build's 24 species/expression/neckwear combinations, enlarged and at 2x source size; inspected both facings and all palettes during artwork review. |
| Motion visual review | Reviewed six scrubbed hop phases per species from the frozen build; exercised Idle/Hop/Shallows and both facings. No page exceptions observed; production debug hooks absent. |
| Narrow layout | Passed for Cat Customization at 390 x 844: no horizontal overflow or visible alert. Existing vertical scrolling retained. |
| Build | Passed: TypeScript, fixture integrity and unchanged production budgets. JavaScript: 1,846,045 bytes raw / 555,486 gzip; Home: 25,542 / 9,365 bytes. |
| Broader scope | Not verified: full repository browser suite, complete accessibility audit, gameplay integration or production deployment. No UI structure, interaction controls or typography were changed. |

### Original v1 record

The character is implemented across Customization, Creation and Motion.
An enlarged and 2x-source-size review prompted a second artwork pass: shorten
the ears one row, narrow the cheeks through a smoother stepped jaw, simplify
the mouth and broaden the tail cap while retaining an open air channel.
The cat's appearance is a design judgment, not a numerically proven aesthetic.

| Check | Result and scope |
|---|---|
| Artwork and shared mechanics | Passed: 114 focused tests across Cat/Bear artwork, species, definitions, appearances, rig, kinematics, hop and Bunny Walk. |
| Bear preservation | Passed: a pre-extraction SHA-256 golden covers all artwork buffers and registration across 60 expression/accessory/ear combinations. |
| Contacts and framing | Passed: 100 phases x three weights x four cadences x two facings for Cat; registered soles, finite bounded poses, tail limits and source framing checked. |
| Browser integration | Passed: 11 headless Edge Canary scenarios covering Cat's three tabs, tail edits/reset, downloads, independent species state, mirrored layers and shared modes, plus existing Bunny/Bear paths. |
| Visual review | Reviewed: all four expressions with None/Collar/Bandana, all eight palettes, both facings and six hop poses, enlarged and at 2x source size. |
| Narrow layout | Passed for the reviewed 390 x 844 customization view: no horizontal overflow or visible alert. Existing vertical scrolling is retained. |
| Production snapshot | Passed: direct Cat links in all three tabs, no page exceptions, debug hooks absent; captured the same expression/palette/motion review from the frozen build. |
| Build | Passed: TypeScript, fixture integrity and existing production budgets. Aggregate JavaScript is 1,845,919 bytes raw / 555,423 bytes gzip; Home is 25,542 / 9,361 bytes. No budget increase. |
| Accessibility | Species-specific animated-canvas name and existing native part controls verified. A complete screen-reader, contrast and keyboard accessibility audit was not performed. |

These are focused results, not a claim that the entire repository browser suite
passes. The earlier Bear documentation records pre-existing broader-suite
failures; this work does not resolve or recertify those unrelated raster probes.
Not verified or implemented: Cat in gameplay, an alternating Cat walk, arbitrary
body retargeting, a multi-segment tail, recipe import or production deployment.
