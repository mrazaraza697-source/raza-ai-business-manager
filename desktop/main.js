import { app, BrowserWindow, dialog, ipcMain } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readdir } from "node:fs/promises";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let mainWindow;

function isTrustedSender(event) {
  return event.senderFrame?.url?.startsWith("file://") === true;
}

function registerSafeHandlers() {
  ipcMain.handle("raza:choose-folder", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "Choose a folder to search",
      properties: ["openDirectory"]
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return result.filePaths[0];
  });

  ipcMain.handle("raza:search-files", async (event, folder, query) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    if (typeof folder !== "string" || typeof query !== "string") {
      throw new Error("Invalid search request.");
    }
    const cleanQuery = query.trim().toLowerCase();
    if (!cleanQuery) return [];
    const root = path.resolve(folder);
    const results = [];
    const maxResults = 500;
    const maxDepth = 5;
    const ignored = new Set(["node_modules", ".git", ".next", "dist", "build"]);

    async function walk(current, depth) {
      if (depth > maxDepth || results.length >= maxResults) return;
      let entries;
      try {
        entries = await readdir(current, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (results.length >= maxResults) break;
        if (entry.name.startsWith(".") || ignored.has(entry.name)) continue;
        const fullPath = path.join(current, entry.name);
        if (entry.name.toLowerCase().includes(cleanQuery)) {
          results.push({
            name: entry.name,
            path: fullPath,
            type: entry.isDirectory() ? "Folder" : "File"
          });
        }
        if (entry.isDirectory()) await walk(fullPath, depth + 1);
      }
    }

    await walk(root, 0);
    return results;
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 800,
    minHeight: 600,
    title: "RAZA TECH AI — Desktop",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.loadFile(path.join(__dirname, "index.html"));
}

app.whenReady().then(() => {
  registerSafeHandlers();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
