import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Notification, desktopCapturer, screen } from "electron";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SUPABASE_URL = "https://wdxqnoyjclplrgtudqfp.supabase.co";
const SUPABASE_KEY = "sb_publishable_fAsdWFapEKukwd9TA71kYA_oP1yrtAV";
const API_URL = "https://raza-ai-business-manager.vercel.app/api/router?handler=assistant";
let mainWindow;
let authSession = null;
let controlModeEnabled = false;
let controlAuditSequence = Date.now();

function isTrustedSender(event) {
  return event.sender === mainWindow?.webContents && event.senderFrame?.url?.startsWith("file://") === true;
}

function disableControlMode(reason = "Control mode stopped.") {
  controlModeEnabled = false;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("raza:control-state", { enabled: false, reason });
  }
  return { enabled: false, reason };
}

function validateControlNumber(value, max, fieldName) {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new Error(`${fieldName} must be between 0 and ${max}.`);
  }
  return value;
}

async function runPowerShellControl(script) {
  if (!controlModeEnabled) throw new Error("Pehle Control Mode enable karein.");
  const result = await execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { windowsHide: true, timeout: 5000, maxBuffer: 65536 }
  );
  if (!controlModeEnabled) throw new Error("Emergency stop active hai.");
  return result.stdout.trim();
}

async function readActiveWindowInfo() {
  if (process.platform !== "win32") return { title: "", process: "", pid: null, platform: process.platform };
  const script = [
    '$signature = @"',
    'using System;',
    'using System.Text;',
    'using System.Runtime.InteropServices;',
    'public static class RazaForegroundWindow {',
    '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
    '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);',
    '[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);',
    '}',
    '"@',
    'Add-Type -TypeDefinition $signature',
    '$handle = [RazaForegroundWindow]::GetForegroundWindow()',
    '$buffer = New-Object System.Text.StringBuilder 1024',
    '[void][RazaForegroundWindow]::GetWindowText($handle, $buffer, $buffer.Capacity)',
    '$processId = [uint32]0',
    '[void][RazaForegroundWindow]::GetWindowThreadProcessId($handle, [ref]$processId)',
    '$proc = Get-Process -Id $processId -ErrorAction SilentlyContinue',
    '$procName = ""',
    'if ($proc) { $procName = $proc.ProcessName }',
    '[pscustomobject]@{ title=$buffer.ToString(); process=$procName; pid=$processId } | ConvertTo-Json -Compress'
  ].join("\n");
  const result = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 5000, maxBuffer: 65536 });
  const info = JSON.parse(result.stdout.trim());
  return { title: String(info.title || "").slice(0, 500), process: String(info.process || "").slice(0, 120), pid: Number(info.pid) || null, platform: "win32" };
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

  ipcMain.handle("raza:ai-chat", async (event, messages) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    if (!authSession?.accessToken) throw new Error("Pehle RAZA AI account mein login karein.");
    if (!Array.isArray(messages) || !messages.length || messages.length > 20 || messages.some(item => !item || !["user","assistant"].includes(item.role) || typeof item.content !== "string" || !item.content.trim() || item.content.length > 12000)) throw new Error("Conversation message invalid hai.");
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
      body: JSON.stringify({ messages, message: messages[messages.length - 1].content, task: "desktop_chat" })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.text) throw new Error(data.error || "AI response nahi mil saka.");
    return data.text;
  });

  ipcMain.handle("raza:screen-snapshot", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    const activeWindow = await readActiveWindowInfo();
    const display = screen.getPrimaryDisplay();
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1600, height: 1000 }, fetchWindowIcons: false });
    const source = sources.find(item => item.display_id === String(display.id)) || sources[0];
    if (!source || source.thumbnail.isEmpty()) throw new Error("Screen snapshot capture nahi ho saka.");
    return { capturedAt: new Date().toISOString(), activeWindow, display: { id: display.id, width: display.size.width, height: display.size.height, scaleFactor: display.scaleFactor }, imageDataUrl: source.thumbnail.toDataURL() };
  });

  ipcMain.handle("raza:control-enable", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    controlModeEnabled = true;
    return { enabled: true, reason: "Control mode enabled. Emergency stop: F8." };
  });

  ipcMain.handle("raza:control-disable", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    return disableControlMode("Control mode manually stopped.");
  });

  ipcMain.handle("raza:control-status", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    return { enabled: controlModeEnabled, reason: controlModeEnabled ? "Control mode is enabled." : "Control mode is stopped." };
  });

  ipcMain.handle("raza:desktop-action", async (event, action) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    if (!controlModeEnabled) throw new Error("Pehle Control Mode enable karein.");
    if (process.platform !== "win32") throw new Error("Desktop control sirf Windows par available hai.");
    if (!action || typeof action !== "object") throw new Error("Desktop action invalid hai.");

    const display = screen.getPrimaryDisplay();
    const maxX = Math.max(0, display.size.width - 1);
    const maxY = Math.max(0, display.size.height - 1);
    let description = "";

    if (action.type === "click") {
      const x = validateControlNumber(action.x, maxX, "X coordinate");
      const y = validateControlNumber(action.y, maxY, "Y coordinate");
      const button = action.button === "right" ? "right" : action.button === "double" ? "double" : "left";
      description = `${button} click at (${x}, ${y})`;
      const mouseScript = [
        '$signature = @"',
        'using System;',
        'using System.Runtime.InteropServices;',
        'public static class RazaMouse {',
        '[DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);',
        '[DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);',
        '}',
        '"@',
        'Add-Type -TypeDefinition $signature',
        `[RazaMouse]::SetCursorPos(${x}, ${y})`,
        'Start-Sleep -Milliseconds 80',
        button === "right"
          ? '[RazaMouse]::mouse_event(0x0008,0,0,0,[UIntPtr]::Zero); [RazaMouse]::mouse_event(0x0010,0,0,0,[UIntPtr]::Zero)'
          : button === "double"
            ? '[RazaMouse]::mouse_event(0x0002,0,0,0,[UIntPtr]::Zero); [RazaMouse]::mouse_event(0x0004,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 70; [RazaMouse]::mouse_event(0x0002,0,0,0,[UIntPtr]::Zero); [RazaMouse]::mouse_event(0x0004,0,0,0,[UIntPtr]::Zero)'
            : '[RazaMouse]::mouse_event(0x0002,0,0,0,[UIntPtr]::Zero); [RazaMouse]::mouse_event(0x0004,0,0,0,[UIntPtr]::Zero)',
        'Write-Output "ok"'
      ].join("\n");
      await runPowerShellControl(mouseScript);
    } else if (action.type === "type") {
      if (typeof action.text !== "string" || !action.text.trim() || action.text.length > 4000) {
        throw new Error("Type text 1 se 4000 characters ke darmiyan hona chahiye.");
      }
      description = `Type ${action.text.length} characters`;
      clipboard.writeText(action.text);
      await runPowerShellControl('Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait("^v"); Write-Output "ok"');
    } else if (action.type === "scroll") {
      if (!Number.isInteger(action.delta) || Math.abs(action.delta) > 12000) {
        throw new Error("Scroll delta -12000 se 12000 ke darmiyan integer hona chahiye.");
      }
      description = `Scroll ${action.delta > 0 ? "up" : "down"} ${Math.abs(action.delta)} units`;
      const scrollScript = [
        '$signature = @"',
        'using System;',
        'using System.Runtime.InteropServices;',
        'public static class RazaScroll {',
        '[DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);',
        '}',
        '"@',
        'Add-Type -TypeDefinition $signature',
        `[RazaScroll]::mouse_event(0x0800,0,0,${action.delta},[UIntPtr]::Zero)`,
        'Write-Output "ok"'
      ].join("\n");
      await runPowerShellControl(scrollScript);
    } else {
      throw new Error("Unknown desktop action type.");
    }

    controlAuditSequence += 1;
    await appendControlAudit({
      id: controlAuditSequence,
      type: action.type,
      description,
      createdAt: new Date().toISOString(),
      verified: false
    });

    const verification = await capturePrimaryScreenSnapshot();
    await markLatestControlAuditVerified();
    await appendControlAudit({
      id: controlAuditSequence,
      type: "verification",
      description: `Post-action screenshot captured for ${description}`,
      createdAt: new Date().toISOString(),
      verified: true
    });
    return { ok: true, description, verification };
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


const workspaceFile = () => path.join(app.getPath("userData"), "workspace-data.json");
async function readWorkspace() {
  try {
    const data = JSON.parse(await readFile(workspaceFile(), "utf8"));
    return { notes: Array.isArray(data.notes) ? data.notes : [], reminders: Array.isArray(data.reminders) ? data.reminders : [], controlAudit: Array.isArray(data.controlAudit) ? data.controlAudit : [] };
  } catch { return { notes: [], reminders: [], controlAudit: [] }; }
}
async function writeWorkspace(data) {
  const dir = app.getPath("userData");
  await mkdir(dir, { recursive: true });
  await writeFile(workspaceFile(), JSON.stringify(data, null, 2), "utf8");
}
async function appendControlAudit(entry) {
  const data = await readWorkspace();
  data.controlAudit = [entry, ...(Array.isArray(data.controlAudit) ? data.controlAudit : [])].slice(0, 300);
  await writeWorkspace(data);
}
async function markLatestControlAuditVerified() {
  const data = await readWorkspace();
  const latest = data.controlAudit.find(item => item.type !== "verification" && item.id === controlAuditSequence);
  if (latest) latest.verified = true;
  await writeWorkspace(data);
}
async function capturePrimaryScreenSnapshot() {
  const activeWindow = await readActiveWindowInfo();
  const display = screen.getPrimaryDisplay();
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width: 1600, height: 1000 },
    fetchWindowIcons: false
  });
  const source = sources.find(item => item.display_id === String(display.id)) || sources[0];
  if (!source || source.thumbnail.isEmpty()) throw new Error("Post-action screen verification capture nahi ho saka.");
  return {
    capturedAt: new Date().toISOString(),
    activeWindow,
    display: { id: display.id, width: display.size.width, height: display.size.height, scaleFactor: display.scaleFactor },
    imageDataUrl: source.thumbnail.toDataURL()
  };
}
function cleanText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
async function registerWorkspaceHandlers() {
  ipcMain.handle("raza:workspace-load", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    return readWorkspace();
  });
  ipcMain.handle("raza:note-save", async (event, title, body) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    title = cleanText(title, 120); body = cleanText(body, 5000);
    if (!title || !body) throw new Error("Note ka title aur detail dono likhein.");
    const data = await readWorkspace();
    data.notes.unshift({ id: crypto.randomUUID(), title, body, createdAt: new Date().toISOString() });
    data.notes = data.notes.slice(0, 300);
    await writeWorkspace(data);
    return data.notes;
  });
  ipcMain.handle("raza:note-delete", async (event, id) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    const data = await readWorkspace();
    data.notes = data.notes.filter(note => note.id !== id);
    await writeWorkspace(data);
    return data.notes;
  });
  ipcMain.handle("raza:reminder-add", async (event, title, dueAt) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    title = cleanText(title, 160);
    const due = new Date(dueAt);
    if (!title || !Number.isFinite(due.getTime()) || due.getTime() <= Date.now()) throw new Error("Reminder ka title aur future date/time enter karein.");
    const data = await readWorkspace();
    data.reminders.unshift({ id: crypto.randomUUID(), title, dueAt: due.toISOString(), done: false, notified: false, createdAt: new Date().toISOString() });
    data.reminders = data.reminders.slice(0, 300);
    await writeWorkspace(data);
    return data.reminders;
  });
  ipcMain.handle("raza:reminder-update", async (event, id, done) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    const data = await readWorkspace();
    const reminder = data.reminders.find(item => item.id === id);
    if (reminder) reminder.done = Boolean(done);
    await writeWorkspace(data);
    return data.reminders;
  });
  ipcMain.handle("raza:reminder-delete", async (event, id) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    const data = await readWorkspace();
    data.reminders = data.reminders.filter(item => item.id !== id);
    await writeWorkspace(data);
    return data.reminders;
  });
}
async function checkDueReminders() {
  const data = await readWorkspace();
  let changed = false;
  for (const reminder of data.reminders) {
    if (!reminder.done && !reminder.notified && new Date(reminder.dueAt).getTime() <= Date.now()) {
      reminder.notified = true; changed = true;
      if (Notification.isSupported()) new Notification({ title: "RAZA TECH AI Reminder", body: reminder.title }).show();
    }
  }
  if (changed) await writeWorkspace(data);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100, height: 800, minWidth: 800, minHeight: 600,
    title: "RAZA TECH AI — Desktop",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  mainWindow.loadFile(path.join(__dirname, "index.html"));
}
app.whenReady().then(async () => {
  registerSafeHandlers();
  await registerWorkspaceHandlers();
  await checkDueReminders();
  setInterval(() => checkDueReminders().catch(() => {}), 30000);
  createWindow();
  globalShortcut.register("F8", () => disableControlMode("Emergency stop activated by F8."));
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("window-all-closed", () => { authSession = null; disableControlMode("Desktop app closed."); if (process.platform !== "darwin") app.quit(); });
