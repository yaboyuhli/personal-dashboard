# Personal Dashboard

A free desktop dashboard for Windows and macOS that keeps your data on your own computer.

The first source build opens a dashboard with a Tasks page. The task list is empty.

## Run it from source

Use Node.js 24 and pnpm 12.5.1 on Windows or macOS.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

## Goals
- A personal home screen with tasks, notes and widgets you can arrange.
- Your choice of AI assistant: ChatGPT, Claude or Gemini, through your own account.
- The AI can only use the app's own tools, and changes need your approval.
- New features are separate modules that plug in without edits to the rest of the app.
- The dashboard stays useful without an AI or an internet connection.

## Contributing
Every change goes through a pull request.

## Licence
[Apache-2.0](LICENSE)
