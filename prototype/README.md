# Personal Dashboard prototype

Install with `pnpm install`. Run `pnpm check` for typechecking, the build, and the Electron journey.
Run `pnpm start` after building to open the dashboard. Bookmarks and grants are kept in memory.

To try the simulated AI manually, start the app with `pnpm start --print-session`.
Copy the two printed values into `DASHBOARD_PIPE` and `DASHBOARD_SESSION_KEY` in a second terminal.
Treat the session key as private. It changes when the app restarts.
Run `pnpm simulate --list` to discover tools or `pnpm simulate` to request a bookmark.
Enable the write permission in the dashboard and use the approval prompt to accept or refuse.

## Part B adapters

Start `node dist/tool-helper.mjs` as a stdio MCP server with the app's
`DASHBOARD_PIPE` and `DASHBOARD_SESSION_KEY` in the helper's environment.
Discover tool schemas through MCP and send calls to this helper. Keep approval in the dashboard.
An in-core adapter can use the same gateway's tool listing and call methods.
A new module supplies a manifest, UI entry, and core entry in its own folder.
The build discovers modules and regenerates both registries.
