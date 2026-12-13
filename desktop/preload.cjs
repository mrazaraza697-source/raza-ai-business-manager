const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("razaDesktop", {
  chooseFolder: () => ipcRenderer.invoke("raza:choose-folder"),
  searchFiles: (folder, query) => ipcRenderer.invoke("raza:search-files", folder, query),
  login: (email, password) => ipcRenderer.invoke("raza:auth-login", email, password),
  logout: () => ipcRenderer.invoke("raza:auth-logout"),
  askAI: (message) => ipcRenderer.invoke("raza:ai-chat", message)
});
