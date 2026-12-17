
import { generateGemini } from "./gemini-client.js";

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
    const incomingMessages = Array.isArray(req.body?.messages) ? req.body.messages.slice(-16) : [];
    const safeMessages = incomingMessages.map(item => ({
      role: item?.role === "assistant" || item?.role === "model" ? "model" : "user",
      parts: [{ text: String(item?.text || "").slice(0, 6000) }]
    })).filter(item => item.parts[0].text.trim());
    const userPrompt = String(prompt || message || "").trim();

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
- Understand Roman Urdu, Urdu and English.
- Reply naturally in the language used by the user, like a helpful human conversation partner.
- Keep conversation context from the supplied message history; do not repeatedly ask for details already provided.
- When the user gives a clear instruction, take the most useful supported next step instead of asking unnecessary questions.
- Be honest about what you can access and what actions you have actually completed.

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
