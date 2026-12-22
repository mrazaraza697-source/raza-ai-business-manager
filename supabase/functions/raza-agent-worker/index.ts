import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const jsonHeaders = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const clean = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "POST required" }), { status: 405, headers: jsonHeaders });

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return new Response(JSON.stringify({ error: "Worker configuration missing" }), { status: 503, headers: jsonHeaders });

  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: config, error: configError } = await db.rpc("raza_agent_worker_config");
  const cronSecret = config?.cron_secret;
  if (configError || !cronSecret) return new Response(JSON.stringify({ error: "Worker authentication configuration unavailable" }), { status: 503, headers: jsonHeaders });
  if (req.headers.get("x-raza-agent-secret") !== cronSecret) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: jsonHeaders });

  const now = new Date().toISOString();
  const { data: jobs, error } = await db.from("agent_jobs")
    .select("id,user_id,title,objective,plan,requires_approval,approved_at,attempts")
    .eq("status", "queued").lte("run_at", now).order("run_at").limit(5);
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: jsonHeaders });

  const processed: Array<{ id: string; status: string; created?: number }> = [];
  for (const job of jobs ?? []) {
    const { data: claim, error: claimError } = await db.from("agent_jobs").update({
      status: "running", started_at: now, attempts: (job.attempts || 0) + 1, updated_at: now
    }).eq("id", job.id).eq("status", "queued").select("id").maybeSingle();
    if (claimError) return new Response(JSON.stringify({ error: "Could not claim queued job: " + claimError.message }), { status: 500, headers: jsonHeaders });
    if (!claim) continue;

    try {
      const existingSteps = Array.isArray(job.plan?.steps) ? job.plan.steps : [];
      if (job.approved_at && existingSteps.length > 0) {
        if (existingSteps.length > 20) throw new Error("Approved plan exceeds the 20-step execution limit.");
        const createdTaskIds: string[] = [];
        for (let index = 0; index < existingSteps.length; index++) {
          const step = existingSteps[index];
          const taskTitle = clean(step?.task, 180);
          if (!taskTitle) throw new Error(`Approved step ${index + 1} has no valid task title.`);
          const description = clean(step?.details || step?.description || `Approved AI plan step for: ${job.title}`, 3000);
          const allowedActions = ["prepare_brief", "prioritize_tasks", "draft_schedule", "create_checklist"];
          const actionType = allowedActions.includes(step?.action_type) ? step.action_type : "prepare_brief";
          const inserted = await db.from("tasks").upsert({
            user_id: job.user_id,
            title: taskTitle,
            description,
            status: "pending",
            agent_job_id: job.id,
            agent_step_index: index,
            execution_status: "queued",
            action_type: actionType
          }, { onConflict: "agent_job_id,agent_step_index", ignoreDuplicates: true }).select("id").maybeSingle();
          if (inserted.error) throw inserted.error;
          let taskId = inserted.data?.id;
          if (!taskId) {
            const { data: existing, error: lookupError } = await db.from("tasks")
              .select("id").eq("agent_job_id", job.id).eq("agent_step_index", index).maybeSingle();
            if (lookupError || !existing?.id) throw lookupError || new Error("Could not verify an existing task after retry.");
            taskId = existing.id;
          }
          const { data: taskRecord, error: taskLookupError } = await db.from("tasks")
            .select("id,title,description,execution_status,execution_attempts")
            .eq("id", taskId).eq("user_id", job.user_id).maybeSingle();
          if (taskLookupError || !taskRecord) throw taskLookupError || new Error("Created task could not be loaded for execution.");
          if (taskRecord.execution_status !== "completed") {
            const attempt = (taskRecord.execution_attempts || 0) + 1;
            const { error: startError } = await db.from("tasks").update({
              execution_status: "running", execution_attempts: attempt,
              execution_started_at: new Date().toISOString(), execution_error: null
            }).eq("id", taskId).eq("user_id", job.user_id);
            if (startError) throw startError;
            try {
              let context = "";
              if (actionType === "prioritize_tasks" || actionType === "draft_schedule") {
                const { data: currentTasks, error: currentTasksError } = await db.from("tasks")
                  .select("title,description,status,due_date")
                  .eq("user_id", job.user_id).order("created_at", { ascending: false }).limit(40);
                if (currentTasksError) throw currentTasksError;
                context = "CURRENT SAVED TASKS (use only these facts):\\n" + JSON.stringify(currentTasks || []);
              }
              const actionInstructions: Record<string, string> = {
                prepare_brief: "Prepare a concise, actionable internal work brief with assumptions and missing information clearly marked.",
                prioritize_tasks: "Analyze the supplied saved task list. Prioritize it using urgent/important categories. Do not invent due dates or facts.",
                draft_schedule: "Create a realistic draft schedule from the supplied saved task list and due dates. Mark assumptions and do not invent availability.",
                create_checklist: "Create a practical step-by-step internal checklist with completion criteria."
              };
              const executionPrompt = `You are RAZA TECH AI performing a safe internal preparation action.\\nAction: ${actionType}\\nInstruction: ${actionInstructions[actionType]}\\nJob: ${job.title}\\nOwner objective: ${job.objective}\\nTask: ${taskRecord.title}\\nTask details: ${taskRecord.description || ""}\\n${context}\\nReturn a useful private work product in plain text. Do not claim external actions, messages, posts, purchases, file changes, or account changes were performed. If information is missing, state it clearly.`;
              const aiResponse = await fetch("https://raza-ai-business-manager.vercel.app/api/agent-gemini", {
                method: "POST",
                headers: { "Content-Type": "application/json", "x-raza-worker-key": serviceKey },
                body: JSON.stringify({ prompt: executionPrompt })
              });
              const aiData = await aiResponse.json().catch(() => ({}));
              if (!aiResponse.ok || !aiData.success) {
                const executionError = new Error(aiData.error || "Internal task execution failed.") as Error & { retryable?: boolean };
                executionError.retryable = [408, 425, 429, 500, 502, 503, 504].includes(aiResponse.status);
                throw executionError;
              }
              const workProduct = clean(aiData.text, 12000);
              if (!workProduct) throw new Error("AI returned an empty internal work product.");
              const { error: finishTaskError } = await db.from("tasks").update({
                status: "completed",
                execution_status: "completed", execution_result: workProduct,
                execution_error: null, execution_completed_at: new Date().toISOString()
              }).eq("id", taskId).eq("user_id", job.user_id);
              if (finishTaskError) throw finishTaskError;
            } catch (executionError) {
              const errorMessage = executionError instanceof Error ? executionError.message : "Unknown internal execution error";
              await db.from("tasks").update({
                execution_status: "failed", execution_error: errorMessage.slice(0, 800)
              }).eq("id", taskId).eq("user_id", job.user_id);
              throw executionError;
            }
          }
          createdTaskIds.push(taskId);
        }
        const summary = `Approved plan processed. ${createdTaskIds.length} private internal work product(s) prepared and saved in My Tasks. No external business actions were executed. Task IDs: ${createdTaskIds.join(", ")}`;
        const { error: finishError } = await db.from("agent_jobs").update({
          status: "completed", result: summary, completed_at: new Date().toISOString(),
          last_error: null, updated_at: new Date().toISOString()
        }).eq("id", job.id).eq("status", "running");
        if (finishError) throw finishError;
        processed.push({ id: job.id, status: "completed", created: createdTaskIds.length });
        continue;
      }

      if (existingSteps.length > 0) {
        const { error: approvalStateError } = await db.from("agent_jobs").update({
          status: "awaiting_approval", requires_approval: true,
          result: job.plan?.summary || "Plan ready for owner review.", updated_at: new Date().toISOString()
        }).eq("id", job.id);
        if (approvalStateError) throw approvalStateError;
        processed.push({ id: job.id, status: "awaiting_approval" });
        continue;
      }

      const prompt = `You are RAZA TECH AI. Create a practical business execution plan for the owner's request.
Return ONLY valid JSON in this exact shape:
{"summary":"short summary","steps":[{"task":"clear task title, max 180 characters","details":"specific instructions, max 3000 characters","action_type":"prepare_brief|prioritize_tasks|draft_schedule|create_checklist"}],"questions":[],"completion_criteria":["..."]}
Create 1 to 12 concrete internal business tasks. Each step must be something that can safely be added to the owner's private My Tasks list. For each step choose exactly one action_type from prepare_brief, prioritize_tasks, draft_schedule, create_checklist. These actions only prepare private text work products; they never send, publish, edit external accounts, alter files, spend money, or contact anyone.
Do not publish, send messages, send emails, spend money, make purchases, delete data, change accounts, access external services, or claim any external action was done. Do not create a step that attempts those actions. Do not invent prices, stock, dates, customer details, or facts.
Job title: ${job.title}
Owner objective: ${job.objective}
`;
      const aiResponse = await fetch("https://raza-ai-business-manager.vercel.app/api/agent-gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-raza-worker-key": serviceKey },
        body: JSON.stringify({ prompt })
      });
      const aiData = await aiResponse.json().catch(() => ({}));
      if (!aiResponse.ok || !aiData.success) {
        const proxyError = new Error(aiData.error || "Gemini proxy request failed.") as Error & { retryable?: boolean };
        proxyError.retryable = [408, 425, 429, 500, 502, 503, 504].includes(aiResponse.status);
        throw proxyError;
      }
      const raw = String(aiData.text || "").trim();
      let plan: any;
      try { plan = JSON.parse(raw); } catch { throw new Error("Gemini returned invalid JSON; no task was executed."); }
      if (!plan || !Array.isArray(plan.steps) || plan.steps.length < 1 || plan.steps.length > 12) {
        throw new Error("Gemini plan must contain between 1 and 12 task steps.");
      }
      plan.steps = plan.steps.map((step: any, index: number) => {
        const task = clean(step?.task, 180);
        const details = clean(step?.details, 3000);
        if (!task) throw new Error(`Gemini step ${index + 1} has no task title.`);
        const allowedActions = ["prepare_brief", "prioritize_tasks", "draft_schedule", "create_checklist"];
        const action_type = allowedActions.includes(step?.action_type) ? step.action_type : "prepare_brief";
        return { task, details, action_type };
      });
      plan.summary = clean(plan.summary || "AI plan ready for owner review.", 1000);
      const { error: savePlanError } = await db.from("agent_jobs").update({
        status: "awaiting_approval", requires_approval: true, plan,
        result: plan.summary, last_error: null, updated_at: new Date().toISOString()
      }).eq("id", job.id);
      if (savePlanError) throw savePlanError;
      processed.push({ id: job.id, status: "awaiting_approval" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown worker error";
      const nextAttempt = (job.attempts || 0) + 1;
      const retryable = Boolean((error as Error & { retryable?: boolean })?.retryable) || error instanceof TypeError;
      const retryDelaysMs = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
      if (retryable && nextAttempt < 5) {
        const retryAt = new Date(Date.now() + retryDelaysMs[Math.min(nextAttempt - 1, retryDelaysMs.length - 1)]);
        const { error: retryError } = await db.from("agent_jobs").update({
          status: "queued",
          run_at: retryAt.toISOString(),
          last_error: message.slice(0, 800),
          updated_at: new Date().toISOString()
        }).eq("id", job.id).eq("status", "running");
        if (retryError) {
          await db.from("agent_jobs").update({
            status: "failed", last_error: (message + " | Retry scheduling failed: " + retryError.message).slice(0, 800),
            updated_at: new Date().toISOString()
          }).eq("id", job.id).eq("status", "running");
          processed.push({ id: job.id, status: "failed" });
        } else {
          processed.push({ id: job.id, status: "retry_scheduled" });
        }
      } else {
        await db.from("agent_jobs").update({
          status: "failed", last_error: message.slice(0, 800), updated_at: new Date().toISOString()
        }).eq("id", job.id).eq("status", "running");
        processed.push({ id: job.id, status: "failed" });
      }
    }
  }

  return new Response(JSON.stringify({
    success: true, checked: jobs?.length ?? 0, processed, checked_at: now
  }), { headers: jsonHeaders });
});
