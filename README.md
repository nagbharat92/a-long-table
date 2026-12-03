# a long table

A browser game in development. [The Design Bible](design-bible/README.md) describes the intended game and new world architecture. The original, playable foraging prototype and the later Gameplay and art studies remain separate comparisons; see the [browser runbook](browser/README.md) for how each works.

## Run locally

Requires Node.js 22.12 or newer.

On a new machine, make a full Git clone. The study builder uses a pinned
revision from this repository's history, so a ZIP or shallow clone is not enough.
The game and its shipped studies all build from this one checkout; no sibling
folders or separate clones are required.

```sh
git clone https://github.com/nagbharat92/a-long-table.git
cd a-long-table
cd browser
npm ci
npm run dev
```

Open <http://localhost:5185/> to develop the main app. Home groups the demo library into V5 (Geometry Lab, Surface Lab, and Gameplay: Island Tiles), V4 (Base Shapes V4), V3 (terrain sculpting), V2 (procedural islands and studies), V1 (Original Island), and Shared (original Gameplay, explorers, and UI). Every card opens its demo directly; alternate views are linked beneath the related card. Both the dev server and the production build serve the separately bundled studies alongside the main app. GitHub Pages serves the same static production build. Catalog entries and variations live in `browser/src/pilot/demo-catalog.ts`; thumbnails are static captures in `browser/public/demo-thumbnails/`.

Development updates are held separately in each tab until explicitly applied. `npm run dev:hot` opts into Vite HMR on port 5187. Applying an update or reloading resets unsaved state.

The Shared gallery includes [Art Lab](http://localhost:5185/#/art-lab), an experimental preview for game art. **Villager** opens in **Idle**, with **Walk**, **Alert**, **Chop**, **Foraging**, **Gather meat**, **Gather wool**, and **Mining** available as State tiles. All clips use the same standalone, game card, and grass hex previews. **Overlay Idle** compares clip alignment against the idle reference. Art Lab has no sidebar, Home link, or update widget; refresh the tab to load changes. The tile size dropdown changes the sprite relative to the hex only; **1×** uses the existing Pawn's standing height in world units. Gameplay and [Character Lab - Pixel Frog](http://localhost:5185/#/character-lab) keep their existing art.

[World Art Lab](http://localhost:5185/#/world-art-lab) previews the new 2D world artwork. Choose **Terrain** to inspect nine grass variants, or **Characters** to preview the static wooden villager on the selected grass slab. The villager's visible height is about 77% of the slab's visible width to match the concept sheets. The preview fits both layers together and caps display size at their native pixel resolutions. **Random grass tile** swaps the ground without moving the figure. The transparent crops in `browser/src/world-art-lab/grass/` follow the source sheet in row order and have not been normalized to a shared hex footprint. The composition uses a provisional grass surface point and villager foot anchor; neither changes Gameplay.

Select the character, click ground to move, or click a ripe bush to gather berries. Use +/- or the mouse wheel to zoom, F to fit, and R to regenerate. Sessions reset when returning Home; there is no saved progression yet.

## Project layout

```text
browser/src/core/           terrain, navigation, character and foraging simulation
browser/src/render/         shared Phaser renderer and pixel artwork adapter
browser/src/pilot/          shared shell, Home, directory and explorer adapters
browser/src/character-family/ complete character editor and motion systems
browser/src/foliage-family/   foliage asset editors and generation systems
browser/src/world-family/    island versions and navigation systems
browser/src/main.ts          routing and explorer lifecycle
browser/src/fixtures/        captured reference data and compact runtime encoding
browser/public/             approved character PNGs and real-scene previews
browser/scripts/            reference packing and production size budgets
browser/tests/              simulation, compatibility and browser regression tests
browser/dist/               generated static site (ignored)
```

## Build and checks

From `browser/`:

```sh
npm run build             # exact-reference check, strict types, static build and size budgets
npm test                  # simulation and regression tests
npm run test:browser       # complete explorer families, real input, layout and teardown
npm run test:world-family  # island and navigation regression tests
npm run test:preview       # isolated held-update and two-tab checks
npm run test:production    # build and check every destination under /a-long-table/
npm run check             # all of the above, building once
```

Install a Playwright browser with `npx playwright install chromium` if needed. For an installed Edge Canary, prefix browser checks with `PLAYWRIGHT_CHANNEL=msedge-canary`.

GitHub Actions runs the same build, size budgets, unit tests and browser checks for browser-code pushes and pull requests. Development and production browser runs keep separate artifacts so they can run without overwriting one another.

`npm run preview` serves the production build at <http://localhost:5186/>. Relative assets and hash routes support project subdirectories without rewrite rules.

## Publish

The live game is at <https://nagbharat92.github.io/a-long-table/>.

Push browser changes to `main` to run all checks and deploy `browser/dist/` through GitHub Pages Actions. A failed check prevents deployment. The workflow can also be run manually on `main`. Pages must use **GitHub Actions** as its build source; generated output is not committed.

## Browser-native baseline

The project contains only browser code, assets, reference data and web tooling. No external game editor or exported native engine is required.

Captured terrain fixtures remain as **test/reference data**. Their compact runtime representation preserves all captured float32 heights, land masks, elevations and ramp geometry exactly. Other seeds use the versioned browser generator. See [browser documentation](browser/README.md) for compatibility, controls and parallel-development boundaries.
