export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });
  const apiKey = process.env.DETECTIF_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "Voice verification service is not configured yet." });
  const action = String(req.body?.action || "");
  const speakerId = "raza-" + String(req.user?.id || "");
  if (!req.user?.id) return res.status(401).json({ error: "Login required." });
  const headers = { Authorization: "Bearer " + apiKey };
  try {
    if (action === "status") {
      const response = await fetch("https://platform.detectif.ai/v1/speakers/" + encodeURIComponent(speakerId), { headers });
      if (response.status === 404) return res.status(200).json({ enrolled: false });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return res.status(502).json({ error: "Could not check voice profile." });
      return res.status(200).json({ enrolled: true, speaker: data.speaker || data });
    }
    if (action !== "enroll" && action !== "verify") return res.status(400).json({ error: "Unknown voice verification action." });
    const encoded = String(req.body?.audioBase64 || "").replace(/^data:[^,]*;base64,/, "");
    if (!encoded || encoded.length > 900000) return res.status(400).json({ error: "Audio missing or too large. Record a shorter clear sample." });
    const audio = Buffer.from(encoded, "base64");
    if (audio.length < 1000 || audio.length > 650000) return res.status(400).json({ error: "Audio sample size is invalid." });
    const mime = String(req.body?.mimeType || "audio/webm").split(";")[0];
    const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
    const form = new FormData();
    form.set("speaker_id", speakerId);
    form.set("store_audio", "false");
    if (action === "enroll") form.set("display_name", "RAZA TECH AI owner");
    form.set("file", new Blob([audio], { type: mime }), "voice-sample." + ext);
    const endpoint = action === "enroll" ? "enroll" : "verify";
    const response = await fetch("https://platform.detectif.ai/v1/speakers/" + endpoint, {
      method: "POST", headers, body: form
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = response.status === 402 ? "Voice verification service requires credits." :
        response.status === 422 ? "Please record at least 5 seconds of clear speech." :
        response.status === 404 ? "Your voice profile is not enrolled yet." :
        "Voice verification provider returned an error (" + response.status + ").";
      return res.status(502).json({ error: message });
    }
    if (action === "verify") {
      const decision = data?.result?.decision;
      return res.status(200).json({ verified: decision === "match", decision: decision || "no_match", similarity: data?.result?.similarity ?? null });
    }
    return res.status(200).json({ enrolled: true, message: "Voice profile enrolled. Original audio was not retained by the provider." });
  } catch (error) {
    console.error("Voice verification error:", error.message);
    return res.status(502).json({ error: "Voice verification service is temporarily unavailable." });
  }
}
