import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, session } from 'electron';
import { operations } from '../generated/core.ts';
import { callChannel, type CallResult } from '../shared/bridge.ts';

const windowDirectory = new URL(/* @vite-ignore */ './window/', import.meta.url);
const page = new URL('index.html', windowDirectory);
const assets = new URL('assets/', windowDirectory);
const preload = fileURLToPath(new URL(/* @vite-ignore */ './preload.cjs', import.meta.url));
let window: BrowserWindow | undefined;

function openWindow() {
  const current = new BrowserWindow({
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window = current;
  current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  current.webContents.on('will-frame-navigate', event => event.preventDefault());
  current.webContents.on('will-redirect', event => event.preventDefault());
  current.on('closed', () => { window = undefined; });
  void current.loadURL(page.href);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  ipcMain.handle(callChannel, async (event, name: unknown, input: unknown): Promise<CallResult> => {
    try {
      const contents = window?.webContents;
      const frame = event.senderFrame;
      if (!contents || event.sender !== contents || !frame ||
          frame !== contents.mainFrame || frame.url !== page.href) {
        return { ok: false, code: 'FORBIDDEN' };
      }
      if (typeof name !== 'string' || !Object.hasOwn(operations, name)) {
        return { ok: false, code: 'UNKNOWN_OPERATION' };
      }
      const operation = operations[name];
      if (operation.risk !== 'read') return { ok: false, code: 'FORBIDDEN' };
      const parsed = await operation.input.safeParseAsync(input);
      if (!parsed.success) return { ok: false, code: 'INVALID_INPUT' };
      const result = await operation.output.safeParseAsync(await operation.run(parsed.data));
      return result.success ? { ok: true, value: result.data } : { ok: false, code: 'FAILED' };
    } catch {
      return { ok: false, code: 'FAILED' };
    }
  });

  void app.whenReady().then(() => {
    const local = session.defaultSession;
    local.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
    local.setPermissionCheckHandler(() => false);
    local.webRequest.onBeforeRequest(({ url }, reply) => {
      reply({ cancel: url !== page.href && !url.startsWith(assets.href) });
    });
    openWindow();
    app.on('activate', () => { if (!window) openWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
