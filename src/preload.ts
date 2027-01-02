import type { ChatEvent } from './shared/chat.ts';
import { contextBridge, ipcRenderer } from 'electron';
import {
  accessChannels, approvalChanged, calendarChannel, callChannel, chatChannels, dataChanged, dueChannel, homeLayoutChannels, preferenceChannels, assistantChannels, updateChannels, themeChannels, profileChannels, searchChannel, sourcesChannel,
  unsavedChannel, titleBarChannel, menuCommandChannel, welcomeChannel, welcomeSettingsChannels, wordSourceChannel,
  type CallResult, type Dashboard,
} from './shared/bridge.ts';

async function invoke<T>(channel: string, ...args: unknown[]): Promise<CallResult<T>> {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch {
    return { ok: false, code: 'FAILED' };
  }
}

const dashboard: Dashboard = {
  chatStatus: token => invoke(chatChannels.status, token),
  chatSignIn: (token, consent) => invoke(chatChannels.signIn, token, consent),
  chatSignOut: token => invoke(chatChannels.signOut, token),
  chatSend: (token, message) => invoke(chatChannels.send, token, message),
  chatCancel: token => invoke(chatChannels.cancel, token),
  chatNewConversation: token => invoke(chatChannels.reset, token),
  onChatEvent(listener) {
    const notify = (_event: unknown, event: ChatEvent) => listener(event);
    ipcRenderer.on(chatChannels.event, notify);
    return () => { ipcRenderer.removeListener(chatChannels.event, notify); };
  },
  calendar: (token, range) => invoke(calendarChannel, token, range),
  due: token => invoke(dueChannel, token),
  search: (token, query) => invoke(searchChannel, token, query),
  sources: (token, ids) => invoke(sourcesChannel, token, ids),
  call: (token, operation, input) => invoke(callChannel, token, operation, input),
  listPermissions: token => invoke(accessChannels.list, token),
  setPermission: (token, name, granted) => invoke(accessChannels.set, token, name, granted),
  pendingApproval: token => invoke(accessChannels.pending, token),
  decideApproval: (token, id, approve) => invoke(accessChannels.decide, token, id, approve),
  onApprovalChanged(listener) {
    const notify = () => listener();
    ipcRenderer.on(approvalChanged, notify);
    return () => { ipcRenderer.removeListener(approvalChanged, notify); };
  },
  onDataChanged(listener) {
    const notify = (_event: unknown, moduleId: string) => listener(moduleId);
    ipcRenderer.on(dataChanged, notify);
    return () => { ipcRenderer.removeListener(dataChanged, notify); };
  },
  listProfiles: () => invoke(profileChannels.list),
  readWelcomeSettings: token => invoke(welcomeSettingsChannels.read, token),
  saveWelcomeSettings: (token, settings) => invoke(welcomeSettingsChannels.save, token, settings),
  wordSource: (token, action) => invoke(wordSourceChannel, token, action),
  welcome: token => invoke(welcomeChannel, token),
  readHomeLayout: token => invoke(homeLayoutChannels.read, token),
  saveHomeLayout: (token, layout) => invoke(homeLayoutChannels.save, token, layout),
  updatesAtStart: () => invoke(updateChannels.start),
  checkForUpdates: () => invoke(updateChannels.check),
  setAutomaticUpdateCheck: automatic => invoke(updateChannels.automatic, automatic),
  openUpdatePage: () => invoke(updateChannels.open),
  readAssistant: token => invoke(assistantChannels.read, token),
  saveAssistant: (token, settings) => invoke(assistantChannels.save, token, settings),
  readThemes: token => invoke(themeChannels.read, token),
  saveThemes: (token, themes) => invoke(themeChannels.save, token, themes),
  readThemeDraft: token => invoke(themeChannels.draft, token),
  decideThemeDraft: (token, seen, keep) => invoke(themeChannels.decide, token, seen, keep),
  readPreferences: token => invoke(preferenceChannels.read, token),
  savePreferences: (token, preferences) => invoke(preferenceChannels.save, token, preferences),
  setUnsaved: (token, dirty) => invoke(unsavedChannel, token, dirty),
  setTitleBarColor: symbolColor => invoke(titleBarChannel, symbolColor),
  menuCommand: command => invoke(menuCommandChannel, command),
  createProfile: (token, name, preferences) => invoke(profileChannels.create, token, name, preferences),
  switchProfile: (token, id) => invoke(profileChannels.switch, token, id),
};

contextBridge.exposeInMainWorld('dashboard', Object.freeze(dashboard));
