import { contextBridge, ipcRenderer } from 'electron';
import { callChannel, type Dashboard } from './shared/bridge.ts';

const dashboard: Dashboard = Object.freeze({
  async call(operation: string, input: unknown) {
    try {
      return await ipcRenderer.invoke(callChannel, operation, input);
    } catch {
      return { ok: false, code: 'FAILED' };
    }
  },
});

contextBridge.exposeInMainWorld('dashboard', dashboard);
