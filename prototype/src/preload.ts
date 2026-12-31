import { contextBridge, ipcRenderer } from 'electron';
import type { Dashboard } from './bridge';

const dashboard: Dashboard = {
  snapshot: () => ipcRenderer.invoke('snapshot'),
  search: query => ipcRenderer.invoke('search', query),
  grant: (permission, granted) => ipcRenderer.invoke('grant', { permission, granted }),
  decide: (id, approved) => ipcRenderer.invoke('decide', { id, approved }),
};
contextBridge.exposeInMainWorld('dashboard', dashboard);
