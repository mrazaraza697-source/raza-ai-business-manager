(() => {
  "use strict";

  const root = document.documentElement;
  root.classList.add("raza-auth-pending");

  const style = document.createElement("style");
  style.textContent = `
    html:not(.raza-authenticated) body > .sidebar,
    html:not(.raza-authenticated) body > .main {
      visibility: hidden !important;
      pointer-events: none !important;
    }
    #razaAuthGate {
      position: fixed; inset: 0; z-index: 99999; display: none;
      place-items: center; overflow-y: auto; padding: 24px;
      background: #f5f7fb;
    }
    html.raza-auth-ready:not(.raza-authenticated) #razaAuthGate {
      display: grid;
    }
    #razaAuthGate .raza-auth-shell {
      width: min(520px, 100%); padding: 28px;
      border: 1px solid #e8ecf3; border-radius: 18px;
      background: #fff; box-shadow: 0 18px 55px rgba(32,48,86,.12);
    }
    #razaAuthGate .raza-auth-brand {
      display: flex; align-items: center; gap: 12px; margin-bottom: 20px;
    }
    #razaAuthGate .raza-auth-mark {
      display: grid; width: 42px; height: 42px; place-items: center;
      border-radius: 13px; background: linear-gradient(140deg,#7778f1,#4b4ccf);
      color: #fff; font-weight: 800;
    }
    #razaAuthGate h1 { margin: 0; font-size: 23px; color: #17233c; }
    #razaAuthGate .raza-auth-subtitle {
      margin: 6px 0 20px; color: #748099; font-size: 13px; line-height: 1.6;
    }
    #razaAuthGate #authCard { margin: 0 !important; box-shadow: none; }
    @media(max-width:480px) {
      #razaAuthGate { padding: 14px; }
      #razaAuthGate .raza-auth-shell { padding: 20px; }
    }
  `;
  document.head.appendChild(style);

  const gate = document.createElement("section");
  gate.id = "razaAuthGate";
  gate.setAttribute("aria-label", "Secure account sign in");
  gate.innerHTML = `
    <div class="raza-auth-shell">
      <div class="raza-auth-brand">
        <div class="raza-auth-mark" aria-hidden="true">R</div>
        <div><h1>RAZA TECH AI</h1><div style="margin-top:3px;color:#748099;font-size:10px;letter-spacing:.7px">SECURE BUSINESS WORKSPACE</div></div>
      </div>
      <p class="raza-auth-subtitle">Sign in to open your private workspace. Create an account if you are new.</p>
    </div>
  `;
  document.body.prepend(gate);

  const authCard = document.getElementById("authCard");
  if (authCard) {
    gate.querySelector(".raza-auth-shell").appendChild(authCard);
    const description = authCard.querySelector(".card-description");
    if (description) description.textContent = "Sign in or create your secure account to access your protected workspace and private cloud data.";
  }

  let resolveAuthReady;
  window.razaAuthReady = new Promise(resolve => { resolveAuthReady = resolve; });

  function applySession(session) {
    const signedIn = Boolean(session && session.user);
    if (resolveAuthReady) {
      resolveAuthReady(session || null);
      resolveAuthReady = null;
    }
    root.classList.toggle("raza-authenticated", signedIn);
    root.classList.remove("raza-auth-pending");
    root.classList.add("raza-auth-ready");
    if (authCard) authCard.hidden = signedIn;
    const status = document.getElementById("authStatus");
    const signOutButton = document.getElementById("signOutBtn");
    if (status) status.textContent = signedIn ? "Signed in: " + (session.user.email || "") : "Not signed in";
    if (signOutButton) signOutButton.hidden = !signedIn;
  }

  function guardRoute(name) {
    const original = window[name];
    if (typeof original !== "function" || original.__razaAuthGuarded) return;
    const guarded = function (...args) {
      if (!root.classList.contains("raza-authenticated")) {
        gate.scrollIntoView({ block: "start" });
        return false;
      }
      return original.apply(this, args);
    };
    guarded.__razaAuthGuarded = true;
    window[name] = guarded;
  }

  guardRoute("showPage");
  guardRoute("openPage");

  const supabase = window.razaSupabase;
  if (!supabase || !supabase.auth) {
    applySession(null);
    const message = document.getElementById("authMessage");
    if (message) message.textContent = "Supabase connection load nahi hui. Page refresh karke dobara try karein.";
    return;
  }

  let authEventReceived = false;
  supabase.auth.onAuthStateChange((_event, session) => {
    authEventReceived = true;
    applySession(session);
  });

  supabase.auth.getSession().then(({ data, error }) => {
    if (authEventReceived) return;
    if (error) throw error;
    applySession(data.session);
  }).catch((error) => {
    console.error("RAZA TECH AI protected-route auth check failed:", error);
    applySession(null);
    const message = document.getElementById("authMessage");
    if (message) message.textContent = "Login status verify nahi ho saka: " + error.message;
  });
})();
