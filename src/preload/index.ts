import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { AideApi } from '@shared/api';

function subscribe<T>(channel: string) {
  return (listener: (payload: T) => void) => {
    const handler = (_event: unknown, payload: T) => listener(payload);
    ipcRenderer.on(channel, handler);
    return () => void ipcRenderer.off(channel, handler);
  };
}

const api: AideApi = {
  platform: process.platform,
  drawn: () => ipcRenderer.send('drawn'),
  language: () => ipcRenderer.invoke('language'),
  setLanguage: (language) => ipcRenderer.send('set-language', language),
  initialProject: () => ipcRenderer.invoke('initial-project'),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  openFolder: (path) => ipcRenderer.invoke('open-folder', path),
  closeProject: () => ipcRenderer.invoke('close-project'),
  recents: () => ipcRenderer.invoke('recents'),
  forgetRecent: (root) => ipcRenderer.invoke('forget-recent', root),
  projectSettings: () => ipcRenderer.invoke('project-settings'),
  changeProjectSettings: (change) => ipcRenderer.send('change-project-settings', change),
  list: (dir) => ipcRenderer.invoke('list', dir),
  read: (path) => ipcRenderer.invoke('read', path),
  fileIndex: () => ipcRenderer.invoke('file-index'),
  search: (id, options) => ipcRenderer.send('search', id, options),
  cancelSearch: () => ipcRenderer.send('cancel-search'),
  showMenu: (path, dir, place) => ipcRenderer.send('show-menu', path, dir, place),
  closeWindow: () => ipcRenderer.send('close-window'),
  followState: () => ipcRenderer.invoke('follow-state'),
  isConnected: () => ipcRenderer.invoke('is-connected'),
  setConnected: (on) => ipcRenderer.invoke('set-connected', on),
  stepText: (id) => ipcRenderer.invoke('step-text', id),
  nextStep: (id, read) => ipcRenderer.send('next-step', id, read),
  callBack: () => ipcRenderer.send('call-back'),
  fastForward: (turn, on) => ipcRenderer.send('fast-forward', turn, on),
  ask: (question) => ipcRenderer.send('ask', question),
  cancelQuestion: (id) => ipcRenderer.send('cancel-question', id),
  pathOfDroppedFile: (file) => webUtils.getPathForFile(file),
  onChanged: subscribe('changed'),
  onSearch: subscribe('search'),
  onFollow: subscribe('follow'),
  onAnswer: subscribe('answer'),
  onCommand: subscribe('command'),
  onLanguage: subscribe('language'),
};

contextBridge.exposeInMainWorld('aide', api);
