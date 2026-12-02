# a long table: browser edition

Browser-native game using Phaser 4.2.1, TypeScript and Vite. Navigation uses EasyStar 0.4.4 directly, not an older Phaser plugin. All game systems run in the browser.

## Run

Requires Node.js 22.12 or newer.

```sh
cd browser
npm ci
npm run dev
```

Open <http://localhost:5185/>.

`npm run dev` starts the controlled parallel-testing preview. Every tab initially holds updates. Open **Updates held** in the bottom-right corner to apply a pending update in that tab, or turn off **Hold updates in this tab** for automatic updates while the tab is visible. The setting is independent per tab and survives its reloads.

Applying an update restarts that tab. URL settings, including seed, pause, inspection and character motion, survive. Inventory, gathering progress, camera position and painted navigation fixtures are not saved. A manual browser refresh also starts a fresh simulation.

Character-only controls are in `src/explorers/character-controls.ts`; Foraging-only controls are in `src/explorers/foraging-controls.ts`. Their edits notify only the matching explorer. Shared simulation, artwork, renderer, styles, routing, and unclassified dependencies notify every tab, but held tabs never reload automatically. Changing an animation used in both explorers is a shared change, not a Character-only change.

The preview uses Vite's watched build API and atomically serves the last complete build from memory. It does not inject Vite's HMR client, mutate the usual `dist/`, or patch Vite internals. Build failures leave the last working build available and show an error in the update controls. Previously built hashed chunks remain available for the lifetime of the process so held tabs can load their existing lazy imports. After a server restart, apply the offered update before opening a different explorer; old lazy chunks are not retained across processes. Config, environment, and preview-tool changes require restarting the preview explicitly.

Use `npm run dev -- --port 5187` for an isolated preview. `npm run dev:hot` retains ordinary Vite HMR on port 5185 when automatic updates are wanted. Do not run browser tests against a preview another person is actively testing; use a separate process and port.

The wrapper also accepts `--root /absolute/path/to/project` to protect an existing Vite source tree without editing its files, restarting its usual server, or copying its unfinished changes. Scope mappings still need to match that target; unmatched files are shared. This lets existing editing threads keep their current source directory while their testing tabs use the protected port. Held updates do not freeze backend/API responses or new requests for public URLs.

The home screen links to `#/play`, `#/island`, `#/character`, `#/foraging` and `#/navigation`. Hash destinations work when deployed to a static project subdirectory without server rewrite rules. Each destination can be opened in another tab. Phaser and packed reference data are separate, content-hashed chunks and are not requested by Home.

## Destinations

- **Play:** select the character, click ground to walk, or click a ripe bush to gather. Gathering takes 0.8 seconds and yields 3 berries. Bushes regrow after 20 simulation seconds.
- **Island Explorer:** one top bar holds Home and zoom controls; one panel holds seed generation, Levels, Walkability, Pause and Reset. Terrain details appear in the panel on hover; source information is available in the seed form's tooltip. No footer, explanatory sections or session diagnostics. Experimental relief remains separate from Play.
- **Character Explorer:** the real 18 x 29 PNG, blink, distance-driven hop and landing squash. One top bar holds Home and zoom controls; one panel holds Idle/Hop/Shallows, Pause and Reset, without a footer or diagnostic readouts. Motion uses the same animation functions as gameplay. Zoom uses integer source-pixel magnification; Fit restores the largest view that fits.
- **Foraging Explorer:** one top bar holds Home and zoom controls; one panel holds bush selection, Gather, growth states, berries, Pause and Reset. Island seed controls are tucked under Island. Gathering feedback stays beside the controls, without a footer or session diagnostics. Pause freezes simulation time.
- **Navigation Explorer:** an editable terrain fixture or either island mode. Existing EasyStar handles weighted path search; our adapter preserves cliff rules, clearance, continuous destinations and safe route simplification. The fixture editor changes only this session.

Use +/- or the wheel to zoom; F fits the view. R generates another island, or resets the authored navigation/character fixture. Seed changes validate input and preserve the previous world on failure.

Sessions are intentionally temporary: Home/reload starts a fresh simulation. This migration does not add saved inventory or offline progression. Seed, inspection and pause options can be reproduced in the URL, for example `#/island?seed=42&levels=1&paused=1`.

## Shared code and parallel development

`src/core/contracts.ts` defines world, traversal and actor data. World generation and terrain classification live in `world.ts`, pathfinding in `navigation.ts`, and character/gathering state in `game.ts`. `src/render/` is the shared Phaser adapter. Destinations compose these modules instead of copying them.

`src/destinations.ts` is the home registry. Only the active destination mounts a game; Home uses static images captured from the real scenes. Switching destinations disposes the old renderer and listeners. Hidden tabs pause simulation rather than replaying elapsed wall time.

Use separate branch worktrees and preview ports for simultaneous source edits. Worktrees do not share unfinished edits. Integrate contract changes first, then reviewed module changes. Only one writer should change contracts, package/build configuration or the central destination registry at a time.

### Reuse in another Vite project

Copy `dev/parallel-preview/` into the project and add a small script using `startParallelPreview` from `dev/parallel-preview/server.mjs`. It uses the project's installed Vite and Node, with no additional dependencies. Keep the framework's existing Vite plugins and config. Projects with SSR, backend dependencies, service workers or custom development-only plugins need an explicit compatibility check; this runner serves client builds, not a backend.

```js
import { startParallelPreview } from '../dev/parallel-preview/server.mjs';

const preview = await startParallelPreview({
  root: process.cwd(),
  port: 5185,
  routeMode: 'hash', // Use 'pathname' for path-based routes.
  scopes: [
    { files: ['src/features/editor-controls.ts'], routes: ['/editor'] },
  ],
});
console.log(preview.url);
```

Scopes contain exact project-relative paths and exact route paths without query strings. Only list genuinely feature-private modules. Anything unlisted is deliberately shared; when a module becomes shared, remove its private scope. Keep shared dependencies shared rather than copying them. The game wrapper in `scripts/parallel-preview.mjs` includes port validation and shutdown handling and can be adapted without copying game-specific scopes.

This is a project setup pattern, not a Scout-wide browser setting. Other stacks should use their supported update lifecycle or an isolated stable preview rather than assuming this Vite runner applies unchanged.

## Baseline and compatibility

Fixtures in `src/fixtures/reference-*.json` are captured terrain baselines. They contain capture hashes and version identifiers:

- Coastline references: seeds 42, 43 and 12345.
- Separate experimental relief references: seeds 42 and 12345.

These JSON files are plain data, not executable engine code. Production imports only `packed-worlds.json`: shared coastlines are stored once, heights use lossless little-endian float32 bytes, masks/elevations are bit-packed, and ramp IDs are sparse. `npm run fixtures:pack` regenerates it from the original references; builds fail if it is stale. Tests compare every decoded array and ramp against the original data. The historical capture sources are retained separately in a recovery archive, not as a development dependency.

Those seeds preserve the captured terrain arrays exactly. Other seeds use the explicitly versioned browser OpenSimplex2S/Mulberry32 generator. Reference and procedural terrain are separate sources; seed numbers do not imply parity between generators. Seed 43 with relief preserves its reference coastline but uses browser-generated relief. The UI reports which source was used.

Bush placement is deterministic within the browser implementation. The source PNGs are copied unchanged. Permission recorded for the supplied character reference does not imply a broader artwork license. The branded source reference is not part of the browser public assets.

## Validation and builds

```sh
npm run build
npm test
npm run test:browser
npm run test:parallel
npm run test:production
npm run check
npm run capture:previews
```

The browser suite uses its own development server on port 5195, never silently reuses an existing server, and includes real input, gathering, painting, teardown, narrow viewports and density checks. `test:production` builds and checks all destinations and asset requests under `/a-long-table/`, without exposing development debug state. `check` runs the full sequence with one production build, plus isolated watched-build fixtures for parallel-update checks. Browser checks accept `PLAYWRIGHT_CHANNEL=msedge-canary` to use installed Edge Canary; otherwise install the test browser with `npx playwright install chromium`.

Development traces go to `test-results/browser/` and production traces to `test-results/production/`. The GitHub Actions workflow runs `npm run check` on browser changes and deploys passing `main` builds to GitHub Pages. Pull requests and other branches never deploy.

`capture:previews` requires the development server and updates the five real scene thumbnails; generated review screenshots go to ignored `test-results/manual/`, or `CAPTURE_DIR`.

`npm run build` creates `dist/`, verifies reference freshness and strict types, and enforces JavaScript budgets: Home <=35,000 bytes (<=12,000 gzip); all chunks combined <=1,800,000 bytes (<=530,000 gzip). Gzip figures are computed locally, not a claim about a host's transfer encoding. These budgets include Phaser and protect against accidental eager engine/data loading and oversized regressions.

Deploy `dist/` rather than committing generated output. The live site is <https://nagbharat92.github.io/a-long-table/>. GitHub Pages uses the Actions build source and the `github-pages` environment. Push browser changes to `main`, or manually run **Browser checks and Pages** on `main`, to check and publish the site.
