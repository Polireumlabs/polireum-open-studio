const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("studioHost", {
  info: () => ipcRenderer.invoke("studio:info"),
  seen: () => ipcRenderer.invoke("studio:seen"),
  check: () => ipcRenderer.invoke("studio:check"),
  install: () => ipcRenderer.invoke("studio:install"),
  onUpdate: (fn) => ipcRenderer.on("studio:state", (_, state) => fn(state)),
  onPrepare: (fn) =>
    ipcRenderer.on("studio:prepare", async (_, id, updating) => {
      let answer = "failed";
      try {
        answer = await fn(updating);
      } finally {
        ipcRenderer.send("studio:prepared", id, answer);
      }
    }),
});
