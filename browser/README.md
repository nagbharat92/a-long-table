# Retired standalone browser UI

The old UI has been removed. Active development, documentation and tests live in `../../a-long-table/browser`.
Run `npm run dev` there and open <http://localhost:5185/>.

This worktree's `npm run dev` and `npm run preview` serve only a loopback redirect on port 5193. Existing route hashes, seeds and query parameters are forwarded to the canonical app. Old UI asset requests return HTTP 410. `npm run build` builds the canonical app.

Terrain, character, rendering algorithms and their reference data remain as source history. The whole-island geometry and rasterizer have been integrated into the canonical project's `src/world-family/` modules. No standalone interface is maintained here.
