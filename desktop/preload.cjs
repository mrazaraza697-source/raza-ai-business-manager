const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("razaDesktop", {
  captureScreen: () => ipcRenderer.invoke("raza:screen-snapshot"),
  chooseFolder: () => ipcRenderer.invoke("raza:choose-folder"),
  searchFiles: (folder, query) => ipcRenderer.invoke("raza:search-files", folder, query),
  listFolderMetadata: (folder) => ipcRenderer.invoke("raza:list-folder-metadata", folder),
  login: (email, password) => ipcRenderer.invoke("raza:auth-login", email, password),
  logout: () => ipcRenderer.invoke("raza:auth-logout"),
  pairDevice: (code, deviceName, apiBaseUrl) => ipcRenderer.invoke("raza:device-pair", code, deviceName, apiBaseUrl),
  deviceStatus: () => ipcRenderer.invoke("raza:device-status"),
  deviceHeartbeat: () => ipcRenderer.invoke("raza:device-heartbeat"),\n  emergencyStop: () => ipcRenderer.invoke("raza:emergency-stop"),\n  emergencyResume: () => ipcRenderer.invoke("raza:emergency-resume"),\n  emergencyStatus: () => ipcRenderer.invoke("raza:emergency-status"),\n  onEmergencyStopChanged: (callback) => { ipcRenderer.on("raza:emergency-stop-changed", (_event, state) => callback(state)); },
  askAI: (message) => ipcRenderer.invoke("raza:ai-chat", message),
  loadWorkspace: () => ipcRenderer.invoke("raza:workspace-load"),
  saveNote: (title, body) => ipcRenderer.invoke("raza:note-save", title, body),
  deleteNote: (id) => ipcRenderer.invoke("raza:note-delete", id),
  addReminder: (title, dueAt) => ipcRenderer.invoke("raza:reminder-add", title, dueAt),
  updateReminder: (id, done) => ipcRenderer.invoke("raza:reminder-update", id, done),
  deleteReminder: (id) => ipcRenderer.invoke("raza:reminder-delete", id)
});
