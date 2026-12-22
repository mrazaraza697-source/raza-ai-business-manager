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
const API_URL = "https://raza-ai-business-manager.vercel.app/api/router?handler=assistant";
const DEVICE_API_DEFAULT = "https://raza-ai-business-manager-git-fix-de-55bbba-raza-technologies-ai.vercel.app";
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
    '[void][RazaMouse]::SetCursorPos(' + action.x + ',' + action.y + ')',
    action.type === "mouse_click" ? '[RazaMouse]::mouse_event(0x0002,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [RazaMouse]::mouse_event(0x0004,0,0,0,[UIntPtr]::Zero)' : ''
  ].filter(Boolean).join("\\n");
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
    const preview = actions.map((item,index) => (index+1)+". "+(item.type==="type_text" ? "Type text: "+item.text : item.type==="press_key" ? "Keyboard key: "+item.key : item.type==="mouse_click" ? "Mouse click: "+item.x+", "+item.y : "Mouse move: "+item.x+", "+item.y)).join("\\n");
    const consent = await dialog.showMessageBox(mainWindow || undefined, {
      type:"warning", title:"RAZA TECH AI — Full desktop action approval",
      message:"Dashboard owner approval ke baad bhi Windows par har batch ki alag confirmation zaroori hai. Kya yeh actions active app mein chalayein?",
      detail:"Active app: "+active.process+"\\nWindow: "+active.title.slice(0,180)+"\\n\\n"+preview+"\\n\\nSirf listed actions chalengi. Emergency Stop: Ctrl + Shift + F12",
      buttons:["Allow once","Deny"], defaultId:1, cancelId:1, noLink:true
    });
    if(consent.response!==0) throw new Error("Windows user ne local action deny kar di.");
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
    const endpoint=new URL("/api/router?handler=device-control&action=complete",record.apiBaseUrl);
    const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json","x-raza-device-token":record.deviceToken},body:JSON.stringify({command_id:command.id,outcome,result,error:errorText})});
    if(!response.ok) console.error("Desktop action result rejected:",response.status);
  } catch(error){console.error("Desktop action result upload failed:",error?.message||"Unknown error");}
  finally{deviceCommandInFlight=false;}
}

