import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmdirSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import registry from './generated/core';
import { gateway } from './gateway';
import { ChatError, chatgptAuth } from './ai/chatgpt-auth';
import { chatgpt } from './ai/chatgpt';
import { claude } from './ai/claude';
import { gemini } from './ai/gemini';
import { pipeSessions } from './ai/pipe-sessions';
import { providers, type ChatProvider, type ChatTurn } from './bridge';
import type { CoreModule } from './module-types';

const modules: CoreModule[] = registry;
const gate = gateway(modules);
const page = join(import.meta.dirname, 'window', 'index.html');
const pageUrl = pathToFileURL(page).href;
const requestSchema = z.discriminatedUnion('kind', [
  z.strictObject({ key: z.string(), kind: z.literal('list') }),
  z.strictObject({ key: z.string(), kind: z.literal('call'), name: z.string(), args: z.unknown() }),
]);

async function start() {
  const sandboxes = join(app.getPath('userData'), 'sandboxes');
  await rm(sandboxes, { recursive: true, force: true, maxRetries: 3 });
  await mkdir(sandboxes, { mode: 0o700 });
  const directory = process.platform === 'win32' ? undefined : mkdtempSync(join(tmpdir(), 'dashboard-'));
  const endpoint = directory ? join(directory, 'mcp.sock') :
    '\\\\.\\pipe\\dashboard-' + randomBytes(12).toString('hex');
  const sessions = pipeSessions();
  const { key } = sessions.open();
  const server = createServer(socket => {
    const controller = new AbortController();
    socket.on('error', () => socket.destroy());
    socket.on('close', () => controller.abort());
    socket.setEncoding('utf8');
    socket.setTimeout(35_000, () => socket.destroy());
    let buffer = '';
    const receive = async (chunk: string) => {
      buffer += chunk;
      if (buffer.length > 16_384) { socket.destroy(); return; }
      if (!buffer.includes('\n')) return;
      socket.off('data', receive);
      socket.resume();
      try {
        const req = requestSchema.parse(JSON.parse(buffer));
        const signal = AbortSignal.any([controller.signal, sessions.authorize(req.key)]);
        const result = req.kind === 'list' ? gate.tools() : await gate.call(req.name, req.args, signal);
        socket.end(JSON.stringify({ result }) + '\n');
      } catch (error) {
        socket.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Request failed' }) + '\n');
      }
    };
    socket.on('data', receive);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(endpoint, resolve);
  });
  process.env.DASHBOARD_PIPE = endpoint;
  process.env.DASHBOARD_SESSION_KEY = key;
  if (process.argv.includes('--print-session')) {
    console.log(JSON.stringify({ DASHBOARD_PIPE: endpoint, DASHBOARD_SESSION_KEY: key }));
  }
  const window = new BrowserWindow({
    webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      preload: join(import.meta.dirname, 'preload.cjs'),
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  function handle<T>(channel: string, schema: z.ZodType<T>, action: (input: T) => unknown) {
    ipcMain.handle(channel, (event, input: unknown) => {
      const frame = event.senderFrame;
      if (event.sender !== window.webContents || !frame ||
          frame !== window.webContents.mainFrame || frame.url !== pageUrl) {
        throw new Error('Invalid window sender');
      }
      return action(schema.parse(input));
    });
  }
  const auth = chatgptAuth(join(app.getPath('userData'), 'profiles', 'default'));
  const local = { sandboxes, endpoint, sessions, tools: gate.tools, helper: join(import.meta.dirname, 'tool-helper.mjs') };
  const chats = { ChatGPT: chatgpt(auth, gate), Gemini: gemini(local), Claude: claude(local) };
  let provider: ChatProvider = 'ChatGPT';
  let turn: ChatTurn | undefined;
  let localRun: Promise<void> | undefined;
  let accountBusy = false;
  const message = (error: unknown, name: ChatProvider) =>
    error instanceof ChatError ? error.message : name + ' operation failed.';
  async function accountAction(action: () => Promise<void>) {
    if (provider !== 'ChatGPT' || accountBusy || turn?.running) return 'ChatGPT account controls are unavailable.';
    accountBusy = true;
    try { await action(); }
    catch (error) { return message(error, 'ChatGPT'); }
    finally { chats.ChatGPT.reset(); turn = undefined; accountBusy = false; }
  }
  handle('chat-status', z.undefined(), async () => {
    const account = provider === 'ChatGPT' ? await auth.status() : undefined;
    return { ...(provider === 'ChatGPT' ? account : undefined), provider, turn };
  });
  handle('chat-provider', z.enum(providers), next => {
    if (accountBusy || turn?.running) return 'Wait for the current chat operation.';
    if (next !== provider) {
      chats[provider].reset();
      provider = next;
      turn = undefined;
    }
  });
  handle('chat-sign-in', z.boolean(), consent => accountAction(() => auth.signIn(consent)));
  handle('chat-sign-out', z.undefined(), () => accountAction(auth.signOut));
  handle('chat-usage', z.undefined(), () => {
    if (provider === 'ChatGPT') return shell.openExternal('https://chatgpt.com/settings/usage');
  });
  handle('chat-cancel', z.undefined(), () => chats[provider].cancel());
  handle('chat-send', z.string().trim().min(1).max(8000), async prompt => {
    if (accountBusy || turn?.running) return 'Wait for the current chat operation.';
    const current: ChatTurn = { text: '', running: true };
    const name = provider;
    turn = current;
    const reply = chats[name].send(prompt, delta => { current.text += delta; })
      .catch(error => { current.error = message(error, name); })
      .finally(() => { current.running = false; localRun = undefined; });
    if (name !== 'ChatGPT') localRun = reply;
    await reply;
  });
  window.on('closed', () => chats[provider].cancel());
  app.on('before-quit', event => {
    chats[provider].cancel();
    if (localRun) {
      event.preventDefault();
      void localRun.then(() => app.quit());
    }
  });

  handle('snapshot', z.undefined(), () => ({
    approvals: gate.approvals(),
    permissions: Array.from(gate.permissions, ([name, granted]) => ({ name, granted })),
    pages: Object.fromEntries(modules.map(module => [module.manifest.id, module.page?.()])),
    briefing: modules.flatMap(module => module.briefing?.() ?? []),
  }));
  handle('search', z.string().max(200), query =>
    modules.flatMap(module => module.search?.(query.trim().toLowerCase()) ?? []));
  handle('grant', z.strictObject({ permission: z.string(), granted: z.boolean() }), ({ permission, granted }) => {
    if (!gate.permissions.has(permission)) throw new Error('Unknown permission');
    gate.permissions.set(permission, granted);
  });
  handle('decide', z.strictObject({ id: z.uuid(), approved: z.boolean() }), ({ id, approved }) =>
    gate.decide(id, approved));
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    server.close();
    if (directory) rmdirSync(directory);
  });
  await window.loadFile(page);
}

if (!app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(start).catch(error => {
  console.error(error);
  app.exit(1);
});
