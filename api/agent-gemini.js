import { timingSafeEqual } from "node:crypto";

function matchesSecret(received, expected) {
  if (typeof received !== "string" || !expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed." });
  }

  const workerKey = req.headers["x-raza-worker-key"];
  if (!matchesSecret(workerKey, process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    return res.status(401).json({ success: false, error: "Unauthorized." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ success: false, error: "Gemini service is not configured." });
  }

  const prompt = String(req.body?.prompt || "").trim();
  if (!prompt || prompt.length > 12000) {
    return res.status(400).json({ success: false, error: "A valid prompt (up to 12,000 characters) is required." });
  }

  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" +
        encodeURIComponent(apiKey),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(25000),
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 3000,
            responseMimeType: "application/json"
          }
        })
      }
    );

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status >= 500 ? 503 : response.status).json({
        success: false,
        error: data.error?.message || "Gemini request failed."
      });
    }

    const text = data.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("\n")
      .trim();

    if (!text) {
      return res.status(502).json({ success: false, error: "Gemini returned an empty response." });
    }

    return res.status(200).json({ success: true, text, provider: "Google Gemini", model: "gemini-3.5-flash-lite" });
  } catch (error) {
    console.error("RAZA agent Gemini proxy error:", error?.message || "Unknown error");
    return res.status(503).json({ success: false, error: "Gemini service is temporarily unavailable." });
  }
}
