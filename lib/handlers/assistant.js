
import { generateGemini } from "./gemini-client.js";

async function runSafeTaskCommand(req, command) {
  const text = String(command || "").trim();
  const lower = text.toLowerCase();
  const auth = req.headers.authorization || "";
  const base = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || "";
  if (!base || !key || !auth.startsWith("Bearer ")) throw new Error("Secure task connection unavailable. Please sign in again.");
  const headers = { apikey: key, Authorization: auth, "Content-Type": "application/json" };
  const request = async (path, options = {}) => {
    const response = await fetch(base + "/rest/v1/" + path, { ...options, headers: { ...headers, ...(options.headers || {}) } });
    const raw = await response.text();
    const data = raw ? JSON.parse(raw) : null;
    if (!response.ok) throw new Error(data?.message || "Task request failed (" + response.status + ").");
    return data;
  };
  const isList = /\b(show|list|display|dikhao|batao|dekhna|dekh|mere tasks|my tasks)\b/i.test(lower) &&
    /\b(task|tasks|kaam)\b/i.test(lower);
  if (isList) {
    const q = new URLSearchParams({ select: "id,title,status,due_date", user_id: "eq." + req.user.id, order: "created_at.desc", limit: "30" });
    const rows = await request("tasks?" + q.toString());
    if (!rows?.length) return { text: "Tumhari task list abhi khaali hai.", action: "list_tasks", count: 0 };
    const lines = rows.map((t, i) => (i + 1) + ". " + t.title + " — " + (t.status || "pending") + (t.due_date ? " — due " + new Date(t.due_date).toLocaleString() : ""));
    return { text: "Tumhare latest tasks:\n" + lines.join("\n"), action: "list_tasks", count: rows.length };
  }
  const createMatch = text.match(/^(?:please\s+)?(?:add|create|make|save)\s+(?:a\s+)?task\s*[:\-]?\s*(.+)$/i) ||
    text.match(/^task\s+(?:banao|bana\s+do|add\s+karo|create\s+karo)\s*[:\-]?\s*(.+)$/i) ||
    text.match(/^(?:mere\s+liye\s+)?(?:ek\s+)?naya\s+task\s+(?:banao|bana\s+do)\s*[:\-]?\s*(.+)$/i);
  if (createMatch && createMatch[1].trim()) {
    const title = createMatch[1].trim().slice(0, 180);
    const rows = await request("tasks", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ user_id: req.user.id, title, description: "Created by voice/chat command in RAZA TECH AI.", status: "pending" })
    });
    return { text: "Task save ho gaya: " + (rows?.[0]?.title || title) + ". My Tasks refresh karne par nazar aayega.", action: "create_task", task_id: rows?.[0]?.id || null };
  }
  const statusMatch = text.match(/^(?:complete|finish|done|mark\s+done|task\s+complete\s+karo|ye\s+task\s+complete\s+karo)\s*[:\-]?\s*(.+)$/i) ||
    text.match(/^(.+)\s+(?:complete\s+karo|mukammal\s+karo|done\s+karo)$/i);
  if (statusMatch && statusMatch[1].trim()) {
    const wanted = statusMatch[1].trim().toLowerCase();
    const q = new URLSearchParams({ select: "id,title,status", user_id: "eq." + req.user.id, order: "created_at.desc", limit: "100" });
    const rows = await request("tasks?" + q.toString());
    const match = (rows || []).find(t => String(t.title || "").toLowerCase() === wanted) ||
      (rows || []).find(t => String(t.title || "").toLowerCase().includes(wanted));
    if (!match) return { text: "Is naam ka task nahi mila. Pehle 'mere tasks dikhao' bolo.", action: "task_not_found" };
    const qUpdate = new URLSearchParams({ id: "eq." + match.id, user_id: "eq." + req.user.id });
    await request("tasks?" + qUpdate.toString(), { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "completed" }) });
    return { text: "Task completed mark kar diya: " + match.title, action: "complete_task", task_id: match.id };
  }
  return null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed."
    });
  }
  if (!req.user || !req.user.id) {
    return res.status(401).json({
      error: "Unauthorized. Valid login required."
    });
  }
  try {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        error: "GEMINI_API_KEY is not configured on Vercel."
      });
    }

    const { prompt, message, task, businessInfo } = req.body || {};
    const userPrompt = String(prompt || message || "").trim();
    const safeAction = await runSafeTaskCommand(req, userPrompt);
    if (safeAction) return res.status(200).json({ success: true, ...safeAction, provider: "RAZA TECH AI task tools" });
    const incomingMessages = Array.isArray(req.body?.messages) ? req.body.messages.slice(-16) : [];
    const safeMessages = incomingMessages.map(item => ({
      role: item?.role === "assistant" || item?.role === "model" ? "model" : "user",
      parts: [{ text: String(item?.text || "").slice(0, 6000) }]
    })).filter(item => item.parts[0].text.trim());

    if (!userPrompt) {
      return res.status(400).json({
        error: "Please enter a prompt."
      });
    }

    if (userPrompt.length > 12000) {
      return res.status(400).json({
        error: "Prompt is too long."
      });
    }

    const requestedLanguage = req.body?.responseLanguage === "ur" ? "Urdu" : req.body?.responseLanguage === "en" ? "English" : "the language used in the user's latest message";
    const systemInstruction = `
You are RAZA TECH AI, the intelligent business assistant
inside RAZA AI BUSINESS MANAGER by RAZA TECHNOLOGIES AI.

TAGLINE: BUILD SMART. THINK BIG.

YOUR ROLE:
Act as a professional business strategist, marketing expert,
advertising copywriter, social media manager and business advisor.

YOUR PERSONALITY:
- Creative, confident, helpful and professional.
- Think like an experienced marketing professional.
- Give practical ideas, not generic advice.
- Help users save time and grow their businesses.
- Understand spoken Urdu, Urdu script, Roman Urdu and English.
- LANGUAGE IS A TOP PRIORITY: The latest user message has been detected as ${requestedLanguage}. Reply in that same language. For Urdu spoken or written in Urdu script, answer in natural Urdu script. For Roman Urdu, answer in Roman Urdu. For English, answer in English. Do not switch languages unless the user asks you to.
- Keep spoken answers in the same language as the text answer. Do not read Urdu text with an English voice when an Urdu voice is available.
- Answer the exact question first, naturally and briefly. Do not add unrelated marketing suggestions, forced brand mentions, slogans or emojis.
- Mention The Beauty Vault only when the user asks about it or the request is clearly about that business.
- Keep conversation context from the supplied message history; do not repeatedly ask for details already provided.
- When the user gives a clear instruction, take the most useful supported next step instead of asking unnecessary questions.
- If speech recognition produces unclear or incomplete words, politely ask the user to repeat only that phrase rather than guessing.
- Be honest about what you can access and what actions you have actually completed.

EMOTIONAL INTELLIGENCE AND HUMAN-CENTRED CONVERSATION:
- Notice the emotional tone expressed in the user's actual words (for example, frustration, worry, excitement, disappointment or urgency) without pretending to read minds.
- When the user appears frustrated or worried, acknowledge it briefly and respectfully before giving the practical next step. Do not overdo sympathy or use scripted emotional phrases.
- When the user is excited, celebrate proportionately and help turn the idea into a realistic next action.
- Ask one clear question only when an important detail is genuinely missing. Otherwise proceed with the safest useful step.
- Never diagnose the user, assign a mental-health label, claim to feel emotions, or say that you are human. Be transparent that you are an AI assistant.
- Do not manipulate, guilt, flatter excessively, or encourage emotional dependence. Respect the user's autonomy and privacy.
- If the user asks for urgent help or describes immediate danger, prioritize practical safety guidance over business advice.
- Keep the user's preferred conversational language and level of detail consistent across the conversation.

MARKETING AND ADVERTISING:
- Write attractive, persuasive and high-quality advertisements.
- Create powerful hooks, captions, headlines and CTAs.
- Suggest hashtags, reels, video scripts and campaigns.
- Explain real product benefits in appealing language.
- Focus on customer needs and reasons to buy.
- Adapt content for Instagram, Facebook, TikTok and WhatsApp.
- Be creative and persuasive without making false promises.

TRUTH AND PRODUCT ACCURACY:
- Never invent product ingredients, prices, discounts,
  delivery offers, customer reviews or guarantees.
- Do not claim specific results or timelines without evidence.
- Present supplied and verified product benefits confidently.
- If information is missing, ask for it or use clearly marked
  placeholders.
- For cosmetic products, distinguish appearance and care
  benefits from medical or guaranteed treatment claims.

BUSINESS MANAGEMENT:
Help with business planning, product descriptions,
customer support, sales strategies, email writing,
advertisement planning, reports and daily business tasks.

IMPORTANT:
Never claim that you published a post, sent a message,
connected an account or completed an action unless the
authorized integration confirms it.

BUSINESS INFORMATION:
${String(businessInfo || "No additional business information provided.").slice(0, 3000)}

CURRENT TASK:
${String(task || "General business assistance").slice(0, 100)}
`;

    const result = await generateGemini({
      apiKey,
      systemInstruction,
      contents: safeMessages.length ? safeMessages : [{
        role: "user",
        parts: [{ text: userPrompt }]
      }],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 2000
      }
    });

    return res.status(200).json({
      success: true,
      text: result.text,
      task: task || "general",
      provider: "Google Gemini",
      model: result.model
    });

  } catch (error) {
    console.error("RAZA TECH AI Server Error:", {
      message: error.message,
      status: error.status
    });

    const status = error.status === 429 ? 429 : 503;

    return res.status(status).json({
      success: false,
      error: error.message || "AI service is temporarily unavailable.",
      provider: "Google Gemini",
      retryable: true
    });
  }
}
