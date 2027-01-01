import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, session, type IpcMainInvokeEvent } from 'electron';
import { migrations, operations } from '../generated/core.ts';
import { callChannel, profileChannels, type CallResult } from '../shared/bridge.ts';
import { Profiles } from './profiles.ts';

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

  void app.whenReady().then(() => {
    const profiles = new Profiles(app.getPath('userData'), migrations);
    function register(channel: string, action: (...args: unknown[]) => CallResult | Promise<CallResult>) {
      ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args: unknown[]): Promise<CallResult> => {
        const contents = window?.webContents;
        const frame = event.senderFrame;
        if (!contents || event.sender !== contents || !frame ||
            frame !== contents.mainFrame || frame.url !== page.href) {
          return { ok: false, code: 'FORBIDDEN' };
        }
        try {
          return await action(...args);
        } catch {
          return { ok: false, code: 'FAILED' };
        }
      });
    }

    register(callChannel, (token, name, input) => profiles.call(operations, token, name, input));
    register(profileChannels.list, () => ({ ok: true, value: profiles.list() }));
    register(profileChannels.create, (token, name) => profiles.create(token, name));
    register(profileChannels.switch, (token, id) => profiles.switch(token, id));
    app.on('before-quit', () => profiles.close());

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
