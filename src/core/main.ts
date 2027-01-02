import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, Menu, powerMonitor, safeStorage, session, shell, type IpcMainInvokeEvent, type MenuItemConstructorOptions } from 'electron';
import { z } from 'zod';
import { calendars, migrations, notifications, operations, operationLabels, permissionLabels, searches, sources } from '../generated/core.ts';
import {
  accessChannels, approvalChanged, calendarChannel, callChannel, chatChannels, dataChanged, dueChannel, homeLayoutChannels, preferenceChannels, assistantChannels, themeChannels, updateChannels, profileChannels, searchChannel, sourcesChannel,
  unsavedChannel, titleBarChannel, menuCommandChannel, menuCommands, welcomeChannel, welcomeSettingsChannels, wordSourceChannel,
  type CallResult,
} from '../shared/bridge.ts';
import { chatgptProvider } from './ai/chatgpt.ts';
import { base } from './ai/chatgpt-auth.ts';
import { ChatError } from './ai/provider.ts';
import { Profiles } from './profiles.ts';
import { wordLabels, wordPermissions } from './word-sources.ts';
import type { publicJSON } from './public-json.ts';
import { themeOperationLabels, themePermissions, themeTools } from './theme-tools.ts';
import { updates } from './updates.ts';
import { leaveText } from '../shared/leave-text.ts';

export function startDashboard(directory: URL, onReady?: (profiles: Profiles) => void, getWordJSON?: typeof publicJSON) {
  const windowDirectory = new URL('window/', directory);
  const page = new URL('index.html', windowDirectory);
  const assets = new URL('assets/', windowDirectory);
  const preload = fileURLToPath(new URL('preload.cjs', directory));
  let window: BrowserWindow | undefined;
  let allowClose = () => true;
  let resetUnsaved = () => {};

  function openWindow() {
    const isWin = process.platform === 'win32';
    const isMac = process.platform === 'darwin';
    const current = new BrowserWindow({
      ...(isWin ? {
        titleBarStyle: 'hidden' as const,
        titleBarOverlay: { color: '#00000000', symbolColor: '#181b29', height: 36 },
      } : isMac ? {
        titleBarStyle: 'hiddenInset' as const,
        trafficLightPosition: { x: 12, y: 10 },
      } : {}),
      webPreferences: {
        preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    if (!isMac) current.setMenuBarVisibility(false);
    window = current;
    current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    current.webContents.on('will-frame-navigate', event => event.preventDefault());
    current.webContents.on('will-redirect', event => event.preventDefault());
    current.on('close', event => { if (!allowClose()) event.preventDefault(); });
    current.on('closed', () => {
      window = undefined;
      resetUnsaved();
    });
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
        operations, sources, themes: themeTools, getWordJSON,
        permissionLabels: new Map([...permissionLabels, ...themePermissions, ...wordPermissions]),
        operationLabels: new Map([...operationLabels, ...themeOperationLabels, ...wordLabels]),
        createProvider: chatgptProvider({
          packaged: app.isPackaged,
          openBrowser: url => shell.openExternal(url),
          encryption: {
            available: async () => await safeStorage.isAsyncEncryptionAvailable() &&
              !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text'),
            encrypt: value => safeStorage.encryptStringAsync(value),
            decrypt: async bytes => (await safeStorage.decryptStringAsync(bytes)).result,
          },
        }),
        onChatEvent(event) {
          const contents = window?.webContents;
          if (contents && !contents.isDestroyed()) contents.send(chatChannels.event, event);
        },
        onApprovalChange: () => window?.webContents.send(approvalChanged),
        onDataChange(moduleId) {
          const contents = window?.webContents;
          if (contents && !contents.isDestroyed()) contents.send(dataChanged, moduleId);
        },
      });
      const updateService = updates({
        file: join(app.getPath('userData'), 'updates.json'),
        version: app.getVersion(),
        origin: base(app.isPackaged, 'DASHBOARD_UPDATE_ORIGIN', 'https://api.github.com'),
        open: url => shell.openExternal(url),
      });
      onReady?.(profiles);
      powerMonitor.on('resume', () => profiles.refreshWords());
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

      register(chatChannels.status, token => profiles.chat(token, chat => chat.status()));
      register(chatChannels.signIn, (token, consent) => profiles.chat(token, chat => {
        if (typeof consent !== 'boolean') throw new ChatError('CHAT_SIGN_IN_FAILED');
        return chat.signIn(consent);
      }));
      register(chatChannels.signOut, token => profiles.chat(token, chat => chat.signOut()));
      register(chatChannels.send, (token, message) => profiles.chat(token, chat => {
        if (typeof message !== 'string' || message.length > 20_000 || !message.trim()) {
          throw new ChatError('CHAT_MESSAGE_INVALID');
        }
        return chat.send(message);
      }));
      register(chatChannels.cancel, token => profiles.chat(token, chat => chat.cancel()));
      register(chatChannels.reset, token => profiles.chat(token, chat => chat.reset()));
      register(callChannel, (token, name, input) => profiles.call(operations, token, name, input));
      register(calendarChannel, (token, range) => profiles.calendar(calendars, token, range));
      register(dueChannel, token => profiles.due(notifications, token));
      register(sourcesChannel, (token, ids) => profiles.sources(sources, token, ids));
      register(searchChannel, (token, query) => profiles.search(searches, token, query));
      register(profileChannels.list, () => ({ ok: true, value: profiles.list() }));
      register(profileChannels.create, (token, name, preferences) => profiles.create(token, name, preferences));
      register(profileChannels.switch, (token, id) => profiles.switch(token, id));
      register(accessChannels.list, token => profiles.listPermissions(token));
      register(accessChannels.set, (token, name, granted) => profiles.setPermission(token, name, granted));
      register(accessChannels.pending, token => profiles.pendingApproval(token));
      register(accessChannels.decide, (token, id, approve) => profiles.decideApproval(token, id, approve));
      register(welcomeSettingsChannels.read, token => profiles.readWelcomeSettings(token));
      register(welcomeSettingsChannels.save, (token, settings) => profiles.saveWelcomeSettings(token, settings));
      register(wordSourceChannel, (token, action) => profiles.wordSource(token, action));
      register(welcomeChannel, token => profiles.welcome(token));
      register(homeLayoutChannels.read, token => profiles.readHomeLayout(token));
      register(homeLayoutChannels.save, (token, layout) => profiles.saveHomeLayout(token, layout));
      register(updateChannels.start, async () => ({ ok: true, value: await updateService.checkIfDue() }));
      register(updateChannels.check, async () => {
        const status = await updateService.check();
        return status ? { ok: true, value: status } : { ok: false, code: 'FAILED' };
      });
      register(updateChannels.automatic, automatic => typeof automatic === 'boolean'
        ? { ok: true, value: updateService.setAutomatic(automatic) } : { ok: false, code: 'INVALID_INPUT' });
      register(updateChannels.open, async () => {
        await updateService.openPage();
        return { ok: true, value: null };
      });
      register(assistantChannels.read, token => profiles.readAssistant(token));
      register(assistantChannels.save, (token, settings) => profiles.saveAssistant(token, settings));
      register(themeChannels.read, token => profiles.readThemes(token));
      register(themeChannels.save, (token, themes) => profiles.saveThemes(token, themes));
      register(themeChannels.draft, token => profiles.readThemeDraft(token));
      register(themeChannels.decide, (token, seen, keep) => profiles.decideThemeDraft(token, seen, keep));
      register(preferenceChannels.read, token => profiles.readPreferences(token));
      register(preferenceChannels.save, (token, preferences) => profiles.savePreferences(token, preferences));
      register(unsavedChannel, (token, dirty) => profiles.setUnsaved(token, dirty));
      const hexColor = /^#[0-9a-f]{6}$/i;
      register(titleBarChannel, symbolColor => {
        if (typeof symbolColor !== 'string' || !hexColor.test(symbolColor)) {
          return { ok: false, code: 'INVALID_INPUT' };
        }
        if (process.platform === 'win32' && window && !window.isDestroyed()) {
          window.setTitleBarOverlay({ color: '#00000000', symbolColor, height: 36 });
        }
        return { ok: true, value: null };
      });
      const menuCommandSchema = z.enum(menuCommands);
      register(menuCommandChannel, command => {
        const parsed = menuCommandSchema.safeParse(command);
        if (!parsed.success) return { ok: false, code: 'INVALID_INPUT' };
        if (!window || window.isDestroyed()) return { ok: true, value: null };
        const contents = window.webContents;
        switch (parsed.data) {
          case 'close': window.close(); break;
          case 'exit': app.quit(); break;
          case 'undo': contents.undo(); break;
          case 'redo': contents.redo(); break;
          case 'cut': contents.cut(); break;
          case 'copy': contents.copy(); break;
          case 'paste': contents.paste(); break;
          case 'selectAll': contents.selectAll(); break;
          case 'zoomIn': contents.setZoomLevel(Math.min(contents.getZoomLevel() + 0.5, 5)); break;
          case 'zoomOut': contents.setZoomLevel(Math.max(contents.getZoomLevel() - 0.5, -5)); break;
          case 'resetZoom': contents.setZoomLevel(0); break;
          case 'toggleFullscreen': window.setFullScreen(!window.isFullScreen()); break;
          case 'minimize': window.minimize(); break;
          case 'toggleMaximize':
            if (window.isMaximized()) window.unmaximize();
            else window.maximize();
            break;
        }
        return { ok: true, value: null };
      });

      if (process.platform !== 'darwin') {
        const viewItems: MenuItemConstructorOptions[] = [
          ...(app.isPackaged ? [] : [
            { role: 'reload' as const },
            { role: 'forceReload' as const },
            { role: 'toggleDevTools' as const },
            { type: 'separator' as const },
          ]),
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ];
        Menu.setApplicationMenu(Menu.buildFromTemplate([
          { role: 'fileMenu' },
          { role: 'editMenu' },
          { label: 'View', submenu: viewItems },
          { role: 'windowMenu' },
        ]));
      }

      let quitting = false;
      let closed = false;
      resetUnsaved = () => profiles.clearUnsaved();
      allowClose = () => {
        if (quitting || !window || !profiles.hasUnsaved()) return true;
        try {
          return dialog.showMessageBoxSync(window, {
            type: 'question',
            message: leaveText.question,
            buttons: [leaveText.stay, leaveText.leave],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          }) === 1;
        } catch {
          return true;
        }
      };
      app.on('before-quit', event => {
        if (closed) return;
        event.preventDefault();
        if (quitting || !allowClose()) return;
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
    });
    app.on('window-all-closed', () => app.quit());
  }
}
