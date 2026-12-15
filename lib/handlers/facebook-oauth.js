import { createHash, randomBytes, createCipheriv } from "node:crypto";

const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION || "v27.0";
const APP_ID = String(process.env.META_APP_ID || "2246703162543052").trim();
const TARGET_PAGE_ID = String(process.env.META_PAGE_ID || "614275441770147").trim();
const TARGET_BUSINESS_ID = String(process.env.META_BUSINESS_ID || "2275492216341930").trim();
const TARGET_PAGE_NAME = String(process.env.META_PAGE_NAME || "The Beauty Vault").trim();

function getAction(req) {
  return String(req.query?.action || "");
}

function getMetaAppSecret() {
  // Facebook Login must use this Meta app's own secret. Do not fall back to the WhatsApp app secret.
  return String(process.env.META_APP_SECRET || "").trim();
}

function getRedirectUri() {
  const value = process.env.META_REDIRECT_URI;
  if (!value) throw new Error("META_REDIRECT_URI is not configured.");
  return value;
}


function safeKeyRole(key) {
  if (!key) return "missing";
  if (key.startsWith("sb_secret_")) return "modern_secret";
  const parts = key.split(".");
  if (parts.length !== 3) return "unrecognized";
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return String(payload.role || "no_role_claim");
  } catch {
    return "unreadable_jwt";
  }
}

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase server configuration is missing.");
  return { url: url.replace(/\/$/, ""), key };
}

async function supabaseRequest(path, options = {}) {
  const { url, key } = getSupabaseConfig();
  const headers = {
    apikey: key,
    "Content-Type": "application/json",
    ...(options.headers || {})
  };

  // Supabase's new sb_secret_* keys are opaque API keys, not JWTs.
  // Send them only as apikey; putting one in Authorization makes PostgREST
  // try to parse it as a JWT and can cause authorization failures.
  // Legacy service_role keys are JWTs and still need the Bearer header.
  if (!key.startsWith("sb_secret_")) {
    headers.Authorization = `Bearer ${key}`;
  }

  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
  if (!response.ok) {
    console.error("Meta connection database error:", data, "Supabase key role:", safeKeyRole(getSupabaseConfig().key));
    const code = data && typeof data === "object" ? (data.code || "") : "";
    const message = data && typeof data === "object" ? (data.message || data.details || data.hint || "") : "";
    const safeMessage = String(message).replace(/[\\r\\n]/g, " ").slice(0, 240);
    throw new Error("Supabase REST " + response.status + (code ? " [" + code + "]" : "") + (safeMessage ? ": " + safeMessage : ""));
  }
  return data;
}

function encryptPageToken(token) {
  const keyHex = process.env.META_TOKEN_ENCRYPTION_KEY || "";
  if (!/^[a-f0-9]{64}$/i.test(keyHex)) {
    throw new Error("META_TOKEN_ENCRYPTION_KEY must be a 32-byte hexadecimal key.");
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), iv);
  const ciphertext = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final()
  ]);
  return {
    page_access_token_ciphertext: ciphertext.toString("base64"),
    page_access_token_iv: iv.toString("base64"),
    page_access_token_tag: cipher.getAuthTag().toString("base64")
  };
}

function hashState(value) {
  return createHash("sha256").update(value).digest("hex");
}

function appHome(status, extra = {}) {
  const home = new URL("/", getRedirectUri());
  home.searchParams.set("facebook", status);
  for (const [key, value] of Object.entries(extra)) {
    if (value) home.searchParams.set(key, String(value));
  }
  return home.toString();
}

async function graphGet(path, params) {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const response = await fetch(url);
  const data = await response.json();
  if (!response.ok || data.error) {
    console.error("Meta Graph API error:", data.error || data);
    throw new Error(data.error?.message || "Meta Graph API request failed.");
  }
  return data;
}

async function graphGetAllPages(path, params, maxPages = 10) {
  const first = await graphGet(path, params);
  const items = [...(first.data || [])];
  let next = first.paging?.next || null;
  let pageCount = 1;

  while (next && pageCount < maxPages) {
    const nextUrl = new URL(next);
    if (nextUrl.protocol !== "https:" || nextUrl.hostname !== "graph.facebook.com") {
      throw new Error("Meta returned an unexpected pagination URL.");
    }
    const response = await fetch(nextUrl);
    const data = await response.json();
    if (!response.ok || data.error) {
      console.error("Meta Graph pagination error:", data.error || data);
      throw new Error(data.error?.message || "Could not load all Facebook Pages.");
    }
    items.push(...(data.data || []));
    next = data.paging?.next || null;
    pageCount++;
  }

  return { data: items, pageCount, hasMore: Boolean(next) };
}

async function startOAuth(req, res) {
  if (!req.user?.id) {
    return res.status(401).json({ error: "Please log in to RAZA AI first." });
  }

  const appSecret = getMetaAppSecret();
  if (!APP_ID || !appSecret) {
    return res.status(500).json({
      error: "Meta App ID or App Secret is not configured on the server."
    });
  }

  let redirectUri;
  try { redirectUri = getRedirectUri(); }
  catch (error) { return res.status(500).json({ error: error.message }); }

  const state = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  try {
    await supabaseRequest("meta_oauth_states", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        state_hash: hashState(state),
        user_id: req.user.id,
        expires_at: expiresAt
      })
    });

    const authUrl = new URL(`https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`);
    authUrl.searchParams.set("client_id", APP_ID);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("state", state);
    const loginConfigId = process.env.META_LOGIN_CONFIG_ID;
    if (loginConfigId) {
      // Facebook Login for Business: requested permissions are configured in Meta.
      authUrl.searchParams.set("config_id", loginConfigId);
    } else {
      // Standard Facebook Login fallback.
      authUrl.searchParams.set(
        "scope",
        "pages_show_list,pages_manage_metadata,pages_read_engagement,pages_manage_posts,business_management,pages_manage_engagement,pages_messaging"
      );
    }

    return res.status(200).json({ success: true, authUrl: authUrl.toString() });
  } catch (error) {
    console.error("Meta OAuth start error:", error);
    // Return a safe diagnostic to help troubleshoot configuration/database failures.
    return res.status(500).json({
      error: "Could not start secure Facebook login.",
      diagnostic: error?.message || "Unknown server error."
    });
  }
}

async function handleCallback(req, res) {
  const query = new URL(req.url, "https://localhost").searchParams;
  const code = query.get("code");
  const state = query.get("state");
  const metaError = query.get("error");

  if (metaError) {
    return res.redirect(302, appHome("error", { reason: "login_cancelled" }));
  }
  if (!code || !state || !/^[a-f0-9]{64}$/.test(state)) {
    return res.status(400).send("Facebook connection could not be verified. Please start again from RAZA AI.");
  }

  const appSecret = getMetaAppSecret();
  if (!APP_ID || !appSecret) {
    return res.status(500).send("Meta App ID or App Secret is not configured.");
  }

  let callbackStage = "validate_oauth_state";
  try {
    // Consume the one-time OAuth state to prevent login CSRF and replay.
    const stateParams = new URLSearchParams({
      state_hash: `eq.${hashState(state)}`,
      expires_at: `gt.${new Date().toISOString()}`,
      select: "user_id"
    });
    const consumed = await supabaseRequest(
      `meta_oauth_states?${stateParams.toString()}`,
      { method: "DELETE", headers: { Prefer: "return=representation" } }
    );

    const owner = consumed?.[0]?.user_id;
    if (!owner) {
      return res.status(400).send("Facebook login expired or was already used. Return to RAZA AI and try again.");
    }

    const redirectUri = getRedirectUri();
    callbackStage = "exchange_authorization_code";
    console.info("Facebook OAuth callback diagnostics:", {
      stage: callbackStage,
      appIdMatchesConfiguredApp: APP_ID === "2246703162543052",
      appSecretPresent: Boolean(appSecret),
      appSecretLength: appSecret.length,
      redirectUriMatchesExpected: redirectUri === "https://raza-ai-business-manager.vercel.app/api/router?handler=facebook-oauth&action=callback"
    });
    const shortToken = await graphGet("oauth/access_token", {
      client_id: APP_ID,
      client_secret: appSecret,
      redirect_uri: redirectUri,
      code
    });
    console.info("Facebook OAuth stage completed:", {
      stage: callbackStage,
      accessTokenReceived: Boolean(shortToken?.access_token)
    });

    callbackStage = "exchange_long_lived_token";
    const longToken = await graphGet("oauth/access_token", {
      grant_type: "fb_exchange_token",
      client_id: APP_ID,
      client_secret: appSecret,
      fb_exchange_token: shortToken.access_token
    });
    console.info("Facebook OAuth stage completed:", {
      stage: callbackStage,
      accessTokenReceived: Boolean(longToken?.access_token)
    });

    callbackStage = "check_granted_permissions";
    const permissionResult = await graphGet("me/permissions", {
      access_token: longToken.access_token
    });
    const grantedPermissions = (permissionResult.data || [])
      .filter(item => item.status === "granted")
      .map(item => item.permission);
    const missingPagePermissions = ["pages_show_list", "pages_manage_metadata", "pages_read_engagement", "pages_manage_posts", "business_management", "pages_manage_engagement", "pages_messaging"]
      .filter(permission => !grantedPermissions.includes(permission));
    console.info("Facebook OAuth permissions diagnostic:", {
      grantedPermissions,
      missingPagePermissions
    });
    if (missingPagePermissions.length > 0) {
      return res.redirect(302, appHome("error", {
        reason: "permissions_missing",
        missing: missingPagePermissions.join(",")
      }));
    }

    callbackStage = "fetch_business_owned_pages";
    const pages = await graphGetAllPages(`${TARGET_BUSINESS_ID}/owned_pages`, {
      fields: "id,name,access_token,tasks",
      limit: "100",
      access_token: longToken.access_token
    });
    const returnedPages = (pages?.data || []).map(item => ({
      id: String(item.id || ""),
      name: String(item.name || ""),
      tasks: Array.isArray(item.tasks) ? item.tasks : [],
      hasPageAccessToken: Boolean(item.access_token)
    }));
    console.info("Facebook OAuth pages diagnostic:", {
      pageCount: returnedPages.length,
      pageRequestCount: pages.pageCount,
      pageSearchLimitReached: pages.hasMore,
      targetPageName: TARGET_PAGE_NAME,
      targetBusinessIdConfigured: Boolean(TARGET_BUSINESS_ID),
      targetPageIdConfigured: Boolean(TARGET_PAGE_ID),
      returnedPages
    });

    const normalizePageName = value => String(value || "").trim().toLocaleLowerCase();
    const page = (pages.data || []).find(item => {
      if (TARGET_PAGE_ID) return String(item.id) === TARGET_PAGE_ID;
      return normalizePageName(item.name) === normalizePageName(TARGET_PAGE_NAME);
    });
    if (!page) {
      const reason = pages.hasMore ? "page_search_limit" : "page_not_available";
      return res.redirect(302, appHome("error", {
        reason,
        page_count: returnedPages.length
      }));
    }
    if (!page.access_token) {
      return res.redirect(302, appHome("error", { reason: "page_token_missing" }));
    }

    callbackStage = "encrypt_page_token";
    const encryptedToken = encryptPageToken(page.access_token);
    console.info("Facebook OAuth stage completed:", { stage: callbackStage });

    callbackStage = "save_page_connection";
    await supabaseRequest("meta_page_connections?on_conflict=user_id,page_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        user_id: owner,
        page_id: String(page.id),
        page_name: page.name || "The Beauty Vault",
        ...encryptedToken,
        granted_scopes: grantedPermissions,
        connected_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
    });
    console.info("Facebook OAuth stage completed:", {
      stage: callbackStage,
      pageId: String(page.id),
      pageName: page.name || "The Beauty Vault"
    });

    return res.redirect(302, appHome("connected", { page: page.name || "The Beauty Vault" }));
  } catch (error) {
    console.error("Facebook OAuth callback error at stage:", callbackStage, error);
    return res.redirect(302, appHome("error", { reason: callbackStage === "encrypt_page_token" ? "server_encryption_configuration" : "connection_failed" }));
  }
}

async function getStatus(req, res) {
  if (!req.user?.id) return res.status(401).json({ error: "Please log in first." });

  try {
    const params = new URLSearchParams({
      select: "page_id,page_name,connected_at,granted_scopes",
      user_id: `eq.${req.user.id}`,
      limit: TARGET_PAGE_ID ? "1" : "20"
    });
    // When no Page ID is configured, the OAuth callback matches by Page name.
    // The status endpoint must use the same rule instead of filtering page_id=eq.
    if (TARGET_PAGE_ID) params.set("page_id", `eq.${TARGET_PAGE_ID}`);
    const rows = await supabaseRequest(`meta_page_connections?${params.toString()}`);
    const normalizePageName = value => String(value || "").trim().toLocaleLowerCase();
    const page = (rows || []).find(item => {
      if (TARGET_PAGE_ID) return String(item.page_id) === TARGET_PAGE_ID;
      return normalizePageName(item.page_name) === normalizePageName(TARGET_PAGE_NAME);
    });
    return res.status(200).json({
      success: true,
      connected: Boolean(page),
      page: page ? {
        id: page.page_id,
        name: page.page_name,
        connectedAt: page.connected_at,
        permissions: page.granted_scopes || []
      } : null
    });
  } catch (error) {
    console.error("Facebook status error:", error);
    return res.status(500).json({ error: "Could not check Facebook connection status." });
  }
}

export default async function handler(req, res) {
  const action = getAction(req);

  if (action === "callback" && req.method === "GET") {
    return handleCallback(req, res);
  }
  if (action === "start" && req.method === "POST") {
    return startOAuth(req, res);
  }
  if (action === "status" && req.method === "GET") {
    return getStatus(req, res);
  }

  return res.status(405).json({ error: "Unsupported Facebook OAuth action." });
}

