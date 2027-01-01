import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, session, type IpcMainInvokeEvent } from 'electron';
import { migrations, operations, operationLabels, permissionLabels } from '../generated/core.ts';
import { accessChannels, approvalChanged, callChannel, dataChanged, profileChannels, type CallResult } from '../shared/bridge.ts';
import { Profiles } from './profiles.ts';

export function startDashboard(directory: URL, onReady?: (profiles: Profiles) => void) {
  const windowDirectory = new URL('window/', directory);
  const page = new URL('index.html', windowDirectory);
  const assets = new URL('assets/', windowDirectory);
  const preload = fileURLToPath(new URL('preload.cjs', directory));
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
      const profiles = new Profiles(app.getPath('userData'), migrations, {
        operations, permissionLabels, operationLabels,
        onApprovalChange: () => window?.webContents.send(approvalChanged),
        onDataChange(moduleId) {
          const contents = window?.webContents;
          if (contents && !contents.isDestroyed()) contents.send(dataChanged, moduleId);
        },
      });
      onReady?.(profiles);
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
      register(accessChannels.list, token => profiles.listPermissions(token));
      register(accessChannels.set, (token, name, granted) => profiles.setPermission(token, name, granted));
      register(accessChannels.pending, token => profiles.pendingApproval(token));
      register(accessChannels.decide, (token, id, approve) => profiles.decideApproval(token, id, approve));

      let quitting = false;
      let closed = false;
      app.on('before-quit', event => {
        if (closed) return;
        event.preventDefault();
        if (quitting) return;
        quitting = true;
        void profiles.close().finally(() => { // a failed close must not keep the app open
          closed = true;
          app.quit();
        });
      });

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
}
