import { createHash, randomBytes } from "node:crypto";

function config() {
  const url = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) throw new Error("Supabase server configuration is missing.");
  return { url, key };
}

async function db(path, options = {}) {
  const { url, key } = config();
  const headers = { apikey: key, "Content-Type": "application/json", ...(options.headers || {}) };
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
  const response = await fetch(`${url}/rest/v1/${path}`, { ...options, headers });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
  if (!response.ok) {
    const message = data && typeof data === "object" ? data.message || data.details || "" : "";
    throw new Error(`Database request failed (${response.status})${message ? ": " + String(message).slice(0, 160) : ""}`);
  }
  return data;
}

function clean(value, max) {
  return String(value || "").trim().slice(0, max);
}

function digest(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function noStore(res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
}

const pairAttempts = new Map();
const pairRequestAttempts = new Map();
const heartbeatAttempts = new Map();

function allow(map, key, limit, windowMs) {
  const now = Date.now();
  if (map.size > 1000) {
    for (const [entryKey, entry] of map) {
      if (now - entry.start >= windowMs) map.delete(entryKey);
    }
  }
  const item = map.get(key);
  if (!item || now - item.start >= windowMs) {
    map.set(key, { start: now, count: 1 });
    return true;
  }
  item.count += 1;
  return item.count <= limit;
}

function requestAddress(req) {
  return clean(req.socket?.remoteAddress || req.headers["x-real-ip"] || "unknown", 100);
}

export default async function handler(req, res) {
  const action = clean(req.query?.action, 40);
  const userId = req.user?.id;

  try {
    if (action === "complete") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });
      noStore(res);
      const token = clean(req.headers["x-raza-device-token"], 200);
      if (token.length < 32) return res.status(401).json({ error: "Device authentication required." });
      const tokenHash = digest(token);
      const deviceQ = new URLSearchParams({ select: "id", token_hash: `eq.${tokenHash}`, status: "eq.active", limit: "1" });
      const deviceRows = await db(`agent_devices?${deviceQ}`);
      const device = deviceRows?.[0];
      if (!device) return res.status(401).json({ error: "Device credential is invalid or revoked." });
      const commandId = clean(req.body?.command_id, 64);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(commandId)) {
        return res.status(400).json({ error: "Valid command_id required." });
      }
      const outcome = req.body?.outcome === "failed" ? "failed" : "completed";
      let result = null;
      let errorText = null;
      if (outcome === "completed") {
        const value = req.body?.result;
        if (!value || typeof value !== "object" || Array.isArray(value) ||
            typeof value.folderName !== "string" || value.folderName.length > 255 ||
            !Number.isInteger(value.count) || value.count < 0 || value.count > 100 ||
            typeof value.truncated !== "boolean" || !Array.isArray(value.items) || value.items.length > 100) {
          return res.status(400).json({ error: "Metadata result format is invalid." });
        }
        const items = [];
        for (const item of value.items) {
          if (!item || typeof item.name !== "string" || item.name.length > 255 ||
              !["File","Folder","Other"].includes(item.type) ||
              !(item.sizeBytes === null || (Number.isSafeInteger(item.sizeBytes) && item.sizeBytes >= 0)) ||
              typeof item.modifiedAt !== "string" || item.modifiedAt.length > 40 ||
              !Number.isFinite(Date.parse(item.modifiedAt))) {
            return res.status(400).json({ error: "Metadata item format is invalid." });
          }
          items.push({ name: item.name, type: item.type, sizeBytes: item.sizeBytes, modifiedAt: item.modifiedAt });
        }
        result = { folderName: value.folderName, count: value.count, truncated: value.truncated, items };
        if (Buffer.byteLength(JSON.stringify(result), "utf8") > 24000) return res.status(413).json({ error: "Metadata result is too large." });
      } else {
        errorText = clean(req.body?.error || "Device could not complete the approved request.", 500);
      }
      const completeQ = new URLSearchParams({
        id: `eq.${commandId}`,
        device_id: `eq.${device.id}`,
        status: "eq.running",
        expires_at: `gt.${new Date().toISOString()}`
      });
      const updated = await db(`agent_device_commands?${completeQ}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: outcome, result, error: errorText, completed_at: new Date().toISOString() })
      });
      if (!updated?.length) return res.status(409).json({ error: "Command is expired, already completed, or no longer available." });

      // Keep the originating My Tasks record in sync with the verified device result.
      const completedCommand = updated[0];
      const linkedTaskId = clean(completedCommand.payload?.task_id, 64);
      let taskSynced = false;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(linkedTaskId) &&
          completedCommand.user_id) {
        const taskQ = new URLSearchParams({
          id: `eq.${linkedTaskId}`,
          user_id: `eq.${completedCommand.user_id}`,
          action_type: "eq.request_device_metadata",
          execution_status: "eq.awaiting_approval"
        });
        const taskUpdate = outcome === "completed"
          ? {
              status: "completed",
              execution_status: "completed",
              execution_result: "Windows folder metadata task completed. " + JSON.stringify(result),
              execution_error: null,
              execution_completed_at: new Date().toISOString()
            }
          : {
              execution_status: "failed",
              execution_error: errorText || "Windows device task failed.",
              execution_completed_at: new Date().toISOString()
            };
        const synced = await db(`tasks?${taskQ}`, {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(taskUpdate)
        });
        taskSynced = Boolean(synced?.length);
      }
      return res.status(200).json({ success: true, status: outcome, task_synced: taskSynced });
    }
    if (action === "pair-request") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });


    if (!userId) return res.status(401).json({ error: "Please log in first." });
      noStore(res);
      if (!allow(pairRequestAttempts, userId, 5, 10 * 60 * 1000)) {
        res.setHeader("Retry-After", "600");
        return res.status(429).json({ error: "Too many pairing codes requested. Wait 10 minutes." });
      }

      // Invalidate earlier unconsumed codes for this owner before issuing a fresh one.
      const invalidateQ = new URLSearchParams({ user_id: `eq.${userId}`, consumed_at: "is.null" });
      await db(`agent_pairing_codes?${invalidateQ}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ consumed_at: new Date().toISOString() })
      });

      const code = randomBytes(24).toString("base64url");
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      await db("agent_pairing_codes", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ code_hash: digest(code), user_id: userId, expires_at: expiresAt })
      });
      return res.status(201).json({
        success: true,
        pairing_code: code,
        expires_at: expiresAt,
        instructions: "Enter this one-time code in the RAZA TECH AI Windows companion. It expires in 5 minutes."
      });
    }

    if (action === "pair-exchange") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });
      noStore(res);
      if (!allow(pairAttempts, requestAddress(req), 12, 60 * 1000)) {
        res.setHeader("Retry-After", "60");
        return res.status(429).json({ error: "Too many pairing attempts. Wait one minute." });
      }

      const code = clean(req.body?.code, 100);
      const deviceName = clean(req.body?.device_name, 100);
      const version = clean(req.body?.agent_version || "0.1.0", 40);
      if (code.length < 24 || !deviceName) {
        return res.status(400).json({ error: "A valid pairing code and device name are required." });
      }

      const codeHash = digest(code);
      const lookupQ = new URLSearchParams({
        select: "code_hash,user_id,expires_at,consumed_at",
        code_hash: `eq.${codeHash}`,
        limit: "1"
      });
      const candidates = await db(`agent_pairing_codes?${lookupQ}`);
      const candidate = candidates?.[0];
      if (!candidate || candidate.consumed_at || new Date(candidate.expires_at).getTime() <= Date.now()) {
        return res.status(401).json({ error: "Pairing code is invalid, expired, or already used." });
      }

      // Conditional update makes a code single-use even if two exchanges race.
      const consumeQ = new URLSearchParams({
        code_hash: `eq.${codeHash}`,
        consumed_at: "is.null",
        expires_at: `gt.${new Date().toISOString()}`
      });
      const consumed = await db(`agent_pairing_codes?${consumeQ}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ consumed_at: new Date().toISOString() })
      });
      if (!consumed?.length) return res.status(401).json({ error: "Pairing code is invalid, expired, or already used." });

      const deviceToken = randomBytes(32).toString("base64url");
      const devices = await db("agent_devices", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          user_id: candidate.user_id,
          device_name: deviceName,
          platform: "windows",
          agent_version: version,
          token_hash: digest(deviceToken),
          status: "active",
          capabilities: ["filesystem.read_metadata"]
        })
      });
      const device = devices?.[0];
      if (!device?.id) throw new Error("Device registration did not return a device record.");

      return res.status(201).json({
        success: true,
        device_id: device.id,
        device_token: deviceToken,
        capabilities: device.capabilities,
        message: "Device paired. Store this token securely; it will not be shown again."
      });
    }

    if (action === "heartbeat") {
      if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });
      noStore(res);
      const token = clean(req.headers["x-raza-device-token"], 200);
      if (token.length < 32) return res.status(401).json({ error: "Device authentication required." });
      const tokenHash = digest(token);
      if (!allow(heartbeatAttempts, tokenHash, 30, 60 * 1000)) {
        res.setHeader("Retry-After", "60");
        return res.status(429).json({ error: "Heartbeat rate limit reached." });
      }

      const findQ = new URLSearchParams({
        select: "id,user_id,device_name,status,capabilities,agent_version",
        token_hash: `eq.${tokenHash}`,
        status: "eq.active",
        limit: "1"
      });
      const rows = await db(`agent_devices?${findQ}`);
      const device = rows?.[0];
      if (!device) return res.status(401).json({ error: "Device credential is invalid or revoked." });

      const updateQ = new URLSearchParams({ id: `eq.${device.id}`, status: "eq.active" });
      await db(`agent_devices?${updateQ}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ last_seen_at: new Date().toISOString(), agent_version: clean(req.body?.agent_version || device.agent_version, 40) })
      });
      const pendingQ = new URLSearchParams({
        select: "id,command_type,expires_at",
        device_id: `eq.${device.id}`,
        status: "eq.approved",
        expires_at: `gt.${new Date().toISOString()}`,
        order: "created_at.asc",
        limit: "1"
      });
      let commands = [];
      try {
        const pending = await db(`agent_device_commands?${pendingQ}`);
        if (pending?.[0]) {
          const candidate = pending[0];
          const claimQ = new URLSearchParams({
            id: `eq.${candidate.id}`,
            device_id: `eq.${device.id}`,
            status: "eq.approved",
            expires_at: `gt.${new Date().toISOString()}`
          });
          const claimed = await db(`agent_device_commands?${claimQ}`, {
            method: "PATCH",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify({ status: "running", claimed_at: new Date().toISOString() })
          });
          if (claimed?.length) commands = [{ id: claimed[0].id, type: claimed[0].command_type, expires_at: claimed[0].expires_at }];
        }
      } catch (queueError) {
        // Keep existing pairing/heartbeat healthy until the additive queue migration is applied.
        console.error("Device command queue unavailable:", queueError?.message || "Unknown error");
      }
      return res.status(200).json({
        success: true,
        device_id: device.id,
        status: "online",
        capabilities: device.capabilities,
        commands
      });
    }

    if (!userId) return res.status(401).json({ error: "Please log in first." });

    if (action === "request-metadata" && req.method === "POST") {
      noStore(res);
      const deviceId = clean(req.body?.device_id, 64);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(deviceId)) {
        return res.status(400).json({ error: "Valid device_id required." });
      }
      const deviceQ = new URLSearchParams({ select: "id", id: `eq.${deviceId}`, user_id: `eq.${userId}`, status: "eq.active", limit: "1" });
      const owned = await db(`agent_devices?${deviceQ}`);
      if (!owned?.length) return res.status(404).json({ error: "Active device not found." });
      const created = await db("agent_device_commands", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ user_id: userId, device_id: deviceId, command_type: "list_folder_metadata", payload: {}, status: "pending_approval", expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString() })
      });
      return res.status(201).json({ success: true, command: created?.[0] || null, message: "Request created. Owner approval is required before the Windows device can receive it." });
    }

    if (action === "approve-command" && req.method === "POST") {
      noStore(res);
      const commandId = clean(req.body?.command_id, 64);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(commandId)) return res.status(400).json({ error: "Valid command_id required." });
      const q = new URLSearchParams({ id: `eq.${commandId}`, user_id: `eq.${userId}`, status: "eq.pending_approval", expires_at: `gt.${new Date().toISOString()}` });
      const updated = await db(`agent_device_commands?${q}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status: "approved", approved_at: new Date().toISOString() }) });
      if (!updated?.length) return res.status(409).json({ error: "Request expired or is no longer awaiting approval." });
      return res.status(200).json({ success: true, command: updated[0] });
    }

    if (action === "reject-command" && req.method === "POST") {
      noStore(res);
      const commandId = clean(req.body?.command_id, 64);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(commandId)) return res.status(400).json({ error: "Valid command_id required." });
      const q = new URLSearchParams({ id: `eq.${commandId}`, user_id: `eq.${userId}`, status: "eq.pending_approval" });
      const updated = await db(`agent_device_commands?${q}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status: "rejected", completed_at: new Date().toISOString() }) });
      if (!updated?.length) return res.status(404).json({ error: "Pending request not found." });
      return res.status(200).json({ success: true, status: "rejected" });
    }

    if (action === "commands" && req.method === "GET") {
      noStore(res);
      const q = new URLSearchParams({ select: "id,device_id,command_type,status,result,error,created_at,approved_at,claimed_at,completed_at,expires_at", user_id: `eq.${userId}`, order: "created_at.desc", limit: "20" });
      const commands = await db(`agent_device_commands?${q}`);
      return res.status(200).json({ success: true, commands: commands || [] });
    }

    if (action === "list" && req.method === "GET") {
      noStore(res);
      const q = new URLSearchParams({
        select: "id,device_name,platform,agent_version,status,capabilities,last_seen_at,created_at,revoked_at",
        user_id: `eq.${userId}`,
        order: "created_at.desc",
        limit: "20"
      });
      const devices = await db(`agent_devices?${q}`);
      return res.status(200).json({ success: true, devices: devices || [] });
    }

    if (action === "revoke" && req.method === "POST") {
      noStore(res);
      const id = clean(req.body?.device_id, 64);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
        return res.status(400).json({ error: "Valid device_id required." });
      }
      const q = new URLSearchParams({ id: `eq.${id}`, user_id: `eq.${userId}`, status: "eq.active" });
      const updated = await db(`agent_devices?${q}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "revoked", revoked_at: new Date().toISOString() })
      });
      if (!updated?.length) return res.status(404).json({ error: "Active device not found." });
      return res.status(200).json({ success: true, status: "revoked" });
    }

    return res.status(405).json({ error: "Unsupported device action or method." });
  } catch (error) {
    console.error("Device control error:", error?.message || "Unknown error");
    return res.status(500).json({ error: "Device control request failed." });
  }
}
