# Retired browser-migration worktree

The standalone UI has been removed. All active development and the shared explorer shell live in `../a-long-table/browser`.

Run the current app:

```sh
cd ../a-long-table/browser
npm run dev
```

Open <http://localhost:5185/>.

This worktree retains terrain, character and rendering source for development history, not another application UI. Its `browser/npm run dev` command serves only a loopback redirect on port 5193, preserving the URL hash and seed. It never serves old UI assets. `npm run build` delegates to the canonical project.
