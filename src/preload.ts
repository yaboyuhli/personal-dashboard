import { contextBridge, ipcRenderer } from 'electron';
import { callChannel, profileChannels, type CallResult, type Dashboard } from './shared/bridge.ts';

async function invoke<T>(channel: string, ...args: unknown[]): Promise<CallResult<T>> {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch {
    return { ok: false, code: 'FAILED' };
  }
}

const dashboard: Dashboard = {
  call: (token, operation, input) => invoke(callChannel, token, operation, input),
  listProfiles: () => invoke(profileChannels.list),
  createProfile: (token, name) => invoke(profileChannels.create, token, name),
  switchProfile: (token, id) => invoke(profileChannels.switch, token, id),
};

contextBridge.exposeInMainWorld('dashboard', Object.freeze(dashboard));
