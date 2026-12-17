const $ = (id) => document.getElementById(id);
let selectedFolder = null, loggedIn = false, voiceReplies = true, voiceListening = false, conversation = [];\nconst SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;\nlet recognition = null;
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
try{conversation.push({role:"user",content:message}); conversation=conversation.slice(-20); const answer=await window.razaDesktop.askAI(conversation);conversation.push({role:"assistant",content:answer});conversation=conversation.slice(-20);addBubble(answer,"ai");if(voiceReplies&&"speechSynthesis" in window){speechSynthesis.cancel();speechSynthesis.speak(new SpeechSynthesisUtterance(answer));}$("chatStatus").textContent="Ready.";}catch(error){$("chatStatus").textContent=error.message||"AI request failed.";addBubble("Error: "+$("chatStatus").textContent,"ai");}finally{$("send").disabled=false;}}
$("send").addEventListener("click",sendMessage);$("message").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendMessage();}});\n$("voiceToggle").addEventListener("click",()=>{voiceReplies=!voiceReplies;$("voiceToggle").textContent="Voice replies: "+(voiceReplies?"ON":"OFF");if(!voiceReplies&&"speechSynthesis" in window)speechSynthesis.cancel();});\n$("clearChat").addEventListener("click",()=>{conversation=[];$("chatLog").replaceChildren();if("speechSynthesis" in window)speechSynthesis.cancel();addBubble("Nayi conversation shuru. Bataiye, kya kaam karna hai?","ai");});\nif(SpeechRecognition){recognition=new SpeechRecognition();recognition.lang="en-GB";recognition.continuous=false;recognition.interimResults=false;recognition.onresult=e=>{$("message").value=( $("message").value+" "+e.results[e.results.length-1][0].transcript).trim();sendMessage();};recognition.onerror=e=>{$("chatStatus").textContent="Voice error: "+e.error;voiceListening=false;$("mic").textContent="🎙 Start speaking";};recognition.onend=()=>{voiceListening=false;$("mic").textContent="🎙 Start speaking";};$("mic").addEventListener("click",()=>{if(voiceListening){recognition.stop();return;}try{recognition.start();voiceListening=true;$("mic").textContent="Stop listening";$("chatStatus").textContent="Sun raha hoon...";}catch(error){$("chatStatus").textContent="Microphone start nahi hua.";}});}else{$("mic").disabled=true;$("mic").textContent="Voice unavailable in this runtime";}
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
