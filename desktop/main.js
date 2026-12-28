import { app, BrowserWindow, dialog, ipcMain, Notification, desktopCapturer, screen, safeStorage, globalShortcut } from "electron";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readdir, readFile, writeFile, mkdir, lstat } from "node:fs/promises";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SUPABASE_URL = "https://wdxqnoyjclplrgtudqfp.supabase.co";
const SUPABASE_KEY = "sb_publishable_fAsdWFapEKukwd9TA71kYA_oP1yrtAV";
const API_URL = "https://raza-ai-business-manager.vercel.app/api/router.js?handler=assistant";
const DEVICE_API_DEFAULT = "https://raza-ai-business-manager-i4cgf5xzr-raza-technologies-ai.vercel.app";
let mainWindow;
let authSession = null;

const deviceCredentialFile = () => path.join(app.getPath("userData"), "device-credential.bin");
const approvedFolderRoots = new Set();
let deviceCommandInFlight = false;
let emergencyStopActive = false;
const emergencyStopFile = () => path.join(app.getPath("userData"), "emergency-stop.json");
async function persistEmergencyStop(active) {
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(emergencyStopFile(), JSON.stringify({ active: Boolean(active), updatedAt: new Date().toISOString() }), "utf8");
}
async function loadEmergencyStop() {
  try { const saved = JSON.parse(await readFile(emergencyStopFile(), "utf8")); emergencyStopActive = saved.active === true; }
  catch { emergencyStopActive = false; }
}
function activateEmergencyStop() {
  emergencyStopActive = true;
  persistEmergencyStop(true).catch(error => console.error("Could not persist emergency stop:", error?.message || error));
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("raza:emergency-stop-changed", { active: true, at: new Date().toISOString() });
  console.warn("RAZA emergency stop activated. Future desktop actions are blocked until manually resumed.");
}

async function listApprovedFolderMetadata(folder) {
  if (typeof folder !== "string" || !folder.trim()) throw new Error("Pehle Choose folder se folder select karein.");
  const root = path.resolve(folder);
  if (!approvedFolderRoots.has(root)) throw new Error("Security check: folder ko is app session mein dobara Choose folder se select karein.");
  const rootInfo = await lstat(root);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error("Selected path ek safe folder nahi hai.");
  const entries = await readdir(root, { withFileTypes: true });
  const items = [];
  for (const entry of entries.slice(0, 100)) {
    if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
    const fullPath = path.join(root, entry.name);
    try {
      const info = await lstat(fullPath);
      if (info.isSymbolicLink()) continue;
      items.push({
        name: entry.name.slice(0, 255),
        type: info.isDirectory() ? "Folder" : info.isFile() ? "File" : "Other",
        sizeBytes: info.isFile() ? info.size : null,
        modifiedAt: info.mtime.toISOString()
      });
    } catch { /* Ignore entries that disappear or become inaccessible during listing. */ }
  }
  return { folderName: path.basename(root), count: items.length, truncated: entries.length > 100, items };
}


function validateDesktopActionPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || payload.target_process !== "any" || payload.local_confirmation_required !== true || payload.expires_in_seconds !== "60") throw new Error("Desktop control payload invalid hai.");
  if (!Array.isArray(payload.actions) || payload.actions.length < 1 || payload.actions.length > 10) throw new Error("Action count 1 se 10 ke darmiyan hona chahiye.");
  const bounds = screen.getPrimaryDisplay().size;
  for (const action of payload.actions) {
    if (!action || typeof action !== "object" || Array.isArray(action)) throw new Error("Action item invalid hai.");
    if (action.type === "type_text") {
      if (typeof action.text !== "string" || !action.text.length || action.text.length > 200 || /[\\r\\n\\u0000-\\u001f]/.test(action.text)) throw new Error("Text action invalid hai.");
    } else if (action.type === "press_key") {
      if (!["ENTER","TAB","ESC","ARROW_UP","ARROW_DOWN","ARROW_LEFT","ARROW_RIGHT","BACKSPACE","DELETE","HOME","END","PAGE_UP","PAGE_DOWN"].includes(action.key)) throw new Error("Key action allowed nahi.");
    } else if (action.type === "mouse_click" || action.type === "mouse_move") {
      if (!Number.isInteger(action.x) || !Number.isInteger(action.y) || action.x < 0 || action.y < 0 || action.x >= bounds.width || action.y >= bounds.height) throw new Error("Mouse coordinates primary screen ke andar honi chahiye.");
    } else throw new Error("Unsupported desktop action.");
  }
  return payload.actions;
}
function escapeSendKeys(value) {
  return value.replace(/[+^%~(){}[\\]]/g, character => {
    if (character === "{") return "{{}";
    if (character === "}") return "{}}";
    return "{" + character + "}";
  });
}
async function sendDesktopAction(action, expectedWindow) {
  if (emergencyStopActive) throw new Error("Emergency Stop active hai.");
  const active = await readActiveWindowInfo();
  if (!active.pid || active.pid !== expectedWindow.pid || active.title !== expectedWindow.title) throw new Error("Active window change ho gayi. Action rok di gayi.");
  if (action.type === "type_text" || action.type === "press_key") {
    const keys = { ENTER:"{ENTER}", TAB:"{TAB}", ESC:"{ESC}", ARROW_UP:"{UP}", ARROW_DOWN:"{DOWN}", ARROW_LEFT:"{LEFT}", ARROW_RIGHT:"{RIGHT}", BACKSPACE:"{BACKSPACE}", DELETE:"{DELETE}", HOME:"{HOME}", END:"{END}", PAGE_UP:"{PGUP}", PAGE_DOWN:"{PGDN}" };
    const send = action.type === "type_text" ? escapeSendKeys(action.text) : keys[action.key];
    const encoded = Buffer.from(send, "utf8").toString("base64");
    const script = "$bytes=[Convert]::FromBase64String('" + encoded + "');$value=[Text.Encoding]::UTF8.GetString($bytes);Add-Type -AssemblyName System.Windows.Forms;[System.Windows.Forms.SendKeys]::SendWait($value)";
    await execFileAsync("powershell.exe", ["-NoProfile","-NonInteractive","-Command",script], { windowsHide:true, timeout:5000, maxBuffer:65536 });
    return;
  }
  const script = [
    '$sig = @"',
    'using System; using System.Runtime.InteropServices;',
    'public static class RazaMouse { [DllImport("user32.dll")] public static extern bool SetCursorPos(int X,int Y); [DllImport("user32.dll")] public static extern void mouse_event(uint flags,uint dx,uint dy,uint data,UIntPtr extra); }',
    '"@',
    'Add-Type -TypeDefinition $sig',
    '[void][RazaMouse]::SetCursorPos(' + Math.round(action.x * screen.getPrimaryDisplay().scaleFactor) + ',' + Math.round(action.y * screen.getPrimaryDisplay().scaleFactor) + ')',
    action.type === "mouse_click" ? '[RazaMouse]::mouse_event(0x0002,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [RazaMouse]::mouse_event(0x0004,0,0,0,[UIntPtr]::Zero)' : ''
  ].filter(Boolean).join("\n");
  await execFileAsync("powershell.exe", ["-NoProfile","-NonInteractive","-Command",script], { windowsHide:true, timeout:5000, maxBuffer:65536 });
}

async function executeConfirmedDesktopAction(record, command) {
  if (deviceCommandInFlight) return;
  deviceCommandInFlight = true;
  const claimedAt = Date.now();
  let outcome = "failed", result = null, errorText = "";
  try {
    if (emergencyStopActive) throw new Error("Emergency Stop active hai. Action blocked.");
    if (Date.now() > Date.parse(command.expires_at || "") || Date.now() - claimedAt > 60_000) throw new Error("Desktop action ki validity expire ho gayi.");
    const actions = validateDesktopActionPayload(command.payload);
    const active = await readActiveWindowInfo();
    if (!active.pid || !active.title) throw new Error("Koi active desktop window identify nahi hui.");
    const preview = actions.map((item,index) => (index+1)+". "+(item.type==="type_text" ? "Type text: "+item.text : item.type==="press_key" ? "Keyboard key: "+item.key : item.type==="mouse_click" ? "Mouse click: "+item.x+", "+item.y : "Mouse move: "+item.x+", "+item.y)).join("\n");
    const consent = await dialog.showMessageBox(mainWindow || undefined, {
      type:"warning", title:"RAZA TECH AI — Full desktop action approval",
      message:"Dashboard owner approval ke baad bhi Windows par har batch ki alag confirmation zaroori hai. Kya yeh actions active app mein chalayein?",
      detail:"Active app: "+active.process+"\nWindow: "+active.title.slice(0,180)+"\n\n"+preview+"\n\nSirf listed actions chalengi. Emergency Stop: Ctrl + Shift + F12",
      buttons:["Allow once","Deny"], defaultId:1, cancelId:1, noLink:true
    });
    if(consent.response!==0) throw new Error("Windows user ne local action deny kar di.");
    await focusApprovedWindow(active.hwnd);
    const focused = await readActiveWindowInfo();
    if (focused.pid !== active.pid || focused.title !== active.title) throw new Error("Approved app dobara foreground mein nahi aa saki. Action cancel kar di.");
    let completed=0;
    for(const action of actions){
      if(Date.now()-claimedAt>60_000) throw new Error("60-second action window expire ho gayi.");
      if(emergencyStopActive) throw new Error("Emergency Stop activate ho gaya. Baqi actions cancel.");
      await sendDesktopAction(action,active);
      completed++;
    }
    outcome="completed";
    result={targetProcess:"any",activeProcess:active.process,activeWindow:active.title.slice(0,180),actionsCompleted:completed,summary:"Locally confirmed keyboard/mouse actions complete huay."};
  } catch(error){ errorText=String(error?.message||"Desktop action failed.").slice(0,500); }
  try {
    const endpoint = new URL("/api/router?handler=device-control&action=complete",record.apiBaseUrl);
    const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json","x-raza-device-token":record.deviceToken},body:JSON.stringify({command_id:command.id,outcome,result,error:errorText})});
    if(!response.ok) console.error("Desktop action result rejected:",response.status);
  } catch(error){console.error("Desktop action result upload failed:",error?.message||"Unknown error");}
  finally{deviceCommandInFlight=false;}
}

async function processDeviceCommand(record, command) {
  if (deviceCommandInFlight) return;
  deviceCommandInFlight = true;
  let outcome = "failed", result = null, errorText = "";
  try {
    if (emergencyStopActive) throw new Error("Emergency Stop active hai. Dashboard/device actions blocked hain.");
    if (command?.type === "desktop_action") {
      deviceCommandInFlight = false;
      await executeConfirmedDesktopAction(record, command);
      return;
    }
    if (command?.type !== "list_folder_metadata") throw new Error("Unsupported device command.");
    const roots = Array.from(approvedFolderRoots);
    if (!roots.length) throw new Error("No folder is approved in this app session. Open File Search and choose a folder first.");
    let selectedRoot = roots[0];
    const buttons = roots.map((_, index) => "Use folder " + (index + 1));
    buttons.push("Deny");
    const folderLines = roots.map((root, index) => (index + 1) + ". " + root).join("\n");
    const prompt = await dialog.showMessageBox(mainWindow || undefined, {
      type: "question",
      title: "RAZA TECH AI — Local permission required",
      message: "Dashboard owner ne read-only folder metadata request bheji hai. Kya is folder ki names, type, size aur modified dates share karni hain?",
      detail: folderLines + "\n\nFile contents share nahi honge. Yeh permission sirf is request ke liye hai.",
      buttons,
      defaultId: buttons.length - 1,
      cancelId: buttons.length - 1,
      noLink: true
    });
    if (prompt.response >= roots.length) throw new Error("Local user denied the metadata request.");
    selectedRoot = roots[prompt.response];
    result = await listApprovedFolderMetadata(selectedRoot);
    outcome = "completed";
  } catch (error) {
    errorText = String(error?.message || "Metadata request failed.").slice(0, 500);
  }
  try {
    const endpoint = new URL("/api/router?handler=device-control&action=complete", record.apiBaseUrl);
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-raza-device-token": record.deviceToken },
      body: JSON.stringify({ command_id: command.id, outcome, result, error: errorText })
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      console.error("Device command result was not accepted:", response.status, data.error || "");
    }
  } catch (error) {
    console.error("Device command result upload failed:", error?.message || "Unknown error");
  } finally {
    deviceCommandInFlight = false;
  }
}

function validateDeviceApiBase(value) {
  const url = new URL(String(value || DEVICE_API_DEFAULT).trim());
  const host = url.hostname.toLowerCase();
  const allowed = host === "raza-ai-business-manager.vercel.app" ||
    (host.startsWith("raza-ai-business-manager-") && host.endsWith("-raza-technologies-ai.vercel.app"));
  if (url.protocol !== "https:" || !allowed || url.username || url.password) throw new Error("Sirf RAZA AI ka verified HTTPS Vercel domain use karein.");
  return url.origin;
}
async function saveDeviceCredential(record) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows secure credential storage available nahi hai.");
  const encrypted = safeStorage.encryptString(JSON.stringify(record)).toString("base64");
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(deviceCredentialFile(), encrypted, { encoding: "utf8", mode: 0o600 });
}
async function readDeviceCredential() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const encoded = await readFile(deviceCredentialFile(), "utf8");
    return JSON.parse(safeStorage.decryptString(Buffer.from(encoded, "base64")));
  } catch { return null; }
}
async function heartbeatPairedDevice() {
  const record = await readDeviceCredential();
  if (!record?.deviceToken || !record?.deviceId || !record?.apiBaseUrl) return { paired: false };

  const apiBaseUrl = validateDeviceApiBase(record.apiBaseUrl);
  if (record.apiBaseUrl !== apiBaseUrl) {
    record.apiBaseUrl = apiBaseUrl;
    await saveDeviceCredential(record);
  }

  const candidates = [...new Set([apiBaseUrl, "https://raza-ai-business-manager.vercel.app"])];
  let response = null;
  let data = {};
  let lastNetworkError = "";
  let successfulApiBaseUrl = apiBaseUrl;
  for (const candidate of candidates) {
    const endpoint = new URL("/api/router?handler=device-control&action=heartbeat", candidate);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-raza-device-token": record.deviceToken },
        body: JSON.stringify({ agent_version: app.getVersion() }),
        signal: controller.signal
      });
      data = await response.json().catch(() => ({}));
      successfulApiBaseUrl = candidate;
      break;
    } catch (error) {
      lastNetworkError = String(error?.cause?.code || error?.name || error?.message || "Network request failed");
    } finally {
      clearTimeout(timeout);
    }
  }
  if (!response) {
    return {
      paired: true,
      online: false,
      revoked: false,
      deviceId: record.deviceId,
      apiBaseUrl,
      message: `Server tak network connection nahi hua (${lastNetworkError}). Internet/DNS/VPN check karein; Preview URL ab available nahi ho sakta.`
    };
  }
  if (successfulApiBaseUrl !== record.apiBaseUrl) {
    record.apiBaseUrl = successfulApiBaseUrl;
    await saveDeviceCredential(record);
  }
  if (!response.ok) return { paired: true, online: false, revoked: response.status === 401, deviceId: record.deviceId, apiBaseUrl, message: data.error || "Heartbeat failed." };
  if (Array.isArray(data.commands) && data.commands.length) {
    for (const command of data.commands.slice(0, 1)) await processDeviceCommand(record, command);
  }
  return { paired: true, online: true, deviceId: data.device_id, apiBaseUrl, capabilities: data.capabilities || [], pendingCommands: Array.isArray(data.commands) ? data.commands.length : 0 };
}

function isTrustedSender(event) {
  return event.sender === mainWindow?.webContents && event.senderFrame?.url?.startsWith("file://") === true;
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
    '[pscustomobject]@{ title=$buffer.ToString(); process=$procName; pid=$processId; hwnd=$handle.ToInt64() } | ConvertTo-Json -Compress'
  ].join("\n");
  const result = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 5000, maxBuffer: 65536 });
  const info = JSON.parse(result.stdout.trim());
  return { title: String(info.title || "").slice(0, 500), process: String(info.process || "").slice(0, 120), pid: Number(info.pid) || null, hwnd: Number(info.hwnd) || null, platform: "win32" };
}

async function focusApprovedWindow(hwnd) {
  if (!Number.isSafeInteger(hwnd) || hwnd <= 0) throw new Error("Approved target window handle invalid hai.");
  const script = [
    '$sig = @"',
    'using System; using System.Runtime.InteropServices;',
    'public static class RazaFocus { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd); }',
    '"@',
    'Add-Type -TypeDefinition $sig',
    '[void][RazaFocus]::SetForegroundWindow([IntPtr]::new([Int64]' + hwnd + '))'
  ].join("\\n");
  await execFileAsync("powershell.exe", ["-NoProfile","-NonInteractive","-Command",script], { windowsHide:true, timeout:5000, maxBuffer:65536 });
}
function registerSafeHandlers() {
  ipcMain.handle("raza:emergency-stop", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    activateEmergencyStop();
    return { active: true };
  });
  ipcMain.handle("raza:emergency-resume", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    if (deviceCommandInFlight) throw new Error("Pehle running action sequence stop/finish hone dein.");
    emergencyStopActive = false;
    await persistEmergencyStop(false);
    return { active: false };
  });
  ipcMain.handle("raza:emergency-status", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    return { active: emergencyStopActive };
  });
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
  ipcMain.handle("raza:device-pair", async (event, code, deviceName, apiBaseUrl) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    const pairingCode = typeof code === "string" ? code.trim() : "";
    const name = typeof deviceName === "string" ? deviceName.trim().slice(0, 100) : "";
    if (!/^[A-Za-z0-9_-]{24,100}$/.test(pairingCode) || !name) throw new Error("Input check failed: Dashboard ka valid pairing code aur device name enter karein.");

    let stage = "URL validation";
    let base;
    try {
      base = validateDeviceApiBase(apiBaseUrl);
    } catch (error) {
      throw new Error(`Pairing stopped at ${stage}: ${error?.message || String(error)}`);
    }

    const endpoint = new URL("/api/router?handler=device-control&action=pair-exchange", base);
    stage = "checking server pairing route";
    let routeProbe;
    try {
      routeProbe = await fetch(endpoint, { method: "GET", headers: { "Accept": "application/json" } });
    } catch (error) {
      throw new Error(`Pairing server check failed (${new URL(base).host}): ${error?.message || String(error)}`);
    }
    if (routeProbe.status === 404) {
      throw new Error(`This Vercel deployment does not contain the device-pairing API (${new URL(base).host}). Dashboard production URL is not ready for desktop pairing. Use the RAZA preview server URL shown in Connect Dashboard, then generate a fresh one-time code.`);
    }
    stage = "sending request";
    let response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: pairingCode, device_name: name, agent_version: app.getVersion() })
      });
    } catch (error) {
      throw new Error(`Pairing failed at ${stage} (${new URL(base).host}): ${error?.message || String(error)}`);
    }

    stage = "reading server response";
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; }
    catch { data = { error: raw.slice(0, 240) || "Server returned an empty response." }; }

    const serverError = data?.error;
    const errorText = typeof serverError === "string"
      ? serverError
      : serverError && typeof serverError === "object"
        ? String(serverError.message || serverError.details || serverError.hint || JSON.stringify(serverError))
        : "";
    if (!response.ok || !data?.device_token || !data?.device_id) {
      const reason = errorText || (response.ok ? "Server response did not include device credentials." : "No error message returned.");
      throw new Error(`Pairing API failed at ${stage}: HTTP ${response.status} from ${new URL(base).host}. ${reason.slice(0, 300)}`);
    }

    stage = "saving secure Windows credential";
    try {
      await saveDeviceCredential({ deviceId: data.device_id, deviceToken: data.device_token, apiBaseUrl: base, deviceName: name, pairedAt: new Date().toISOString() });
    } catch (error) {
      throw new Error(`Pairing reached the server, but ${stage} failed: ${error?.message || String(error)}`);
    }
    return { paired: true, deviceId: data.device_id, deviceName: name, capabilities: data.capabilities || [] };
  });

  ipcMain.handle("raza:device-status", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    const record = await readDeviceCredential();
    if (!record?.deviceToken) return { paired: false };
    const status = await heartbeatPairedDevice();
    return { ...status, deviceName: record.deviceName || "Windows PC", pairedAt: record.pairedAt };
  });

  ipcMain.handle("raza:device-heartbeat", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    return heartbeatPairedDevice();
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

  ipcMain.handle("raza:choose-folder", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    const result = await dialog.showOpenDialog(mainWindow, { title: "Choose a folder to search", properties: ["openDirectory"] });
    if (result.canceled || !result.filePaths[0]) return null;
    const selected = path.resolve(result.filePaths[0]);
    approvedFolderRoots.add(selected);
    return selected;
  });

  ipcMain.handle("raza:list-folder-metadata", async (event, folder) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted request.");
    return listApprovedFolderMetadata(folder);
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
    return { notes: Array.isArray(data.notes) ? data.notes : [], reminders: Array.isArray(data.reminders) ? data.reminders : [] };
  } catch { return { notes: [], reminders: [] }; }
}
async function writeWorkspace(data) {
  const dir = app.getPath("userData");
  await mkdir(dir, { recursive: true });
  await writeFile(workspaceFile(), JSON.stringify(data, null, 2), "utf8");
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
    if (!title) throw new Error("Reminder ka title enter karein.");
    const dueTimestamp = typeof dueAt === "number" ? dueAt : Date.parse(String(dueAt || ""));
    if (!Number.isFinite(dueTimestamp)) throw new Error("Reminder ki date aur time valid nahi.");
    if (dueTimestamp <= Date.now()) throw new Error("Reminder ka waqt future mein hona chahiye. Current date/time ke baad ka waqt select karein.");
    const due = new Date(dueTimestamp);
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
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    const localAppUrl = pathToFileURL(path.join(__dirname, "index.html")).href;
    if (targetUrl !== localAppUrl) event.preventDefault();
  });
  mainWindow.loadFile(path.join(__dirname, "index.html"));
}
app.whenReady().then(async () => { registerSafeHandlers(); await loadEmergencyStop(); globalShortcut.register("CommandOrControl+Shift+F12", activateEmergencyStop); await registerWorkspaceHandlers(); await checkDueReminders(); setInterval(() => checkDueReminders().catch(() => {}), 30000); setInterval(() => heartbeatPairedDevice().catch(() => {}), 60000); createWindow(); heartbeatPairedDevice().catch(() => {}); app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); }); });
app.on("will-quit", () => { globalShortcut.unregisterAll(); });
app.on("window-all-closed", () => { authSession = null; if (process.platform !== "darwin") app.quit(); });
