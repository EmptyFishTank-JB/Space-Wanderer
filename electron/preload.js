// The only door between the page and the machine. Runs sandboxed with contextIsolation; the page gets
// window.electronAPI and nothing else (no require, no process). src/platform.js reads it.
// Storage is synchronous on purpose: the game's save code reads and writes a getItem/setItem store.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const sync = (ch, ...a) => ipcRenderer.sendSync(ch, ...a);

contextBridge.exposeInMainWorld('electronAPI', {
  version: 1,
  versions: { electron: process.versions.electron || '', chrome: process.versions.chrome || '' }, // (the benchmark's report says which shell it ran in)
  storage: {
    getItem: (k) => sync('sw:storage:get', String(k)),
    setItem: (k, v) => { sync('sw:storage:set', String(k), String(v)); },
    removeItem: (k) => { sync('sw:storage:remove', String(k)); },
    key: (i) => sync('sw:storage:key', i | 0),
    length: () => sync('sw:storage:length'),
  },
  fullscreen: {
    get: () => ipcRenderer.invoke('sw:fs:get'),
    set: (on) => ipcRenderer.invoke('sw:fs:set', !!on),
    // the window's own enter/leave-full-screen (F11, the OS), so the page's state follows: fn(boolean); returns an unsubscribe
    onChange: (fn) => { const h = (e, on) => { try { fn(!!on); } catch { /* the page's listener failed */ } }; ipcRenderer.on('sw:fs:changed', h); return () => ipcRenderer.removeListener('sw:fs:changed', h); },
  },
  // text files the page makes for the player (the in-game benchmark's report): into <user data>/reports, and that folder shown in the system's file manager
  files: {
    save: (name, text) => ipcRenderer.invoke('sw:files:save', String(name), String(text)),
    showFolder: () => ipcRenderer.invoke('sw:files:folder'),
  },
  // the ANGLE backend (electron/backend.js): status() says which is in use and the player's pick, set(name | 'auto') saves a pick for the next start, report(kind, detail) tells the shell how the card went
  gpu: {
    status: () => ipcRenderer.invoke('sw:gpu:backend'),
    set: (name) => ipcRenderer.invoke('sw:gpu:set', String(name)),
    report: (kind, detail) => { try { ipcRenderer.send('sw:gpu:report', { kind: String(kind), detail: detail === undefined ? null : JSON.parse(JSON.stringify(detail)) }); } catch { /* a report is a courtesy */ } },
  },
  quit: () => ipcRenderer.send('sw:quit'),
  devPages: () => !!sync('sw:devpages'), // (false in a packaged build without the dev pages: the DEVELOPER menu hides)
  steam: {
    status: () => ipcRenderer.invoke('sw:steam:status'),
    unlockAchievement: (id) => ipcRenderer.invoke('sw:steam:achievement', String(id)),
    cloudWrite: (name, text) => ipcRenderer.invoke('sw:steam:cloud-write', String(name), String(text)),
    cloudRead: (name) => ipcRenderer.invoke('sw:steam:cloud-read', String(name)),
  },
});
