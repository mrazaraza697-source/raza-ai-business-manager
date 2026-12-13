import { app, BrowserWindow, dialog, ipcMain } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readdir } from "node:fs/promises";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SUPABASE_URL = "https://wdxqnoyjclplrgtudqfp.supabase.co";
const SUPABASE_KEY = "sb_publishable_fAsdWFapEKukwd9TA71kYA_oP1yrtAV";
const API_URL = "https://raza-ai-business-manager.vercel.app/api/router.js?handler=assistant";
let mainWindow;
let authSession = null;

function isTrustedSender(event) {
  return event.senderFrame?.url?.startsWith("file://") === true;
}

function registerSafeHandlers() {
  ipcMain.handle("raza:auth-login", async (event, email, password) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      throw new Error("Email aur password enter karein.");
    }
    const response = await fetch(SUPABASE_URL + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
      body: JSON.stringify({ email: email.trim(), password })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
      throw new Error(data.msg || data.message || data.error_description || "Login failed. Email/password check karein.");
    }
    authSession = { accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000, user: data.user };
    return { email: data.user?.email || email.trim() };
  });

  ipcMain.handle("raza:auth-logout", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    authSession = null;
    return true;
  });

  ipcMain.handle("raza:ai-chat", async (event, message) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    if (!authSession?.accessToken) throw new Error("Pehle RAZA AI account mein login karein.");
    if (typeof message !== "string" || !message.trim() || message.length > 12000) throw new Error("Message 1 se 12000 characters ka hona chahiye.");
    if (Date.now() > authSession.expiresAt - 30000) {
      const refresh = await fetch(SUPABASE_URL + "/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
        body: JSON.stringify({ refresh_token: authSession.refreshToken })
      });
      const refreshed = await refresh.json().catch(() => ({}));
      if (!refresh.ok || !refreshed.access_token) {
        authSession = null;
        throw new Error("Session expire ho gaya. Dobara login karein.");
      }
      authSession = { accessToken: refreshed.access_token, refreshToken: refreshed.refresh_token, expiresAt: Date.now() + Number(refreshed.expires_in || 3600) * 1000, user: refreshed.user };
    }
    const response = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + authSession.accessToken },
      body: JSON.stringify({ message, task: "desktop_chat" })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.text) throw new Error(data.error || "AI response nahi mil saka.");
    return data.text;
  });

  ipcMain.handle("raza:choose-folder", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    const result = await dialog.showOpenDialog(mainWindow, { title: "Choose a folder to search", properties: ["openDirectory"] });
    if (result.canceled || !result.filePaths[0]) return null;
    return result.filePaths[0];
  });

  ipcMain.handle("raza:search-files", async (event, folder, query) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    if (typeof folder !== "string" || typeof query !== "string") throw new Error("Invalid search request.");
    const cleanQuery = query.trim().toLowerCase();
    if (!cleanQuery) return [];
    const root = path.resolve(folder), results = [], maxResults = 500, maxDepth = 5;
    const ignored = new Set(["node_modules", ".git", ".next", "dist", "build"]);
    async function walk(current, depth) {
      if (depth > maxDepth || results.length >= maxResults) return;
      let entries;
      try { entries = await readdir(current, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        if (results.length >= maxResults) break;
        if (entry.name.startsWith(".") || ignored.has(entry.name)) continue;
        const fullPath = path.join(current, entry.name);
        if (entry.name.toLowerCase().includes(cleanQuery)) results.push({ name: entry.name, path: fullPath, type: entry.isDirectory() ? "Folder" : "File" });
        if (entry.isDirectory()) await walk(fullPath, depth + 1);
      }
    }
    await walk(root, 0);
    return results;
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100, height: 800, minWidth: 800, minHeight: 600,
    title: "RAZA TECH AI — Desktop",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  mainWindow.loadFile(path.join(__dirname, "index.html"));
}
app.whenReady().then(() => { registerSafeHandlers(); createWindow(); app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); }); });
app.on("window-all-closed", () => { authSession = null; if (process.platform !== "darwin") app.quit(); });
