import { createDecipheriv } from "node:crypto";

const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION || "v27.0";
const WEBHOOK_URL = "https://raza-ai-business-manager.vercel.app/api/facebook-webhook";

async function db(path, options = {}) {
  const supabaseUrl = String(process.env.SUPABASE_URL || "");
  const url = supabaseUrl.endsWith("/") ? supabaseUrl.slice(0, -1) : supabaseUrl;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) throw new Error("Supabase server configuration is missing.");
  const headers = { apikey: key, "Content-Type": "application/json", ...(options.headers || {}) };
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
  const response = await fetch(`${url}/rest/v1/${path}`, { ...options, headers });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
  if (!response.ok) throw new Error("Could not update auto-reply settings.");
  return data;
}
function decryptToken(row) {
  const keyHex = process.env.META_TOKEN_ENCRYPTION_KEY || "";
  if (!/^[a-f0-9]{64}$/i.test(keyHex)) throw new Error("Page token encryption key is missing.");
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), Buffer.from(row.page_access_token_iv, "base64"));
  decipher.setAuthTag(Buffer.from(row.page_access_token_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(row.page_access_token_ciphertext, "base64")),
    decipher.final()
  ]).toString("utf8");
}
async function graphSubscribe(pageId, token) {
  const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${pageId}/subscribed_apps`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ subscribed_fields: "feed,messages", access_token: token })
  });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error?.message || "Meta Page webhook subscription failed.");
}
async function status(req, res) {
  const q = new URLSearchParams({ select: "user_id,page_id,page_name,enabled,business_context,updated_at", user_id: `eq.${req.user.id}`, limit: "1" });
  const settings = (await db(`facebook_auto_reply_settings?${q}`))?.[0];
  if (!settings) return res.status(200).json({ success: true, configured: false, enabled: false, events: [], webhookUrl: WEBHOOK_URL });
  const eq = new URLSearchParams({ select: "id,event_type,status,needs_human,error,reply_text,replied_at,created_at", user_id: `eq.${req.user.id}`, order: "created_at.desc", limit: "10" });
  const events = await db(`facebook_auto_reply_events?${eq}`);
  return res.status(200).json({ success: true, configured: true, enabled: settings.enabled, pageName: settings.page_name, businessContext: settings.business_context, events: events || [], webhookUrl: WEBHOOK_URL });
}
async function save(req, res) {
  const enabled = req.body?.enabled === true;
  const context = String(req.body?.businessContext || "").trim().slice(0, 3000);
  const connQ = new URLSearchParams({ select: "page_id,page_name,page_access_token_ciphertext,page_access_token_iv,page_access_token_tag,granted_scopes", user_id: `eq.${req.user.id}`, order: "connected_at.desc", limit: "1" });
  const conn = (await db(`meta_page_connections?${connQ}`))?.[0];
  if (enabled && !conn) return res.status(409).json({ error: "Pehle Facebook Page connect karein." });
  const scopes = conn?.granted_scopes || [];
  const required = ["pages_messaging", "pages_manage_engagement", "pages_manage_metadata"];
  const missing = required.filter(scope => !scopes.includes(scope));
  if (enabled && missing.length) return res.status(403).json({ error: "Meta Login for Business config mein yeh permissions add karke Page dobara connect karein: " + missing.join(", ") });
  if (enabled) {
    try { await graphSubscribe(conn.page_id, decryptToken(conn)); }
    catch (error) {
      console.error("Facebook Page webhook subscription error:", error.message);
      return res.status(502).json({ error: "Meta Page webhook subscribe nahi hua. Developer Dashboard mein Webhooks for Page par feed aur messages fields configure karein; phir dobara Start karein." });
    }
  }
  const existingQ = new URLSearchParams({ select: "business_context", user_id: `eq.${req.user.id}`, limit: "1" });
  const existing = (await db(`facebook_auto_reply_settings?${existingQ}`))?.[0];
  const values = {
    user_id: req.user.id, page_id: conn?.page_id || existing?.page_id,
    page_name: conn?.page_name || existing?.page_name || "The beauty vault",
    enabled, business_context: context || existing?.business_context || "The Beauty Vault sells hair-care products in Pakistan. Website: https://www.thebeautyvault.store. Do not invent prices, stock, policies or product results.",
    updated_at: new Date().toISOString()
  };
  await db("facebook_auto_reply_settings?on_conflict=user_id", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(values)
  });
  return res.status(200).json({ success: true, enabled, webhookUrl: WEBHOOK_URL });
}
export default async function handler(req, res) {
  if (!req.user?.id) return res.status(401).json({ error: "Please log in first." });
  try {
    if (req.query?.action === "status" && req.method === "GET") return await status(req, res);
    if (req.query?.action === "settings" && req.method === "POST") return await save(req, res);
    return res.status(405).json({ error: "Unsupported Facebook auto-reply action." });
  } catch (error) {
    console.error("Facebook auto-reply settings error:", error.message);
    return res.status(500).json({ error: "Facebook auto-reply settings could not be saved." });
  }
}
