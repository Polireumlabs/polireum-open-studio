const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("studioDevice", {
  restore: () => ipcRenderer.invoke("device:restore"),
  save: key => ipcRenderer.invoke("device:save", key),
  forget: () => ipcRenderer.invoke("device:forget"),
});
