const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("razaDesktop", {
  captureScreen: () => ipcRenderer.invoke("raza:screen-snapshot"),
  enableControl: () => ipcRenderer.invoke("raza:control-enable"),
  disableControl: () => ipcRenderer.invoke("raza:control-disable"),
  controlStatus: () => ipcRenderer.invoke("raza:control-status"),
  desktopAction: (action) => ipcRenderer.invoke("raza:desktop-action", action),
  onControlState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("raza:control-state", listener);
    return () => ipcRenderer.removeListener("raza:control-state", listener);
  },
  chooseFolder: () => ipcRenderer.invoke("raza:choose-folder"),
  searchFiles: (folder, query) => ipcRenderer.invoke("raza:search-files", folder, query),
  login: (email, password) => ipcRenderer.invoke("raza:auth-login", email, password),
  logout: () => ipcRenderer.invoke("raza:auth-logout"),
  askAI: (message) => ipcRenderer.invoke("raza:ai-chat", message),
  loadWorkspace: () => ipcRenderer.invoke("raza:workspace-load"),
  saveNote: (title, body) => ipcRenderer.invoke("raza:note-save", title, body),
  deleteNote: (id) => ipcRenderer.invoke("raza:note-delete", id),
  addReminder: (title, dueAt) => ipcRenderer.invoke("raza:reminder-add", title, dueAt),
  updateReminder: (id, done) => ipcRenderer.invoke("raza:reminder-update", id, done),
  deleteReminder: (id) => ipcRenderer.invoke("raza:reminder-delete", id)
});
