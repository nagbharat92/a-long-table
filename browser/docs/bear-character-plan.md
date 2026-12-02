# Bear character: design and implementation plan

## Goal and scope

Build an original, cute, fat upright bear as the first non-rabbit character.
Prove that species can share the existing eight-part rig, animation sampler,
contact solver and renderer. This is a Character Explorer experiment, not a
gameplay character replacement or a new locomotion system.

Keep the approved bunny, gameplay, terrain, navigation and existing character
recipes intact. Do not revive the rejected Directions demo, cheek circles or
body patches. Do not add a tail, mesh deformation, a new runtime dependency or
an unrelated editor.

## Reference and original design

Visual reference inspected on October 28, 2026:
[San-X's official Rilakkuma overview](https://san-x-global.com/character_list/rilakkuma/).
Study only the broad design principles: small rounded ears, compact facial
features, an inset muzzle and an unhurried, plush impression.

Do not trace, import, reproduce or recolor the reference character. Our bear has
independently authored pixel drawings, different proportions, expressions and
shading. It belongs with the existing bunny's bold, low-resolution cutout style.

Technical references:

- [Spine skins](https://esotericsoftware.com/spine-skins): separate character
  attachments from shared animation, and keep draw order separate from hierarchy.
- [Skin constraints for different proportions](https://esotericsoftware.com/blog/Skin-constraints-for-different-proportions):
  different proportions require registered measurements, not merely a new image.

### Art direction

| Feature | Direction |
|---|---|
| Silhouette | Bunny's oversized head and compact torso, in the same three-quarter view. No long rabbit ears. |
| Ears | Small round shapes with stepped contours and subdued movement. |
| Body | Bunny-sized unmarked torso, matching arm scale and small feet. Rounded ears and muzzle carry the bear identity, not a larger belly. |
| Face | Small low-set eyes, a cream anatomical muzzle, a warm dark nose and a quiet mouth. |
| Color | Honey as the initial palette; authored Toffee, Biscuit, Cocoa, Cinnamon, Oat, Rosewood and Polar alternatives. |
| Lighting | Restrained upper-left highlights and lower-right shade. No noise texture or decorative patches. |
| Expression | Four designed faces: Neutral, Happy, Sleepy and Curious. Each needs its own closed-eye drawing. |
| Accessories | None by default. Collar and bandana must fit the bear's chest without cutting across its arms or muzzle. |

Use the existing 18 x 29 source grid to test reuse at the current character scale.
Do not enlarge the bunny or stretch its pixels to create the bear. Draw the
bear's parts independently, including covered joint areas. A silhouette review
must reject squared-off ears, overly rectangular cheeks, or foot outlines that
look like a belt across the belly.

## Architecture

### One shared rig family

Retain Body, Head, two Ears, two Arms and two Feet. Parent Head to Body, ears to
Head, and arms/feet to Body. Add a species-specific registration containing
pivots and source bounds. Existing states with no species remain rabbits.

The bear uses authored overlapping layers instead of trying to recover its parts
by applying the rabbit's fixed pixel partition. `family-artwork.ts` supplies the
same head silhouette, torso and limbs to Bear and Cat, measured against Bunny.
Covered joint overlap remains authored, not resized or sampled source pixels.
Both forms produce the same
`CharacterArtwork` interface for the existing Creation and Motion renderers.

### One motion implementation

Keep the hop clock, interpolation, contact solve, blink timing, mirroring,
playback controls and rendering shared. Put species differences in a motion
profile: rest anchors, limb tips, shape amplitude, lift, idle bob and ear response.

Initial bear profile, relative to the bunny:

- Body angle amplitude: 0.72.
- Head angle amplitude: 0.70.
- Squash/stretch amplitude: 0.65.
- Hop lift: 0.80.
- Idle bob: 0.70.
- Ear follow-through and delayed bob: 0.12.

These are art-direction settings, not measured physical mass. Timing stays shared.
Do not copy the sampler to create `sampleBearMotion`. The existing rabbit API
remains available as a compatibility wrapper.

The current manual rig setup is still exploratory. Large pivot/position edits
are not promised to preserve seams or contacts. This work does not introduce
general arbitrary-proportion retargeting.

### Explorer and recipes

Add a single Bunny/Bear selector above the existing tabs, visible in all three.
Carry `species=bear` in the URL. A seed reproduces the generated appearance,
not subsequent manual edits.

Keep independent in-session appearance and rig setup for each species so switching
does not overwrite the bunny's work. Generate character affects only the selected
species; Reset rig affects only that species' setup.

Bear exposes round ears, not bunny-specific floppy shape controls. It uses the
existing expressions, color editing, neckwear and download affordances.

Bear appearance exports use version 9 with a species identifier. Rig registration
identifies the built-in `bear-artwork-v3` generator rather than pretending that
`rabbit.png` contains bear artwork. Reject artwork/rig species mismatches.
Rabbit recipe shapes remain unchanged. Recipe import and cross-reload restoration
of manual edits remain out of scope.

## Build sequence and acceptance gates

1. Establish the source baseline and inspect references. Record the design and
   integration constraints before changing shared code.
2. Author the bear's complete parts, facial layers and neckwear. Verify exact
   neutral reconstruction and expression-aware blinking.
3. Introduce species registration and data-driven motion parameters. Preserve
   the rabbit's existing output and public compatibility API.
4. Wire selection, independent setups, URL reproduction and both exports across
   Customization, Creation and Motion.
5. Review the rendered bear enlarged and at small integer pixel scales. Refine
   silhouette and overlap problems before freezing the preview.
6. Exercise both facings, idle, hop, shallows, start/stop, scrubbing, pause,
   stepping, expression/accessory combinations and switching between species.
7. Type-check and build to a separate output directory. Serve a stable production
   preview on a separate port, without replacing existing previews.

### Required evidence

- Every normal layer composite and the open motion-layer composite exactly
  reproduce the generated source.
- All eight parts are present and all seven assembled joint centers are covered
  at the unedited bind pose.
- Sample 100 phases at weights 0, 0.5 and 1, cadences 0, 9.9, 22 and 44, and both
  facings. Pose values must remain valid; baseline soles must not penetrate the
  floor and must return to the registered contacts on grounded phases.
- Verify default bunny generation, artwork and motion remain compatible.
- Browser checks cover direct links into all three tabs, round-ear controls,
  independent species edits, downloads and unchanged gameplay artwork.
- Visually review outlines, muzzle readability, belly shape and attachment
  overlaps. Numeric joint checks do not certify the full silhouette.
- Keep Home lazy loading and its existing budgets unchanged. Allocate at most
  12 KB raw / 5 KB gzip of additional aggregate JavaScript for this species.

## Delivery boundary

Deliver the bear as an original reviewable character, with a stable preview,
this plan and reproducible source. Technical checks can establish compatibility;
whether the character looks good enough remains a visual design judgment for
Bharat. Do not claim that this one bear proves compatibility with arbitrary
animals or that its shared hop is a realistic bear gait.

## Implementation and review record

### Shared family proportions

Bharat confirmed that all animals must look like members of the same family,
not differently proportioned animals that only share a renderer. This supersedes
the original large Bear belly and the v2 proportion-preservation constraint.

V3 matches Bunny's 18 x 13 head silhouette and 10-pixel torso width, compact
visible torso, six-row arms, leg silhouette and body/head/limb joint placements.
Bear and Cat use one shared authored anatomy template. Ears, muzzle, palette and
Cat's tail remain species features. Faces retain the shared three-quarter
construction. Motion anchors follow the new artwork; animation timing,
species-specific motion weights and the common contact solver are unchanged.

The frozen family-proportions review is on port 5221. Port 5219 remains the
previous three-quarter build for comparison. The v3 preflight in
`cat-character.md` covers both species.

### Three-quarter coherence correction

Bharat's October 28 review supersedes the original straight-on pose: Bear and
Cat must share Bunny's left-facing three-quarter direction, not merely its pixel
style. Keep the existing proportions, palettes, clean belly and shared motion.
Bear v2 offsets the eyes, nose, cream muzzle and neckwear toward the far side,
leaves a broader visible near cheek, reduces the far ear/paw/foot and brings the
near arm onto the visible side of the torso. Ear and arm registrations follow
the new artwork. The foot contacts and common motion sampler remain unchanged.

The original front-view build and its historical results below are not evidence
for this corrected artwork. Version 2 intentionally changes Bear's pixels; the
old helper-extraction byte-preservation golden no longer applies. New regression
coverage checks the three-quarter relationships, all palettes and expressions,
registration coverage and unchanged approved Bunny artwork.

The corrected Bear and Cat share a frozen review build on port 5219. The v2
preflight record in `cat-character.md` covers both species: 102 focused tests,
eight browser scenarios, static expression/neckwear review, six hop phases per
species, both facings, and the production build. These checks do not certify
the whole repository browser suite or a complete accessibility audit.

### Original v1 record

The first bear is implemented in Character Explorer. Visual review prompted a
second artwork pass: shorten the ears, step the cheek contours, simplify the
muzzle and draw the feet behind the belly rather than across it.

Passed: TypeScript, fixture integrity, the isolated production build and its
budgets, 73 focused artwork/rig/motion tests, and five browser scenarios
covering shared-character integration and species selection. The stable build
was also opened in all three tabs, scrubbed through windup/flight/contact/recovery,
and checked in both facings. The static bear was visually inspected enlarged
and at 2x source-pixel scale.

The broader existing character browser suite is not entirely green: 52 tests
passed and nine failed. Three failing facial/native-scale raster probes also
failed with the original rabbit motion math restored in a separate fixture.
That comparison does not certify every existing failure; remaining outline and
keyboard-expectation failures were not resolved as part of this species work.
Do not treat the broad suite as a pass or the numeric joint-center check as a
guarantee of every pixel-art pose.

Not verified: a new animal gait, arbitrary body proportions, production deployment,
or bear gameplay integration. Those are outside this first bear's scope.
