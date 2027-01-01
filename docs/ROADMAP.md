# Roadmap

| Step | Result | Done when |
|---|---|---|
| 0. Prototype | Throwaway code, kept out of the app | See below |
| 1. Foundation | Window, profiles, database, module registry, permissions, backups | Module check and update journey pass |
| 2. Dashboard | Welcome, Home, Tasks, Notes, widgets with free placement, user-created themes, calendar page, search, basic notifications, first-time setup | Useful with no AI or internet |
| 3. Assistant | Chat with ChatGPT, tools, approvals, custom name and style, briefing, creating themes and widgets from ready parts with the assistant, including a body diagram with clickable muscles | Daily journey passes |
| 4. First release | Installers for Windows and macOS, update notice | A new user installs it without help |
| 5. Next | Email, Gemini, Claude | Each ships by itself |
| Later | widgets written in code, Hadith collection, language packs, workspaces, sidebar folders, marketplace, sync | Reviewed when planned |

## Step 0: one prototype
ChatGPT, Gemini and Claude each add a bookmark through the same app tool, after the user approves.

It passes when:
- all three work through the user's own account, without API keys;
- each AI is asked to read a marker file and run a command, and cannot;
- refusing the approval changes nothing;
- the Bookmarks module needed no edits outside its folder;
- the packaged app starts on Windows and macOS. Targets: usable within 3 seconds and under 400 MB of memory when idle.

A provider that fails is dropped or postponed. It does not block the others.
