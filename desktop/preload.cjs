// Secure bridge between the Enterprise window and the desktop app. Exposes only what the UI needs.
const { contextBridge, ipcRenderer } = require('electron');

const cfg = ipcRenderer.sendSync('enterprise:config') || {};

contextBridge.exposeInMainWorld('enterpriseDesktop', {
  token: cfg.token,
  version: cfg.version,
  platform: cfg.platform,
  unstablePort: !!cfg.unstablePort,
  saveFile: (opts) => ipcRenderer.invoke('enterprise:save-file', opts),
  pickFile: (opts) => ipcRenderer.invoke('enterprise:pick-file', opts || {}),
  printPDF: (opts) => ipcRenderer.invoke('enterprise:print-pdf', opts),
  openExternal: (url) => ipcRenderer.invoke('enterprise:open-external', url),
  showItemInFolder: (p) => ipcRenderer.invoke('enterprise:show-item', p),
  saveCopy: (opts) => ipcRenderer.invoke('enterprise:save-copy', opts),
  onMenu: (fn) => { ipcRenderer.on('enterprise:menu', (_e, action) => fn(action)); },
  quitReady: () => ipcRenderer.send('enterprise:quit-ready'),
  // Updates from the GitHub releases. The main process decides what to download; the page only asks.
  updates: {
    state: () => ipcRenderer.invoke('enterprise:update-state'),
    check: () => ipcRenderer.invoke('enterprise:update-check'),
    download: () => ipcRenderer.invoke('enterprise:update-download'),
    cancel: () => ipcRenderer.invoke('enterprise:update-cancel'),
    install: () => ipcRenderer.invoke('enterprise:update-install'),
    openPage: () => ipcRenderer.invoke('enterprise:update-page'),
    onState: (fn) => { ipcRenderer.on('enterprise:update', (_e, s) => fn(s)); },
  },
});
