# a long table: browser edition

Browser-native game using Phaser 4.2.1, TypeScript and Vite. Navigation uses EasyStar 0.4.4 directly, not an older Phaser plugin. All game systems run in the browser.

## Run

Requires Node.js 22.12 or newer.

```sh
cd browser
npm ci
npm run dev
```

Open <http://localhost:5190/> (defaults to `#/ui`) for UI design or <http://localhost:5190/#/island> for the game-first Island screen. Explicit hash destinations and their URL settings are preserved.

### Protected UI preview

`npm run dev` starts this worktree's held-update preview on **5190**, bound to loopback. It does not start, reuse, stop or change the concurrent `/a-long-table-web` preview on **5185** or its production preview on **5186**. A busy port fails rather than silently switching ports. The watched build runs in-process, so no internal server port is needed. `npm run dev:hot` explicitly opts into ordinary Vite HMR on **5191**; never use that command for a session you want to preserve. `npm run preview` retains the existing production-preview command on 5186; do not run it alongside the other worktree there.

Every tab initially holds updates. Open **Updates held** in the bottom-right corner, then **Apply update** when ready. Applying reloads only that tab, and the controls warn that unsaved runtime state resets. Clear **Hold updates in this tab** to opt that tab into automatic updates; hidden tabs defer automatic application until visible. This preference uses `sessionStorage`, survives reloads and is not broadcast to other tabs. Keep separate tabs for design variants or a long-running Island session.

The injected host is **`body > aside[data-parallel-preview]`**, with accessible name **Development updates**. Its controls use an open shadow root. To integrate with a crowded HUD, set `--parallel-preview-inset` (CSS top/right/bottom/left shorthand), `--parallel-preview-transform` and optionally `--parallel-preview-z-index` on `body`, the document root or the host itself. Defaults are `auto 12px 12px auto`, `none` and `10000`. Variables set only on `.game-shell` do not reach the host, which is its sibling rather than a child.

For example, a host with a genuinely free top-center slot can use:

```css
body:has(> aside[data-parallel-preview]) {
  --parallel-preview-inset: 76px auto auto 50%;
  --parallel-preview-transform: translateX(-50%);
}
```

Choose placement to fit the actual layout; moving the widget must not cover the Library Close button. Alternatively, keep it in the bottom corner and use `body:has(> aside[data-parallel-preview]) .game-shell .game-hud-bottom` to reserve a development-only strip below the HUD. Adjust the library/context offsets along with a lifted HUD. The selector cannot match a normal production page because no host is injected there, so reserved space must be guarded by it rather than added unconditionally. The generic runner deliberately does not move production controls or impose a game-specific reservation.

URL settings such as seed, pause and inspection survive applying an update. Inventory, gathering progress, camera position, component interaction state and painted navigation fixtures do not. Refreshing or switching destinations also starts a fresh session. This is update isolation, not game-state persistence: backend/API responses and new requests for public asset URLs are not frozen.

Private notification scopes are deliberately narrow:

| Changed files | Tabs notified |
| --- | --- |
| `src/ui/**` (including shared `island-experience.ts` and nested files) | UI and Island |
| `src/ui-explorer.ts` (UI library catalog) | UI only |
| `src/island-explorer.ts` | Island only |
| Everything else, including character/foraging/navigation, game-view/render, core, routing, styles and public assets | All tabs |

Mixed changes notify all if any file is unclassified. UI components shared by UI and Island must remain shared rather than being copied into route-private implementations. Update scopes live in `dev/parallel-preview/scopes.mjs`; a trailing `/**` matches that directory's descendants, while other entries are exact project-relative paths. Unknown files always fail closed to shared notifications.

The reusable runner in `dev/parallel-preview/` uses Vite's watched-build API, not HMR or patched Vite internals. It atomically publishes complete builds from memory, never writes to `dist/`, retains old hashed chunks for held tabs' lazy imports, and leaves the last working build available after a build error. Only this runner injects the development update controls; ordinary production builds remain injection-free. Old chunks are retained only until the process exits. After restarting the runner, apply the offered update before navigating to a previously unopened destination. Config, environment and preview-tool changes require an explicit restart.

For another isolated port or compatible Vite root:

```sh
npm run dev -- --port 5192
npm run dev -- --root /absolute/path/to/another/project --port 5192
```

The root override reads that project's sources and Vite config without altering them; route scopes still need to fit the target. This is a client-build preview, not a backend/SSR server or a Scout-wide browser setting. It does not change ordinary browser sessions.

### UI design workflow

This is an experimental UI worktree, not a redesign of every explorer or a change to the concurrent web worktree. `#/ui` and `#/island` lazily mount the real, shared full-viewport Island scene. The canvas remains behind the UI: Menu, Tools and library panels overlay it rather than shrinking it, and drawers become bottom sheets on narrow screens. Play, Character, Foraging and Navigation retain their existing layouts.

Open **Library** in `#/ui` to switch between **Controls**, **Foundations** and **Layouts**:

- **Controls:** use the same action, toggle, choices, counter and range primitives as the shared game UI. New island, Levels, Walkability and Paused change the real scene and stay synchronized with its dock. Hover, pressed, selected, disabled and keyboard-focus states are interactive. The **Sample berries** counter/range is a component sample, **not inventory**.
- **Foundations:** inspect semantic colors, typography and spacing, or preview Light/Dark appearance. The theme preview is temporary and restores the prior theme when leaving UI Explorer; it does not save a new preference.
- **Layouts:** compare Adaptive/Compact arrangement and open the same Tools drawer used by Island. Menu provides navigation; Tools holds seed entry, reset, diagnostics and shortcuts rather than crowding the player-facing HUD.

On the scene, **F** fits, **+ / -** zoom, **Space** pauses/resumes, and **R** generates another island. Wheel zoom is also available. Text entry and focused controls retain their own keyboard behavior.

Keep UI and Island open with updates held, change shared primitives or the real Island experience in `src/ui/`, and apply independently to compare before/after while the other tab retains its session. `src/ui-explorer.ts` is the UI-only library catalog, while `src/island-explorer.ts` is a thin Island-only adapter; they import the shared `src/ui/island-experience.ts` directly rather than importing one another. Catalog edits leave Island tabs alone, and adapter edits leave UI tabs alone. Shared notifications remain pending across subsequent private edits until each affected tab applies. Keep simulation/rendering changes shared so other explorers are notified honestly.

The home screen links to `#/play`, `#/island`, `#/ui`, `#/character`, `#/foraging` and `#/navigation`. Hash destinations work when deployed to a static project subdirectory without server rewrite rules. Each destination can be opened in another tab. Phaser and packed reference data are separate, content-hashed chunks and are not requested by Home.

The rabbit favicon is carried forward from the prior UI task; it is not generated or rewritten by the preview tooling.

## Destinations

- **Play:** select the character, click ground to walk, or click a ripe bush to gather. Gathering takes 0.8 seconds and yields 3 berries. Bushes regrow after 20 simulation seconds.
- **Island Explorer:** a game-first island with seed, session details and reset tucked into Tools; the compact dock holds New island, Levels, Walkability and Pause. Click terrain to move; zoom or Fit without leaving the canvas. Experimental relief is not enabled in Play.
- **UI Explorer:** the real Island scene plus a Library with Controls, Foundations and Layouts tabs. These are shared live controls, not mock screenshots; sample berries are not inventory, and theme previews reset on leaving. Use held preview tabs to compare designs independently rather than resetting a testing session on every edit.
- **Character Explorer:** the real 18 x 29 PNG, blink, distance-driven hop and landing squash. Idle/Hop/Shallows use the same animation functions as gameplay. Zoom uses integer source-pixel magnification; Fit restores the largest view that fits.
- **Foraging Explorer:** the real gathering system with bush selection and ripe/depleted/growing fixture controls. Pause freezes simulation time.
- **Navigation Explorer:** an editable terrain fixture or either island mode. Existing EasyStar handles weighted path search; our adapter preserves cliff rules, clearance, continuous destinations and safe route simplification. The fixture editor changes only this session.

Use +/- or the wheel to zoom; F fits the view. R generates another island, or resets the authored navigation/character fixture. Seed changes validate input and preserve the previous world on failure.

Sessions are intentionally temporary: Home/reload starts a fresh simulation. This migration does not add saved inventory or offline progression. Seed, inspection and pause options can be reproduced in the URL, for example `#/island?seed=42&levels=1&paused=1`.

## Shared code and parallel development

`src/core/contracts.ts` defines world, traversal and actor data. World generation and terrain classification live in `world.ts`, pathfinding in `navigation.ts`, and character/gathering state in `game.ts`. `src/render/` is the shared Phaser adapter. Destinations compose these modules instead of copying them.

`src/destinations.ts` is the home registry. Only the active destination mounts a game; Home uses static images captured from the real scenes. Switching destinations disposes the old renderer and listeners. Hidden tabs pause simulation rather than replaying elapsed wall time.

Use separate branch worktrees and preview ports for simultaneous source edits. Worktrees do not share unfinished edits. Integrate contract changes first, then reviewed module changes. Only one writer should change contracts, package/build configuration or the central destination registry at a time.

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

The browser suite uses the isolated development server and includes real input, gathering, painting, teardown, narrow viewports and density checks. `test:production` builds and checks all destinations and asset requests under `/a-long-table/`, without exposing development debug state. `check` runs the full sequence with one build. Browser checks accept `PLAYWRIGHT_CHANNEL=msedge-canary` to use installed Edge Canary; otherwise install the test browser with `npx playwright install chromium`.

`npm run test:parallel` runs the held-update toolkit's disposable fixture tests in headless Edge Canary by default (`PLAYWRIGHT_CHANNEL` can override it). Each test creates and removes its own project beneath `dev/parallel-preview/` and binds an ephemeral loopback port; tests never edit live game source, use the protected 5190 session, or touch 5185/5186. They cover UI/Island scoping, shared changes, per-tab apply and runtime reset, hidden auto-update deferral, build failure/recovery, old chunk retention, reconnects, narrow keyboard controls and production-injection isolation. Run it separately from `check`; never direct browser automation at another person's active preview.

Development traces go to `test-results/browser/` and production traces to `test-results/production/`. The GitHub Actions workflow runs `npm run check` on browser changes and deploys passing `main` builds to GitHub Pages. Pull requests and other branches never deploy.

`capture:previews` requires the development server and updates the five real scene thumbnails; generated review screenshots go to ignored `test-results/manual/`, or `CAPTURE_DIR`.

`npm run build` creates `dist/`, verifies reference freshness and strict types, and enforces JavaScript budgets: Home <=35,000 bytes (<=12,000 gzip); all chunks combined <=1,800,000 bytes (<=530,000 gzip). Gzip figures are computed locally, not a claim about a host's transfer encoding. These budgets include Phaser and protect against accidental eager engine/data loading and oversized regressions.

Deploy `dist/` rather than committing generated output. The live site is <https://nagbharat92.github.io/a-long-table/>. GitHub Pages uses the Actions build source and the `github-pages` environment. Push browser changes to `main`, or manually run **Browser checks and Pages** on `main`, to check and publish the site.
