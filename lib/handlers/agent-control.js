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
    throw new Error(`Database request failed (${response.status})${message ? ": " + String(message).slice(0, 180) : ""}`);
  }
  return data;
}

function safe(value, max) {
  return String(value || "").trim().slice(0, max);
}

export default async function handler(req, res) {
  const userId = req.user?.id;
  if (!userId) return res.status(401).json({ error: "Please log in first." });
  try {
    if (req.method === "GET" && req.query?.action === "list") {
      const q = new URLSearchParams({
        select: "id,title,objective,status,plan,result,requires_approval,approved_at,created_at,updated_at,last_error",
        user_id: `eq.${userId}`, order: "created_at.desc", limit: "30"
      });
      const jobs = await db(`agent_jobs?${q}`);
      return res.status(200).json({ success: true, jobs: jobs || [] });
    }

    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });
    const action = safe(req.query?.action, 30);

    if (action === "create") {
      const title = safe(req.body?.title, 180);
      const objective = safe(req.body?.objective, 6000);
      if (!title || !objective) return res.status(400).json({ error: "Task title aur objective zaroori hain." });
      const runAt = req.body?.run_at ? new Date(req.body.run_at) : new Date();
      if (Number.isNaN(runAt.getTime())) return res.status(400).json({ error: "Invalid run time." });
      const rows = await db("agent_jobs", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          user_id: userId, title, objective, run_at: runAt.toISOString(),
          status: "queued", plan: {}, requires_approval: true, attempts: 0
        })
      });
      return res.status(201).json({ success: true, job: rows?.[0] || null });
    }

    const jobId = safe(req.body?.job_id, 64);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) {
      return res.status(400).json({ error: "Valid job_id required." });
    }

    const findQ = new URLSearchParams({
      select: "id,user_id,status,plan,approved_at",
      id: `eq.${jobId}`, user_id: `eq.${userId}`, limit: "1"
    });
    const rows = await db(`agent_jobs?${findQ}`);
    const job = rows?.[0];
    if (!job) return res.status(404).json({ error: "Job not found." });

    if (action === "approve") {
      if (job.status !== "awaiting_approval" && job.status !== "planned") {
        return res.status(409).json({ error: "This job is not waiting for approval." });
      }
      const steps = Array.isArray(job.plan?.steps) ? job.plan.steps : [];
      if (!steps.length || steps.length > 20) return res.status(409).json({ error: "Job plan is empty or too large; regenerate it." });
      const q = new URLSearchParams({ id: `eq.${jobId}`, user_id: `eq.${userId}`, status: `in.(awaiting_approval,planned)` });
      const updated = await db(`agent_jobs?${q}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          status: "queued", approved_at: new Date().toISOString(),
          approved_by: userId, rejected_at: null, last_error: null, updated_at: new Date().toISOString()
        })
      });
      if (!updated?.length) return res.status(409).json({ error: "Approval was not saved; refresh the job list." });
      return res.status(200).json({ success: true, status: "queued", message: "Approved. Worker will create the tasks shortly." });
    }

    if (action === "reject") {
      if (!["awaiting_approval", "planned"].includes(job.status)) {
        return res.status(409).json({ error: "This job is not waiting for a decision." });
      }
      const q = new URLSearchParams({ id: `eq.${jobId}`, user_id: `eq.${userId}`, status: `in.(awaiting_approval,planned)` });
      const updated = await db(`agent_jobs?${q}`, {
        method: "PATCH", headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "cancelled", rejected_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      });
      if (!updated?.length) return res.status(409).json({ error: "Reject was not saved; refresh the job list." });
      return res.status(200).json({ success: true, status: "cancelled" });
    }

    return res.status(400).json({ error: "Unsupported agent action." });
  } catch (error) {
    console.error("Agent control error:", error?.message || "Unknown error");
    return res.status(500).json({ error: "Agent control request failed." });
  }
}
