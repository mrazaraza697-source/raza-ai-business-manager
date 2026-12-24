const $ = (id) => document.getElementById(id);
let selectedFolder = null, loggedIn = false, voiceReplies = true, voiceListening = false, conversation = [];
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
const PREFERRED_SPEECH_LANG = "ur-PK";
let selectedSpeechVoice = null;
let speechVoiceStatus = "Voice engine is loading.";
function loadStableSpeechVoice() {
  if (!("speechSynthesis" in window)) { speechVoiceStatus = "Speech output is unavailable on this PC."; return; }
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) { speechVoiceStatus = "Windows speech voices are still loading."; return; }
  const savedName = localStorage.getItem("razaSpeechVoiceName");
  const savedVoice = savedName ? voices.find(v => v.name === savedName) : null;
  const urduVoices = voices.filter(v => /^ur(-|_)/i.test(v.lang)).sort((a,b) => a.name.localeCompare(b.name));
  const englishVoices = voices.filter(v => /^en-GB$/i.test(v.lang)).sort((a,b) => a.name.localeCompare(b.name));
  selectedSpeechVoice = savedVoice || urduVoices[0] || englishVoices[0] || voices.slice().sort((a,b) => a.name.localeCompare(b.name))[0];
  if (selectedSpeechVoice) {
    localStorage.setItem("razaSpeechVoiceName", selectedSpeechVoice.name);
    speechVoiceStatus = /^ur(-|_)/i.test(selectedSpeechVoice.lang)
      ? "Fixed Urdu voice: " + selectedSpeechVoice.name
      : "Fixed voice: " + selectedSpeechVoice.name + " (" + selectedSpeechVoice.lang + "). Urdu voice is not installed; add an Urdu Windows speech voice for natural Urdu.";
  }
}
if ("speechSynthesis" in window) {
  loadStableSpeechVoice();
  window.speechSynthesis.addEventListener?.("voiceschanged", loadStableSpeechVoice);
}
function speakReply(text) {
  if (!voiceReplies || !("speechSynthesis" in window)) return;
  loadStableSpeechVoice();
  if (!selectedSpeechVoice) { $("chatStatus").textContent = speechVoiceStatus; return; }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = selectedSpeechVoice;
  utterance.lang = selectedSpeechVoice.lang || PREFERRED_SPEECH_LANG;
  utterance.rate = 0.94;
  utterance.pitch = 1;
  utterance.onstart = () => { $("chatStatus").textContent = speechVoiceStatus; };
  utterance.onerror = () => { $("chatStatus").textContent = "Voice playback failed. " + speechVoiceStatus; };
  window.speechSynthesis.speak(utterance);
}
document.querySelectorAll("[data-tab]").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll("section").forEach(section => section.classList.toggle("active", section.id === button.dataset.tab));
}));
function addBubble(text, who) { const item=document.createElement("div"); item.className="bubble "+who; item.textContent=text; $("chatLog").append(item); $("chatLog").scrollTop=$("chatLog").scrollHeight; }
$("login").addEventListener("click", async () => {
  const email=$("email").value.trim(), password=$("password").value;
  if(!email || !password){$("chatStatus").textContent="Email aur password enter karein.";return;}
  $("login").disabled=true;$("chatStatus").textContent="Secure login ho raha hai...";
  try { const result=await window.razaDesktop.login(email,password); loggedIn=true; $("loginPanel").hidden=true;$("chatPanel").hidden=false;$("account").textContent="Logged in: "+result.email;$("chatStatus").textContent="Login successful. RAZA TECH AI ready hai.";addBubble("Assalam-o-alaikum! Main RAZA TECH AI hoon. Aap kya kaam karwana chahte hain?","ai"); }
  catch(error){$("chatStatus").textContent=error.message||"Login failed.";}
  finally{$("login").disabled=false;}
});
$("logout").addEventListener("click",async()=>{await window.razaDesktop.logout();loggedIn=false;$("loginPanel").hidden=false;$("chatPanel").hidden=true;$("password").value="";$("chatStatus").textContent="Logged out.";$("chatLog").replaceChildren();});
async function sendMessage(){const message=$("message").value.trim();if(!message||!loggedIn)return; $("message").value="";addBubble(message,"user");$("send").disabled=true;$("chatStatus").textContent="RAZA TECH AI jawab tayyar kar raha hai...";
try{conversation.push({role:"user",content:message}); conversation=conversation.slice(-20); const answer=await window.razaDesktop.askAI(conversation);conversation.push({role:"assistant",content:answer});conversation=conversation.slice(-20);addBubble(answer,"ai");speakReply(answer);$("chatStatus").textContent="Ready.";}catch(error){$("chatStatus").textContent=error.message||"AI request failed.";addBubble("Error: "+$("chatStatus").textContent,"ai");}finally{$("send").disabled=false;}}
$("send").addEventListener("click",sendMessage);$("message").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendMessage();}});
$("voiceToggle").addEventListener("click",()=>{voiceReplies=!voiceReplies;$("voiceToggle").textContent="Voice replies: "+(voiceReplies?"ON":"OFF");if(!voiceReplies&&"speechSynthesis" in window)speechSynthesis.cancel();});
$("clearChat").addEventListener("click",()=>{conversation=[];$("chatLog").replaceChildren();if("speechSynthesis" in window)speechSynthesis.cancel();addBubble("Nayi conversation shuru. Bataiye, kya kaam karna hai?","ai");});
if(SpeechRecognition){
  recognition=new SpeechRecognition();
  recognition.lang=PREFERRED_SPEECH_LANG;
  recognition.continuous=false;
  recognition.interimResults=false;
  const localRecognitionSupported = "processLocally" in recognition &&
    typeof SpeechRecognition.available === "function" &&
    typeof SpeechRecognition.install === "function";
  if (localRecognitionSupported) recognition.processLocally = true;
  else {
    $("mic").disabled=true;
    $("mic").textContent="Offline voice unavailable";
    $("chatStatus").textContent="Is Electron build mein on-device speech model support nahi hai. Network-based voice fallback disabled hai; filhaal type karein.";
  }
  recognition.onresult=e=>{
    $("message").value=( $("message").value+" "+e.results[e.results.length-1][0].transcript).trim();
    sendMessage();
  };
  recognition.onerror=e=>{
    const messages={
      network:"Offline Urdu speech model available nahi mila ya microphone recognition start nahi hui. Internet-based fallback disabled hai.",
      "language-not-supported":"Urdu (ur-PK) ka offline speech model is PC par available nahi hai.",
      "service-not-allowed":"Windows/Electron ne offline speech service allow nahi ki."
    };
    $("chatStatus").textContent=messages[e.error] || "Offline voice recognition error: "+e.error;
    voiceListening=false;
    $("mic").textContent="🎙 Start speaking";
  };
  recognition.onend=()=>{
    voiceListening=false;
    $("mic").textContent="🎙 Start speaking";
  };
  if(localRecognitionSupported) $("mic").addEventListener("click",async()=>{
    if(voiceListening){recognition.stop();return;}
    try{
      $("mic").disabled=true;
      $("chatStatus").textContent="Urdu offline speech model check ho raha hai...";
      let availability=await SpeechRecognition.available({langs:[PREFERRED_SPEECH_LANG],processLocally:true});
      if(availability==="downloadable" || availability==="downloading"){
        $("chatStatus").textContent="Urdu offline model download/install ho raha hai. Is ke liye pehli dafa internet zaroori ho sakta hai...";
        const installed=await SpeechRecognition.install({langs:[PREFERRED_SPEECH_LANG],processLocally:true});
        if(!installed) throw new Error("Urdu offline model install nahi ho saka.");
        availability=await SpeechRecognition.available({langs:[PREFERRED_SPEECH_LANG],processLocally:true});
      }
      if(availability!=="available") throw new Error("Urdu (ur-PK) offline model is PC/Electron par available nahi hai: "+availability);
      recognition.start();
      voiceListening=true;
      $("mic").textContent="Stop listening";
      $("chatStatus").textContent="Offline Urdu voice sun raha hoon...";
    }catch(error){
      $("chatStatus").textContent=error.message||"Offline microphone start nahi hua.";
    }finally{
      $("mic").disabled=false;
    }
  });
}else{
  $("mic").disabled=true;
  $("mic").textContent="Offline voice unavailable";
  $("chatStatus").textContent="Is Electron runtime mein speech recognition available nahi. Filhaal type karein.";
}
$("choose").addEventListener("click",async()=>{try{const folder=await window.razaDesktop.chooseFolder();if(!folder)return;selectedFolder=folder;$("listMetadata").disabled=false;$("folder").textContent=folder;$("status").textContent="Folder selected. You can search names or list read-only metadata.";$("results").replaceChildren();}catch(error){$("status").textContent=error.message;}});
async function runSearch(){if(!selectedFolder){$("status").textContent="Please choose a folder first.";return;}const query=$("query").value.trim();if(!query){$("status").textContent="Enter a file or folder name.";return;}$("search").disabled=true;$("status").textContent="Searching...";$("results").replaceChildren();try{const results=await window.razaDesktop.searchFiles(selectedFolder,query);for(const item of results){const li=document.createElement("li"),title=document.createElement("strong"),loc=document.createElement("span");title.textContent=item.type+": "+item.name;loc.textContent=item.path;li.append(title,loc);$("results").append(li);} $("status").textContent=results.length?results.length+" result(s) found.":"No matching names found.";}catch(error){$("status").textContent=error.message;}finally{$("search").disabled=false;}}
$("search").addEventListener("click",runSearch);$("query").addEventListener("keydown",e=>{if(e.key==="Enter")runSearch();});
$("listMetadata").addEventListener("click",async()=>{
  if(!selectedFolder){$("status").textContent="Pehle Choose folder dabayein.";return;}
  $("listMetadata").disabled=true;$("status").textContent="Read-only metadata list ho rahi hai...";$("results").replaceChildren();
  try{
    const result=await window.razaDesktop.listFolderMetadata(selectedFolder);
    for(const item of result.items){
      const li=document.createElement("li"),title=document.createElement("strong"),detail=document.createElement("span");
      title.textContent=item.type+": "+item.name;
      const size=item.sizeBytes===null?"": " · "+item.sizeBytes.toLocaleString()+" bytes";
      detail.textContent="Modified: "+new Date(item.modifiedAt).toLocaleString()+size;
      li.append(title,detail);$("results").append(li);
    }
    $("status").textContent=result.count+" item(s) listed in "+result.folderName+". "+(result.truncated?"First 100 items shown.":"Names, type, size and modified date only; file contents were not read.");
  }catch(error){$("status").textContent=error.message||"Metadata listing failed.";}
  finally{$("listMetadata").disabled=false;}
});


function makeEntry(title, detail, actions = []) {
  const box = document.createElement("div"); box.className = "entry";
  const heading = document.createElement("strong"); heading.textContent = title; box.append(heading);
  if (detail) { const p = document.createElement("p"); p.textContent = detail; box.append(p); }
  for (const action of actions) box.append(action);
  return box;
}
function actionButton(label, handler, danger = false) {
  const button = document.createElement("button"); button.textContent = label;
  if (danger) button.className = "danger";
  button.addEventListener("click", handler); return button;
}
function showNotes(notes) {
  $("notesList").replaceChildren();
  if (!notes.length) { $("notesList").textContent = "Abhi koi note save nahi hai."; return; }
  for (const note of notes) {
    const date = new Date(note.createdAt).toLocaleString();
    const entry = makeEntry(note.title, note.body);
    const small = document.createElement("small"); small.textContent = "Saved: " + date; entry.append(small);
    entry.append(actionButton("Delete", async () => {
      if (!confirm("Is note ko delete karna hai?")) return;
      showNotes(await window.razaDesktop.deleteNote(note.id));
    }, true));
    $("notesList").append(entry);
  }
}
function showReminders(reminders) {
  $("remindersList").replaceChildren();
  if (!reminders.length) { $("remindersList").textContent = "Abhi koi reminder nahi hai."; return; }
  for (const reminder of reminders) {
    const due = new Date(reminder.dueAt).toLocaleString();
    const state = reminder.done ? "Completed" : (reminder.notified ? "Notification sent" : "Pending");
    const entry = makeEntry(reminder.title, "Due: " + due + " · " + state);
    if (!reminder.done) entry.append(actionButton("Mark done", async () => showReminders(await window.razaDesktop.updateReminder(reminder.id, true))));
    entry.append(actionButton("Delete", async () => {
      if (!confirm("Is reminder ko delete karna hai?")) return;
      showReminders(await window.razaDesktop.deleteReminder(reminder.id));
    }, true));
    $("remindersList").append(entry);
  }
}
async function loadWorkspace() {
  try { const data = await window.razaDesktop.loadWorkspace(); showNotes(data.notes); showReminders(data.reminders); }
  catch (error) { $("noteStatus").textContent = error.message || "Workspace load nahi hua."; }
}
$("saveNote").addEventListener("click", async () => {
  $("saveNote").disabled = true; $("noteStatus").textContent = "Saving...";
  try {
    const notes = await window.razaDesktop.saveNote($("noteTitle").value, $("noteBody").value);
    $("noteTitle").value = ""; $("noteBody").value = ""; showNotes(notes); $("noteStatus").textContent = "Note save ho gaya.";
  } catch (error) { $("noteStatus").textContent = error.message || "Note save nahi hua."; }
  finally { $("saveNote").disabled = false; }
});
function setReminderMinimum() {
  const field = $("reminderDue");
  if (!field) return;
  const minimum = new Date(Date.now() + 60 * 1000);
  minimum.setSeconds(0, 0);
  const localValue = new Date(minimum.getTime() - minimum.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  field.min = localValue;
}
setReminderMinimum();
$("reminderDue").addEventListener("focus", setReminderMinimum);
$("addReminder").addEventListener("click", async () => {
  const title = $("reminderTitle").value.trim();
  const dueValue = $("reminderDue").value;
  if (!title) { $("reminderStatus").textContent = "Pehle Reminder title box mein naam likhein."; $("reminderTitle").focus(); return; }
  if (!dueValue) { $("reminderStatus").textContent = "Pehle Date & time box mein date aur time select karein."; $("reminderDue").focus(); return; }
  const dueDate = new Date(dueValue);
  const dueTimestamp = dueDate.getTime();
  if (!Number.isFinite(dueTimestamp)) { $("reminderStatus").textContent = "Date & time valid nahi. Calendar se dobara select karein."; $("reminderDue").focus(); return; }
  if (dueTimestamp <= Date.now()) { $("reminderStatus").textContent = "Reminder ka waqt ab se aage hona chahiye."; setReminderMinimum(); $("reminderDue").focus(); return; }
  $("addReminder").disabled = true; $("reminderStatus").textContent = "Setting reminder...";
  try {
    const reminders = await window.razaDesktop.addReminder(title, dueTimestamp);
    $("reminderTitle").value = ""; $("reminderDue").value = ""; setReminderMinimum(); showReminders(reminders); $("reminderStatus").textContent = "Reminder set ho gaya.";
  } catch (error) { $("reminderStatus").textContent = error.message || "Reminder set nahi hua."; }
  finally { $("addReminder").disabled = false; }
});
loadWorkspace();

// Screen awareness: explicit, on-demand local capture only. No image is uploaded to the AI service.
const captureScreenButton = $("captureScreen");
if (captureScreenButton) captureScreenButton.addEventListener("click", async () => {
  captureScreenButton.disabled = true;
  $("screenStatus").textContent = "Current screen capture ho rahi hai...";
  try {
    const snapshot = await window.razaDesktop.captureScreen();
    $("screenPreview").src = snapshot.imageDataUrl;
    $("screenPreview").style.display = "block";
    const active = snapshot.activeWindow || {};
    $("activeWindowInfo").textContent = "Active window: " + (active.title || "Title unavailable") + " · App: " + (active.process || "Unknown") + " · PID: " + (active.pid ?? "N/A");
    $("screenCapturedAt").textContent = "Captured: " + new Date(snapshot.capturedAt).toLocaleString() + " · Display: " + snapshot.display.width + " × " + snapshot.display.height;
    $("screenStatus").textContent = "Snapshot local preview mein dikh raha hai. AI ko upload nahi kiya gaya.";
  } catch (error) { $("screenStatus").textContent = error.message || "Screen capture failed."; }
  finally { captureScreenButton.disabled = false; }
});
async function refreshDevicePairStatus() {
  const status = $("devicePairStatus");
  if (!status || !window.razaDesktop?.deviceStatus) return;
  $("refreshDeviceStatus").disabled = true;
  try {
    const result = await window.razaDesktop.deviceStatus();
    if (!result.paired) status.textContent = "Not paired. Dashboard se one-time code generate karein.";
    else if (result.revoked) status.textContent = "Device access revoke ho chuki hai. Dashboard se is device ko remove karke dobara pair karein.";
    else { const deviceId = result.deviceId ? " · ID …" + String(result.deviceId).slice(-8) : ""; const server = result.apiBaseUrl ? " · Server: " + new URL(result.apiBaseUrl).host : ""; const detail = result.message ? " · " + result.message : ""; status.textContent = (result.online ? "Connected" : "Paired but offline") + " · " + (result.deviceName || "Windows PC") + deviceId + server + " · Permissions: " + (result.capabilities || []).join(", ") + detail; }
  } catch (error) { status.textContent = "Connection check failed: " + (error.message || "Unknown error"); }
  finally { $("refreshDeviceStatus").disabled = false; }
}
$("pairDevice").addEventListener("click", async () => {
  const button = $("pairDevice");
  const code = $("pairingCode").value.trim();
  const name = $("deviceName").value.trim();
  const base = $("pairingApiBase").value.trim();
  if (!code || !name || !base) { $("devicePairStatus").textContent = "Pairing code, device name aur server URL teeno enter karein."; return; }
  button.disabled = true; $("devicePairStatus").textContent = "Secure pairing ho rahi hai...";
  try {
    const result = await window.razaDesktop.pairDevice(code, name, base);
    $("pairingCode").value = "";
    $("devicePairStatus").textContent = "Paired successfully · " + result.deviceName + " · Permissions: " + (result.capabilities || []).join(", ");
    await refreshDevicePairStatus();
  } catch (error) { $("devicePairStatus").textContent = "Pairing failed: " + (error.message || "Unknown error"); }
  finally { button.disabled = false; }
});
$("refreshDeviceStatus").addEventListener("click", refreshDevicePairStatus);
refreshDevicePairStatus();
const emergencyStopButton = $("emergencyStop");
const emergencyResumeButton = $("emergencyResume");
async function refreshEmergencyStatus() {
  try {
    const state = await window.razaDesktop.emergencyStatus();
    $("emergencyStatus").textContent = state.active ? "EMERGENCY STOP ACTIVE — agent actions blocked." : "Emergency stop: inactive.";
    emergencyStopButton.disabled = Boolean(state.active);
    emergencyResumeButton.disabled = !state.active;
  } catch (error) { $("emergencyStatus").textContent = error.message || "Emergency status unavailable."; }
}
emergencyStopButton.addEventListener("click", async () => {
  if (!confirm("Emergency Stop activate karein? Future desktop actions block ho jayengi.")) return;
  try { await window.razaDesktop.emergencyStop(); await refreshEmergencyStatus(); }
  catch (error) { $("emergencyStatus").textContent = error.message || "Stop activate nahi hua."; }
});
emergencyResumeButton.addEventListener("click", async () => {
  if (!confirm("Emergency stop hata kar agent ko resume karna hai?")) return;
  try { await window.razaDesktop.emergencyResume(); await refreshEmergencyStatus(); }
  catch (error) { $("emergencyStatus").textContent = error.message || "Resume nahi hua."; }
});
window.razaDesktop.onEmergencyStopChanged(() => refreshEmergencyStatus());
refreshEmergencyStatus();