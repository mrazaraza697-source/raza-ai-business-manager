import { createDecipheriv } from "node:crypto";

const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION || "v27.0";
const TIME_ZONE = "Asia/Karachi";
const POST_HOUR = 19;

function config() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase server configuration is missing.");
  return { url: url.endsWith("/") ? url.slice(0, -1) : url, key };
}

async function db(path, options = {}) {
  const { url, key } = config();
  const headers = { apikey: key, "Content-Type": "application/json", ...(options.headers || {}) };
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
  const response = await fetch(`${url}/rest/v1/${path}`, { ...options, headers });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const msg = data && typeof data === "object" ? (data.message || data.details || "") : "";
    throw new Error(`Database request failed (${response.status})${msg ? ": " + String(msg).slice(0, 180) : ""}`);
  }
  return data;
}

function decryptToken(row) {
  const keyHex = process.env.META_TOKEN_ENCRYPTION_KEY || "";
  if (!/^[a-f0-9]{64}$/i.test(keyHex)) throw new Error("Page-token encryption key is not configured.");
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), Buffer.from(row.page_access_token_iv, "base64"));
  decipher.setAuthTag(Buffer.from(row.page_access_token_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(row.page_access_token_ciphertext, "base64")),
    decipher.final()
  ]).toString("utf8");
}

function localSlot(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE, weekday: "short", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", hourCycle: "h23"
  }).formatToParts(now);
  const get = key => parts.find(part => part.type === key)?.value || "";
  const day = get("weekday");
  const hour = Number(get("hour"));
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  return { date, day, hour, due: ["Tue", "Thu", "Sat"].includes(day) && hour === POST_HOUR };
}

async function generateCaption(settings) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("AI writing service is not configured.");
  const prompt = `Write one original Facebook Page caption for ${settings.page_name || "The Beauty Vault"}.
Business facts supplied by the owner: ${settings.business_context}
Language: Roman Urdu with simple English.
Rules: 60-110 words; warm, helpful and natural; include one gentle call to action and the website https://www.thebeautyvault.store; do not invent prices, offers, stock, ingredients, certifications, or results; no medical or guaranteed hair-growth claims; avoid repeating a generic hard-sell; return only the caption text, no title or explanation.`;
  const requestBody = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.8, maxOutputTokens: 350 }
  };
  let response;
  let data;
  for (let attempt = 1; attempt <= 3; attempt++) {
    response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=" + encodeURIComponent(apiKey),
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(requestBody) }
    );
    const responseText = await response.text();
    try { data = responseText ? JSON.parse(responseText) : {}; }
    catch { data = { error: { message: responseText || "Invalid response from Gemini API." } }; }
    if (![429, 500, 502, 503, 504].includes(response.status) || attempt === 3) break;
    await new Promise(resolve => setTimeout(resolve, attempt * 2500));
  }
  if (!response?.ok) throw new Error(data.error?.message || "AI caption generation failed.");
  const caption = data.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("").trim();
  if (!caption) throw new Error("AI returned an empty caption.");
  return caption.slice(0, 1200);
}

async function publishNow(settings, connection, caption) {
  const token = decryptToken(connection);
  const form = new URLSearchParams({ message: caption, access_token: token });
  const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${settings.page_id}/feed`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form
  });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error?.message || "Meta rejected the Page post.");
  return String(data.id || "");
}

async function authenticatedSettings(req, res) {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ error: "Please log in first." });
  const query = new URLSearchParams({
    select: "user_id,page_id,page_name,enabled,business_context,timezone,updated_at",
    user_id: `eq.${userId}`, limit: "1"
  });
  const rows = await db(`social_autopost_settings?${query}`);
  return rows?.[0] || null;
}

async function getStatus(req, res) {
  const settings = await authenticatedSettings(req, res);
  if (!settings) return res.status(200).json({ success: true, configured: false, enabled: false, posts: [] });
  const params = new URLSearchParams({
    select: "id,scheduled_at,message,status,meta_post_id,error,approved_at,rejected_at,published_at",
    user_id: `eq.${req.user.id}`, page_id: `eq.${settings.page_id}`,
    order: "scheduled_at.desc", limit: "9"
  });
  const posts = await db(`social_autopost_posts?${params}`);
  return res.status(200).json({ success: true, configured: true, enabled: settings.enabled, settings: {
    pageName: settings.page_name, timezone: settings.timezone, businessContext: settings.business_context
  }, posts: posts || [] });
}

async function saveSettings(req, res) {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ error: "Please log in first." });
  const body = req.body || {};
  const enabled = body.enabled === true;
  const businessContext = String(body.businessContext || "").trim().slice(0, 3000);
  if (enabled && businessContext.length < 30) {
    return res.status(400).json({ error: "Business details thori aur likhein (kam az kam 30 characters)." });
  }
  const connectionParams = new URLSearchParams({
    select: "page_id,page_name,granted_scopes",
    user_id: `eq.${userId}`, order: "connected_at.desc", limit: "1"
  });
  const connection = (await db(`meta_page_connections?${connectionParams}`))?.[0];
  if (enabled && !connection) return res.status(409).json({ error: "Pehle Facebook Page connect karein." });
  if (enabled && !(connection.granted_scopes || []).includes("pages_manage_posts")) {
    return res.status(403).json({ error: "Meta ne pages_manage_posts permission nahi di. Facebook Page dobara connect karein." });
  }
  const values = {
    user_id: userId, page_id: connection?.page_id || body.pageId,
    page_name: connection?.page_name || body.pageName || "The Beauty Vault",
    enabled, business_context: businessContext || String(body.businessContext || ""),
    timezone: TIME_ZONE, updated_at: new Date().toISOString()
  };
  await db("social_autopost_settings?on_conflict=user_id", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(values)
  });
  return res.status(200).json({ success: true, enabled, nextSchedule: "Tuesday, Thursday and Saturday at 7:00 PM Pakistan time" });
}

async function runCron(req, res) {
  const secret = process.env.CRON_SECRET || "";
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "Unauthorized." });
  const slot = localSlot();
  if (!slot.due) return res.status(200).json({ success: true, skipped: "outside_publish_window" });

  const settings = await db("social_autopost_settings?select=user_id,page_id,page_name,business_context,timezone&enabled=eq.true");
  const results = [];
  for (const setting of settings || []) {
    let row;
    try {
      const inserted = await db("social_autopost_posts?on_conflict=user_id,page_id,slot_key", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify({
          user_id: setting.user_id, page_id: setting.page_id, slot_key: slot.date,
          scheduled_at: new Date().toISOString(), status: "generating"
        })
      });
      row = inserted?.[0];
      if (!row) { results.push({ page: setting.page_name, status: "already_processed" }); continue; }

      const connParams = new URLSearchParams({
        select: "page_access_token_ciphertext,page_access_token_iv,page_access_token_tag,granted_scopes",
        user_id: `eq.${setting.user_id}`, page_id: `eq.${setting.page_id}`, limit: "1"
      });
      const connection = (await db(`meta_page_connections?${connParams}`))?.[0];
      if (!connection) throw new Error("Facebook Page connection was removed.");
      if (!(connection.granted_scopes || []).includes("pages_manage_posts")) throw new Error("Meta pages_manage_posts permission is missing.");

      const caption = await generateCaption(setting);
      await db(`social_autopost_posts?id=eq.${row.id}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ message: caption, status: "awaiting_approval" })
      });
      results.push({ page: setting.page_name, status: "awaiting_approval" });
    } catch (error) {
      if (row?.id) await db(`social_autopost_posts?id=eq.${row.id}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "failed", error: String(error.message || "Publishing failed.").slice(0, 240) })
      }).catch(() => {});
      console.error("Auto post error:", { page: setting.page_name, message: error.message });
      results.push({ page: setting.page_name, status: "failed", error: String(error.message || "Publishing failed.").slice(0, 180) });
    }
  }
  return res.status(200).json({ success: true, slot: slot.date, results });
}


async function approvePost(req, res) {
  const postId = String(req.body?.postId || "");
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return res.status(400).json({ error: "Valid postId required." });
  const q = new URLSearchParams({ select: "id,user_id,page_id,message,status", id: "eq." + postId, user_id: "eq." + req.user.id, limit: "1" });
  const post = (await db("social_autopost_posts?" + q))?.[0];
  if (!post) return res.status(404).json({ error: "Post not found." });
  if (post.status !== "awaiting_approval") return res.status(409).json({ error: "This post is not waiting for approval." });
  if (!String(post.message || "").trim()) return res.status(409).json({ error: "Post caption is empty." });
  const settings = await authenticatedSettings(req, res);
  if (!settings || settings.page_id !== post.page_id) return res.status(409).json({ error: "Connected Facebook Page does not match this post." });
  const claimQ = new URLSearchParams({ id: "eq." + postId, user_id: "eq." + req.user.id, status: "eq.awaiting_approval" });
  const claimed = await db("social_autopost_posts?" + claimQ, {
    method: "PATCH", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ status: "publishing", approved_at: new Date().toISOString(), approved_by: req.user.id })
  });
  if (!claimed?.length) return res.status(409).json({ error: "Post approval was already handled. Refresh the list." });
  try {
    const connQ = new URLSearchParams({ select: "page_access_token_ciphertext,page_access_token_iv,page_access_token_tag,granted_scopes", user_id: "eq." + req.user.id, page_id: "eq." + post.page_id, limit: "1" });
    const connection = (await db("meta_page_connections?" + connQ))?.[0];
    if (!connection) throw new Error("Facebook Page connection was removed.");
    if (!(connection.granted_scopes || []).includes("pages_manage_posts")) throw new Error("Meta pages_manage_posts permission is missing.");
    const metaPostId = await publishNow(settings, connection, post.message);
    await db("social_autopost_posts?id=eq." + postId, {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ status: "published", meta_post_id: metaPostId, published_at: new Date().toISOString(), error: null })
    });
    return res.status(200).json({ success: true, status: "published", metaPostId });
  } catch (error) {
    await db("social_autopost_posts?id=eq." + postId, {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ status: "failed", error: String(error.message || "Publishing failed.").slice(0, 240) })
    }).catch(() => {});
    return res.status(502).json({ error: error.message || "Facebook publishing failed." });
  }
}

async function rejectPost(req, res) {
  const postId = String(req.body?.postId || "");
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return res.status(400).json({ error: "Valid postId required." });
  const q = new URLSearchParams({ id: "eq." + postId, user_id: "eq." + req.user.id, status: "eq.awaiting_approval" });
  const rows = await db("social_autopost_posts?" + q, {
    method: "PATCH", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ status: "rejected", rejected_at: new Date().toISOString() })
  });
  if (!rows?.length) return res.status(409).json({ error: "Post is not awaiting approval." });
  return res.status(200).json({ success: true, status: "rejected" });
}

export default async function handler(req, res) {
  const action = String(req.query?.action || "");
  if (action === "cron" && req.method === "GET") return runCron(req, res);
  if (action === "status" && req.method === "GET") {
    try { return await getStatus(req, res); }
    catch (error) { console.error("Auto post status error:", error); return res.status(500).json({ error: "Could not load automatic posting status." }); }
  }
  if (action === "settings" && req.method === "POST") {
    try { return await saveSettings(req, res); }
    catch (error) { console.error("Auto post settings error:", error); return res.status(500).json({ error: error.message || "Could not save automatic posting settings." }); }
  }
  if (action === "approve" && req.method === "POST") {
    try { return await approvePost(req, res); }
    catch (error) { console.error("Auto post approval error:", error); return res.status(500).json({ error: "Could not approve this post." }); }
  }
  if (action === "reject" && req.method === "POST") {
    try { return await rejectPost(req, res); }
    catch (error) { console.error("Auto post rejection error:", error); return res.status(500).json({ error: "Could not reject this post." }); }
  }
  return res.status(405).json({ error: "Unsupported auto-post action." });
}
