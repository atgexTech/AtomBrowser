const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("atom", {
  send: (type, data) => ipcRenderer.invoke("atom:action", type, data),
  on: (fn) => {
    const h = (_, s) => fn(s);
    ipcRenderer.on("atom:state", h);
    return () => ipcRenderer.removeListener("atom:state", h);
  },
  stream: (fn) => {
    const h = (_, s) => fn(s);
    ipcRenderer.on("atom:stream", h);
    return () => ipcRenderer.removeListener("atom:stream", h);
  },
  update: (fn) => {
    const h = (_, status) => fn(status);
    ipcRenderer.on("atom:update", h);
    return () => ipcRenderer.removeListener("atom:update", h);
  },
  downloads: (fn) => {
    const h = (_, entries) => fn(entries);
    ipcRenderer.on("atom:downloads", h);
    return () => ipcRenderer.removeListener("atom:downloads", h);
  },
});
contextBridge.exposeInMainWorld("atomFocus", {
  on: (fn) => {
    ipcRenderer.on("atom:focus-address", fn);
  },
  onFind: (fn) => {
    ipcRenderer.on("atom:open-find", fn);
    return () => ipcRenderer.removeListener("atom:open-find", fn);
  },
  onSettings: (fn) => {
    const handler = () => fn();
    ipcRenderer.on("atom:open-settings", handler);
    return () => ipcRenderer.removeListener("atom:open-settings", handler);
  },
  onPanel: (fn) => {
    const handler = (_, name) => fn(name);
    ipcRenderer.on("atom:open-panel", handler);
    return () => ipcRenderer.removeListener("atom:open-panel", handler);
  },
  onLensCapture: (fn) => {
    const handler = (_, value) => fn(value);
    ipcRenderer.on("atom:lens-capture", handler);
    return () => ipcRenderer.removeListener("atom:lens-capture", handler);
  },
  onFindResult: (fn) => {
    const handler = (_, value) => fn(value);
    ipcRenderer.on("atom:find-result", handler);
    return () => ipcRenderer.removeListener("atom:find-result", handler);
  },
});
