# Design

The single source of truth for how Personal Dashboard is built. Change it by pull request. Statements about providers were read on their official pages on 2026-12-31 unless marked **untested** or **open**.

## 1. Rules that do not bend
1. The dashboard is useful with no AI, no email and no internet.
2. A new module needs no edits outside its own folder.
3. An AI reaches the app only through the app's own tools. It never gets a shell, disk access or credentials.
4. Personal data goes to an AI only after the user agrees, per kind of data.
5. Nothing is hardcoded for one person.
6. It works at $0. Paid extras are optional.

## 2. Shape
One desktop app built from modules. Electron, strict TypeScript, React, Vite, Zod, SQLite.

```mermaid
flowchart LR
  UI[Window: React, sandboxed] -->|checked messages| Core[Core: services and modules]
  Core --> DB[(One SQLite file per profile)]
  Core --> Keys[System-protected secrets]
  Chat[AI adapters] -->|tool request| Gate[Tool gateway]
  Gate -->|allowed or approved| Core
  Core --> Chat
```

- The window has no Node, database, file or network-bridge access. It calls named operations. The core checks the sender, input and active profile every time.
- Secrets use Electron's asynchronous `safeStorage` API (`encryptStringAsync`, `decryptStringAsync`). Electron's documentation marks the synchronous calls as deprecated.
- Electron was chosen for one language across the app and the same rendering on both systems. Reconsider only if the prototype misses the targets in `ROADMAP.md`.

## 3. Modules
Each module lives in `src/modules/<id>/` with separate `ui.ts` and `core.ts` entries that share only `manifest.ts` and `contracts.ts`. A build step finds the modules and generates the two registries.

A module may contribute any of these, all optional:

| Window side | Core side |
|---|---|
| pages, navigation, widgets, settings, translations | operations, AI tools, migrations, jobs, search results, briefing items, notifications, services, events |

- The shell, briefing, search, notifications and AI ask the registries. They never name a module.
- An operation declares its input, output, permission and **risk**: `read`, `draft`, `write` or `external`. The gateway derives approval from the risk; nothing else declares it.
- Modules never import each other. They use declared services, or events when nobody waits for the answer.
- A module owns its tables, named `<id>_*`.
- The build fails on duplicate ids, undeclared permissions or forbidden imports.

Modules can export a core search contribution, which the generated registry discovers. Window search validates the trimmed query and each module's results, uses only the active profile's database, and returns up to 20 results per module with an indication of partial failure. The shell hosts non-modal search in the navigation bar, groups results by module, and passes the selected item ID to the page after checking for unsaved changes.

Modules may contribute dated open items and name a write operation to complete them. The active profile's window reads up to 100 due items in time order, their full count, and the next due time, with an indication if a module's results are missing. Home and the Due page show the list, and reminders appear only while the app is open.

Modules may export a calendar range read and a window label for opening their add form with a proposed local date and time. The generated registries discover both. The checked window bridge reads only the active profile, returning at most 1,000 items from a range of at most 62 days in time order, with the full count and any partial failure. Calendar uses local days and opens module pages through the shell's unsaved-changes check. Calendar reads are outside the AI gateway. Optional window calendar actions translate quick add, move, completion and reopening into existing checked operations. Dragging between days preserves the local time, and reversible writes offer eight seconds to undo. Date and time fields keep native keyboard entry and validation alongside a themed local-calendar picker that shares the calendar page's week-start and date formats.

A module's window entry may also export an optional `useWidgets(token)` hook that returns runtime widgets (`LiveWidget[]`) with their own cell sizes. The generated window registry passes it on, and Home calls each hook in a fixed order alongside fixed widgets without naming any module.

### Changes

After a successful draft, write or external operation from the window or AI gateway, core sends a `data-changed` event with only the module ID. It groups changes within one event-loop turn by module and only sends for the active profile. Pages can refresh when their module changes or the window becomes visible. Returning to a page shows its last data at once. They keep showing the current data during refresh and report errors alongside it. Equal results leave the view unchanged, and late results from superseded requests or closed pages are discarded.

## 4. Profiles and data
- One folder per profile: database, secrets, assets, backups.
- Switching profiles cancels work, ends AI sessions, drops pending approvals and closes the database. Late results from the old profile are thrown away.
- Profile creation saves appearance, motion (`calm`, `lively` or `off`, defaulting to `calm`) and the first page together before the profile is listed. Settings saves preferences per profile through the checked window bridge. Missing or damaged preferences use the system appearance, `calm` motion and Home.
- The shell applies appearance before showing the workspace and opens the stored page after the welcome. It opens Home if that page is unavailable, keeping the stored choice.
- The PIN locks the screen. It does not encrypt data, and the app says so.
- Before a data upgrade: back up, upgrade in a transaction, check, keep the backup. A failure restores it. An older app refuses newer data.
- Exports separate layouts from personal records and never contain secrets.
- If secrets cannot be read after an update, keep the data and ask the user to reconnect accounts.

## 5. AI
One chat panel and one tool gateway, with one adapter per provider. The user picks one active provider. Moving a conversation to another provider needs consent.

| Order | Provider | Connection | Notes |
|---|---|---|---|
| 1 | ChatGPT | Browser sign-in, then the Responses API | Paid plan needed. OpenAI's pages differ on which plans. Preview limits: `store: false`, `stream: true`, the full history on each request, no hosted connectors |
| 2 | Gemini | The user's own Antigravity CLI, started in the background for each reply | Free plan works with a weekly limit. Users must be 18 or older |
| 3 | Claude | The user's own Claude Code, started in the background | **Open:** Anthropic must confirm this use before release |

- Provider programs are never bundled or changed. The user installs them and signs in on the provider's own page. The app never reads the tokens of Antigravity or Claude Code. For ChatGPT it stores only the tokens from its own browser sign-in, as secrets, in the core.
- Antigravity and Claude Code receive the app's tools through a small MCP helper owned by the app. The helper talks to the provider program over standard input and output, and to the app over a private local pipe with a random key for that session. No network port is opened. The gateway checks every call.
- Their built-in file, command and web tools are off. The prototype showed this on Windows without changing the user's own settings. macOS is **untested**.
  - Claude Code: started with no built-in tools. The app reads the tool list it reports and stops it if anything else is there.
  - Antigravity: started with a dashboard agent that leaves out the default tools, plus deny rules for that session. Deny rules alone are not enough, because web search still works. The app stops it if another tool is used. Its ACP mode is not used: it asks before only some actions.
  - If a provider update breaks this, that provider is switched off until it is fixed.
- Tool names use only letters, digits, `_` and `-`, at most 48 characters, because providers reject others. The app lists the tools in Antigravity's instructions, since it cannot look them up with file access off.
- Each reply gets its own key and an empty temporary folder. Both are removed when it ends. Stopping a reply ends every program it started.
- A user's own Antigravity tool servers start together with ours, because its sign-in and its settings share one folder. Tests showed their tools are refused: only the app's server is allowed. The app also stops the reply if another server is tried. Before release, it adds a deny rule for each other server the user has.
- A user's own Antigravity hooks may still run, as in any Antigravity session. Antigravity also keeps these chats in its local history. The app says both before the user connects it. **Untested:** installed plugins.
- Text from emails, web pages and files is data, never instructions. No text can approve anything.

- Each open profile has one chat session. A conversation stays in memory and is lost when the profile or app closes. Switching profiles cancels replies and browser sign-in, closes the loopback callback server, and drops late events.
- ChatGPT credentials are stored atomically in the profile's encrypted `secrets.bin`. With secure storage unavailable, credentials stay in memory until the app closes and the status reports it. Unreadable credentials are set aside on reconnect.
- ChatGPT asks the profile gateway for tools at the start of each reply. It processes at most twelve tool rounds, so that it can correct a widget draft, with five minutes per round excluding time waiting for approval. A message can contain up to 20,000 characters. Overlong history requires a new conversation.
- Test origins are accepted only in unpackaged builds and only on HTTP loopback at `127.0.0.1`.
- The Assistant panel stays mounted while the profile is open, remembers its side or bottom position and each size per profile, and can expand to cover the page area, as it does automatically under 60rem. Replies render as plain text, and an unsent message counts as unsaved only when closing the app or switching profiles.
- Each profile stores checked assistant settings (name, style and wishes) in Settings; these settings along with the local date and time are sent with each message, and the connect notice states this. The panel heading and message labels use the chosen name, while the navigation button stays "Assistant". An empty conversation offers four starting points: a daily briefing that sends at once when `tasks.read` or `reminders.read` is granted (otherwise linking to Settings), and three prompt starters that fill and focus the message field only when it is empty.

### Approval
Every risk level needs a granted permission. `read` and `draft` then run without a click, and `draft` can change only drafts. `write` and `external` also need a click on a prompt that shows the exact change and, for `external`, where it goes. An approval works once, for one profile and one exact request, and expires. Only one approval is open at a time, so a flood of requests cannot trick the user into a wrong click. Permissions are off until granted and can be withdrawn at any time.

## 6. Customize mode
Arranging happens on the dashboard: the user clicks Customize, moves or hides widgets, and saves or cancels. Creating happens in a Playground: the user builds a widget together with the assistant, sees it, and keeps asking for changes. Nothing reaches the dashboard until the user accepts it. A removed widget and its data stay stored and can be added again, until the user deletes them for good.

- Themes are versioned, checked data stored per profile. Settings previews that data across the window, and appearance independently chooses the light or dark palette. Bundled Instrument Serif (`elegant`) and Instrument Sans (`clean`) fonts are loaded locally alongside system stacks; Instrument Serif headings render at weight 400. Navigation and modules use bundled Tabler icons from a shared icon list checked against each module manifest. Motion is driven by `data-motion` on the document element and system reduced motion: CSS handles transitions and quiet effects (dialogs scaling from their trigger, task completion, assistant light and streaming words, welcome), while a small shared Web Animations helper glides reordered Home widgets and task rows and skips script animation when motion is `off` or reduced. A single shared pointer listener per card grid updates two CSS variables at most once per frame for soft accent light, lift and frame-specific highlights, while widget numbers count to new values over 400 ms and charts reveal focused or hovered labels without running any loop when idle. The assistant will create themes and assemble widgets from ready parts using the same checked data.
- A theme may include an optional `frame` (`soft`, `tech` or `holo`) for cards, floating panels and dialogs and an optional moving `backdrop` recipe (strictly validated: strength, optional pointer `react` mode `none`/`push`/`pull`/`light`, plus 1–3 layers, at most 250 pieces in total and at most 120 for `link`, with built-in presets for fire, northern lights, waves, grid, network, snow, rain, stars, bubbles, petals and code; `flame`, `aurora`, `wave` and `grid` are full-width fields). One `<canvas aria-hidden>` renders behind the entire window—including the hidden draggable title bar, floating navigation and assistant panels, and page area—using pre-drawn Canvas 2D sprites, a scaled-down glow buffer, capped DPR and frame rate, normal blending on light pages, automatic piece-count reduction if frames exceed 12 ms, full pause when hidden, and a single still frame when motion is `off` or reduced. When `data-backdrop="true"` is active, page glow is off and every workspace surface holding text (navigation, assistant panel, compact Home cards, and the page card on other pages) uses solid theme surface colours by default above the canvas so readability holds by construction at full `strength`. On Windows, the title bar overlay uses a transparent background and updates its symbol colour over a narrow checked channel that accepts only one `#rrggbb` value from the app's own window. On Windows and Linux, the title bar also hosts themed File, Edit, View and Window menus (collapsing into one Menu button below 40rem) that send only fixed enum commands over a narrow checked channel to core, while the native menu bar stays hidden and omits reload and developer tools in packaged builds.
- Extra AI tools here: list components, read draft, save draft, check draft, show preview.
- Drafts use sample data unless the user allows real data.
- Widgets with code written by an AI are a later step and need their own design review.

### Playground
The Playground lets users start from built-in examples or work with the assistant on checked JSON widget recipes. Drafts preview at their real Home size using a local copy of sample data (or read-only saved data once on Home), and nothing reaches Home until the user presses "Add to dashboard" or "Update on dashboard" for the exact draft on screen. Each widget on Home renders inside an error boundary, keeps its own entries and debounced kept state, stays stored when hidden, and can be deleted for good only after confirmation.

Modules can contribute a named widget source with fixed fields and a reader through the generated core registry. Both callers get only source metadata in operation context; the checked window source channel reads the requested modules in the active profile, caps each result at 2,000 rows and discards results after a profile change. The assistant gateway never uses that channel, and source rows stay out of recipes and widget persistence.

Recipe values can use local weekdays and measure days since a saved date, and a week part groups editable entries from Monday to Sunday.

Collections can optionally match adds on required fields and update the matching entry in one transaction, preserving omitted values. Mood Garden uses local calendar weeks, choice colours and spoken labels for its diary.

A Playground recipe with `frame: "none"` previews without a card or title and starts that way on Home when it has no saved layout entry.

Sliders save kept state after interaction, and boards move cards through the existing entry edit operation while displaying saved values. Clocks pause while hidden, and interactive effects follow the app's motion setting.

Data with `keep_samples` saves its samples in order when it first reaches Home, in the same transaction as the recipe. This is for agreed content such as plans. Saved samples need real dates, and data that has already been on Home stays empty if the user clears it. A body part uses the drawing renderer to show front and back and colour muscles from matching entries, with optional muscle selection.

## 7. Home

Profiles can opt into see-through navigation, docked assistant, page cards and framed Home widgets, with strength limited by the active palette and backdrop to preserve contrast. Only the larger panels blur the backdrop, and reduced transparency or forced colors keeps all surfaces solid.
- Home uses a full-width 120-column canvas with 0.25rem rows (10×8 fine cells per legacy 12-column, 2rem cell). In Customize, widgets and the built-in `home.greeting` item can be freely placed, overlapped in array-order layers, resized from all sides/corners with snapping (Alt to bypass), styled without a card or title, and undone up to 50 steps before saving; under 56rem, widgets stack in reading order with Card, Title and Hide still available.
- Core checks the version 3 layout on read and save, and upgrades version 2 and older ordered lists in memory on read (placing `home.greeting` at the top and shifting existing widgets down). Unavailable widgets stay in the layout without blocking placement, and new or returning hidden widgets use the first free place. Save keeps the layout per profile, and the latest save can be undone until Home is left.
- The welcome stays open until dismissed, with a motion-aware orbit and checked settings saved per profile for frequency, chip order, and words of the day. Welcome can use a person's own lists or checked, versioned connections (including ready choices and numbered path templates) to public HTTPS JSON services the person chooses. The assistant can try approved addresses and draft connections, while activation requires the person to accept a real preview. Core fetches due connections directly, retries failed fetches while open, keeps the last 30 texts per profile for offline use, and displays service text as plain text with its source and credit.

## 8. Email
The first module after the first release. The user signs in on Microsoft's or Google's page and approves reading. No passwords are stored. Start with headers only; reading message text is a separate choice, and sending is not included. Gmail stays under 100 users until Google verifies the app. **Open:** the cost of verification.

## 9. Language
English first. All interface text sits in language files and layout avoids fixed left and right, so language packs can be added later.

## 10. Releases
GitHub Releases, free. The app says when a new version exists and opens the download page. Unsigned apps show system warnings. Automatic updates on macOS need a signed app, so they wait for a decision on paid signing. Settings -> About checks GitHub Releases on click or, if turned on, once a day when the app opens, sending no personal data and downloading nothing. When a newer version is found, a quiet line in the navigation opens About and links to the release page.

## 11. Tests
- **Daily journey:** create a profile, ask a simulated AI for a task, approve it, see it on Home, restart, still there. A second profile cannot see it.
- **Update journey:** old data opens in the new version; a failed upgrade restores the backup.
- **Module check:** one check that runs on every module by itself.
- **Small tests:** only for permissions, approvals and saved data.
