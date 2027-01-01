import { contextBridge, ipcRenderer } from 'electron';
import {
  accessChannels, approvalChanged, calendarChannel, callChannel, dataChanged, dueChannel, homeLayoutChannels, preferenceChannels, themeChannels, profileChannels, searchChannel,
  unsavedChannel, welcomeChannel,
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
  calendar: (token, range) => invoke(calendarChannel, token, range),
  due: token => invoke(dueChannel, token),
  search: (token, query) => invoke(searchChannel, token, query),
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
  welcome: token => invoke(welcomeChannel, token),
  readHomeLayout: token => invoke(homeLayoutChannels.read, token),
  saveHomeLayout: (token, layout) => invoke(homeLayoutChannels.save, token, layout),
  readThemes: token => invoke(themeChannels.read, token),
  saveThemes: (token, themes) => invoke(themeChannels.save, token, themes),
  readPreferences: token => invoke(preferenceChannels.read, token),
  savePreferences: (token, preferences) => invoke(preferenceChannels.save, token, preferences),
  setUnsaved: (token, dirty) => invoke(unsavedChannel, token, dirty),
  createProfile: (token, name, preferences) => invoke(profileChannels.create, token, name, preferences),
  switchProfile: (token, id) => invoke(profileChannels.switch, token, id),
};

contextBridge.exposeInMainWorld('dashboard', Object.freeze(dashboard));
