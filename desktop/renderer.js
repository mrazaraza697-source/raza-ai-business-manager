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
if(SpeechRecognition){recognition=new SpeechRecognition();recognition.lang=PREFERRED_SPEECH_LANG;recognition.continuous=false;recognition.interimResults=false;recognition.onresult=e=>{$("message").value=( $("message").value+" "+e.results[e.results.length-1][0].transcript).trim();sendMessage();};recognition.onerror=e=>{$("chatStatus").textContent="Voice error: "+e.error;voiceListening=false;$("mic").textContent="🎙 Start speaking";};recognition.onend=()=>{voiceListening=false;$("mic").textContent="🎙 Start speaking";};$("mic").addEventListener("click",()=>{if(voiceListening){recognition.stop();return;}try{recognition.start();voiceListening=true;$("mic").textContent="Stop listening";$("chatStatus").textContent="Sun raha hoon...";}catch(error){$("chatStatus").textContent="Microphone start nahi hua.";}});}else{$("mic").disabled=true;$("mic").textContent="Voice unavailable in this runtime";}
$("choose").addEventListener("click",async()=>{try{const folder=await window.razaDesktop.chooseFolder();if(!folder)return;selectedFolder=folder;$("folder").textContent=folder;$("status").textContent="Folder selected. Enter a name to search.";$("results").replaceChildren();}catch(error){$("status").textContent=error.message;}});
async function runSearch(){if(!selectedFolder){$("status").textContent="Please choose a folder first.";return;}const query=$("query").value.trim();if(!query){$("status").textContent="Enter a file or folder name.";return;}$("search").disabled=true;$("status").textContent="Searching...";$("results").replaceChildren();try{const results=await window.razaDesktop.searchFiles(selectedFolder,query);for(const item of results){const li=document.createElement("li"),title=document.createElement("strong"),loc=document.createElement("span");title.textContent=item.type+": "+item.name;loc.textContent=item.path;li.append(title,loc);$("results").append(li);} $("status").textContent=results.length?results.length+" result(s) found.":"No matching names found.";}catch(error){$("status").textContent=error.message;}finally{$("search").disabled=false;}}
$("search").addEventListener("click",runSearch);$("query").addEventListener("keydown",e=>{if(e.key==="Enter")runSearch();});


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
$("addReminder").addEventListener("click", async () => {
  const title = $("reminderTitle").value.trim();
  const dueValue = $("reminderDue").value;
  if (!title) { $("reminderStatus").textContent = "Pehle Reminder title box mein naam likhein."; $("reminderTitle").focus(); return; }
  if (!dueValue) { $("reminderStatus").textContent = "Pehle Date & time box mein date aur time select karein."; $("reminderDue").focus(); return; }
  const dueDate = new Date(dueValue);
  if (!Number.isFinite(dueDate.getTime())) { $("reminderStatus").textContent = "Date & time valid nahi. Calendar se dobara select karein."; $("reminderDue").focus(); return; }
  if (dueDate.getTime() <= Date.now()) { $("reminderStatus").textContent = "Reminder ka waqt ab se aage hona chahiye."; $("reminderDue").focus(); return; }
  $("addReminder").disabled = true; $("reminderStatus").textContent = "Setting reminder...";
  try {
    const reminders = await window.razaDesktop.addReminder(title, dueDate.toISOString());
    $("reminderTitle").value = ""; $("reminderDue").value = ""; showReminders(reminders); $("reminderStatus").textContent = "Reminder set ho gaya.";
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

async function refreshControlStatus() {
  try {
    const status = await window.razaDesktop.controlStatus();
    setControlStatus(status);
  } catch (error) {
    $("controlStatus").textContent = error.message || "Control status unavailable.";
  }
}
function setControlStatus(status) {
  $("controlStatus").textContent = status.enabled ? "CONTROL ACTIVE — F8 emergency stop available." : (status.reason || "Control mode stopped.");
  $("controlToggle").textContent = status.enabled ? "Disable Control Mode" : "Enable Control Mode";
  $("controlToggle").className = status.enabled ? "danger" : "secondary";
}
window.razaDesktop.onControlState?.(setControlStatus);
$("controlToggle").addEventListener("click", async () => {
  try {
    const status = await ( $("controlToggle").textContent.startsWith("Enable") ? window.razaDesktop.enableControl() : window.razaDesktop.disableControl() );
    setControlStatus(status);
  } catch (error) {
    $("controlStatus").textContent = error.message || "Control mode change failed.";
  }
});
$("controlStop").addEventListener("click", async () => {
  try { setControlStatus(await window.razaDesktop.disableControl()); }
  catch (error) { $("controlStatus").textContent = error.message || "Emergency stop failed."; }
});
function showActionVerification(result) {
  if (!result?.verification?.imageDataUrl) return;
  $("actionVerification").src = result.verification.imageDataUrl;
  $("actionVerification").style.display = "block";
  $("actionStatus").textContent = "Completed and post-action screenshot captured: " + result.description;
}
async function executeApprovedAction(action, previewText) {
  if (!confirm(previewText + "\n\nConfirm karein aur action execute karein?")) return;
  $("actionStatus").textContent = "Action execute ho raha hai...";
  try {
    const result = await window.razaDesktop.desktopAction(action);
    showActionVerification(result);
  } catch (error) {
    $("actionVerification").style.display = "none";
    $("actionStatus").textContent = error.message || "Desktop action failed.";
  }
}
$("controlClick").addEventListener("click", async () => {
  const x = Number($("controlX").value), y = Number($("controlY").value);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) {
    $("actionStatus").textContent = "Valid X aur Y coordinates enter karein.";
    return;
  }
  const button = $("controlButton").value;
  await executeApprovedAction({ type: "click", x, y, button }, `Preview: ${button} click at (${x}, ${y})`);
});
$("controlType").addEventListener("click", async () => {
  const text = $("controlText").value;
  if (!text.trim()) { $("actionStatus").textContent = "Type/Paste karne ke liye text enter karein."; return; }
  await executeApprovedAction({ type: "type", text }, `Preview: paste ${text.length} characters into the currently active app:\n\n${text.slice(0, 500)}`);
});
$("controlScroll").addEventListener("keydown", (event) => {
  if (event.key === "Enter") $("controlScrollButton").click();
});
$("controlScrollButton").addEventListener("click", async () => {
  const delta = Number($("controlScroll").value);
  if (!Number.isInteger(delta) || Math.abs(delta) > 12000) {
    $("actionStatus").textContent = "Valid scroll amount enter karein (-12000 to 12000).";
    return;
  }
  await executeApprovedAction({ type: "scroll", delta }, `Preview: scroll ${delta > 0 ? "up" : "down"} by ${Math.abs(delta)} units`);
});
refreshControlStatus();