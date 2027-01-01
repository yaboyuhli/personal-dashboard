import { contextBridge, ipcRenderer } from 'electron';
import { accessChannels, approvalChanged, callChannel, profileChannels, type CallResult, type Dashboard } from './shared/bridge.ts';

async function invoke<T>(channel: string, ...args: unknown[]): Promise<CallResult<T>> {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch {
    return { ok: false, code: 'FAILED' };
  }
}

const dashboard: Dashboard = {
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
  listProfiles: () => invoke(profileChannels.list),
  createProfile: (token, name) => invoke(profileChannels.create, token, name),
  switchProfile: (token, id) => invoke(profileChannels.switch, token, id),
};

contextBridge.exposeInMainWorld('dashboard', Object.freeze(dashboard));
