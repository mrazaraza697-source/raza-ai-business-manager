const $ = (id) => document.getElementById(id);
let selectedFolder = null, loggedIn = false;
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
try{const answer=await window.razaDesktop.askAI(message);addBubble(answer,"ai");$("chatStatus").textContent="Ready.";}catch(error){$("chatStatus").textContent=error.message||"AI request failed.";addBubble("Error: "+$("chatStatus").textContent,"ai");}finally{$("send").disabled=false;}}
$("send").addEventListener("click",sendMessage);$("message").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendMessage();}});
$("choose").addEventListener("click",async()=>{try{const folder=await window.razaDesktop.chooseFolder();if(!folder)return;selectedFolder=folder;$("folder").textContent=folder;$("status").textContent="Folder selected. Enter a name to search.";$("results").replaceChildren();}catch(error){$("status").textContent=error.message;}});
async function runSearch(){if(!selectedFolder){$("status").textContent="Please choose a folder first.";return;}const query=$("query").value.trim();if(!query){$("status").textContent="Enter a file or folder name.";return;}$("search").disabled=true;$("status").textContent="Searching...";$("results").replaceChildren();try{const results=await window.razaDesktop.searchFiles(selectedFolder,query);for(const item of results){const li=document.createElement("li"),title=document.createElement("strong"),loc=document.createElement("span");title.textContent=item.type+": "+item.name;loc.textContent=item.path;li.append(title,loc);$("results").append(li);} $("status").textContent=results.length?results.length+" result(s) found.":"No matching names found.";}catch(error){$("status").textContent=error.message;}finally{$("search").disabled=false;}}
$("search").addEventListener("click",runSearch);$("query").addEventListener("keydown",e=>{if(e.key==="Enter")runSearch();});
