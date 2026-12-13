const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("razaDesktop", {
  chooseFolder: () => ipcRenderer.invoke("raza:choose-folder"),
  searchFiles: (folder, query) => ipcRenderer.invoke("raza:search-files", folder, query)
});
