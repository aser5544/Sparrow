const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  getBackendUrl: () => ipcRenderer.invoke("get-backend-url"),
  openFolder: (folderPath) => ipcRenderer.invoke("open-folder", folderPath),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
  onBackendLog: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on("backend-log", handler);
    return () => ipcRenderer.removeListener("backend-log", handler);
  },
});
