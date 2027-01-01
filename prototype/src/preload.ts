import { contextBridge, ipcRenderer } from 'electron';
import type { Dashboard } from './bridge';

const dashboard: Dashboard = {
  chatProvider: provider => ipcRenderer.invoke('chat-provider', provider),
  chatStatus: () => ipcRenderer.invoke('chat-status'),
  chatSignIn: consent => ipcRenderer.invoke('chat-sign-in', consent),
  chatSignOut: () => ipcRenderer.invoke('chat-sign-out'),
  chatSend: message => ipcRenderer.invoke('chat-send', message),
  chatUsage: () => ipcRenderer.invoke('chat-usage'),
  chatCancel: () => ipcRenderer.invoke('chat-cancel'),
  snapshot: () => ipcRenderer.invoke('snapshot'),
  search: query => ipcRenderer.invoke('search', query),
  grant: (permission, granted) => ipcRenderer.invoke('grant', { permission, granted }),
  decide: (id, approved) => ipcRenderer.invoke('decide', { id, approved }),
};
contextBridge.exposeInMainWorld('dashboard', dashboard);
