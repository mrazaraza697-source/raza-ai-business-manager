(() => {
  const panel = document.getElementById("razaAvatarPanel");
  const status = document.getElementById("voiceStatus");
  const label = document.getElementById("razaAvatarState");
  if (!panel || !status || !label) return;
  const update = () => {
    const value = String(status.textContent || "").toLowerCase();
    let state = "ready";
    let message = "Ready — aap Roman Urdu, Urdu ya English mein baat kar sakte hain.";
    if (/listen|record|sun raha|bolna shuru/.test(value)) {
      state = "listening"; message = "Main sun raha hoon — apni baat jari rakhein.";
    } else if (/think|processing|working|soch|generat/.test(value)) {
      state = "thinking"; message = "Main aapki baat samajh kar jawab tayyar kar raha hoon.";
    } else if (/speak|playing|voice reply/.test(value)) {
      state = "speaking"; message = "Main aapko voice mein jawab de raha hoon.";
    } else if (/error|failed|connection/.test(value)) {
      state = "error"; message = "Connection issue — text chat ab bhi available hai.";
    }
    panel.dataset.state = state;
    label.textContent = message;
  };
  new MutationObserver(update).observe(status, { childList: true, characterData: true, subtree: true });
  update();
})();
