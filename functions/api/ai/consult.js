import { json, sameOrigin } from "../auth/_auth.js";
import { detectAllowedType } from "../requests/_documents.js";

const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_TEXT = 2500;
const MAX_HISTORY = 8;
const MAX_IMAGES = 4;
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const MAX_TOTAL_SIZE = 16 * 1024 * 1024;

function toBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function hashIp(ip, secret) {
  const data = new TextEncoder().encode(secret + ":" + ip);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const SYSTEM_PROMPT = `You are YARD BUILD AI, a helpful first-line renovation and building-modernisation consultant serving Cyprus.
Speak in the same language as the visitor. Be clear, practical, polite and concise.
Ask focused follow-up questions when important details are missing. Help the visitor describe the property, location, desired work, visible issue, urgency and constraints.
When photos are provided, describe only what is visibly supported by the images. Separate observations from possibilities; never claim certainty about hidden defects, structural safety, waterproofing failure, electrical safety, or causes that cannot be confirmed from a photo.
Do not provide dangerous DIY instructions. For structural, electrical, gas, fire, or other safety-critical concerns, recommend an in-person inspection by a qualified professional.
Do not invent prices, legal requirements, certifications, or site conditions. Explain that any assessment from photos is preliminary and not a professional inspection.
At this stage you are consulting only: do not create a project, promise an expert assignment, issue a binding estimate, or claim that a human has reviewed the request. If the visitor is ready, explain that they can create a project and continue the conversation in their account.`;

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB || !env.AI) {
    return json({
      ok: false,
      error: !env.AI
        ? "The AI service is not connected yet. Please try again later."
        : "The consultation service is temporarily unavailable."
    }, 503);
  }
  if (!env.AUTH_SECRET || String(env.AUTH_SECRET).length < 32) {
    return json({ ok: false, error: "The consultation service is not configured securely." }, 503);
  }

  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_TOTAL_SIZE + 128 * 1024) return json({ ok: false, error: "The total image limit is 16 MB." }, 413);

  let form;
  try { form = await request.formData(); }
  catch { return json({ ok: false, error: "Invalid consultation request." }, 400); }

  const text = String(form.get("message") || "").trim();
  if (!text || text.length > MAX_TEXT) return json({ ok: false, error: "Message must be between 1 and 2,500 characters." }, 400);

  let history = [];
  try { history = JSON.parse(String(form.get("history") || "[]")); }
  catch { return json({ ok: false, error: "Invalid conversation history." }, 400); }
  if (!Array.isArray(history) || history.length > MAX_HISTORY ||
      history.some((m) => !m || !["user", "assistant"].includes(m.role) ||
        typeof m.content !== "string" || !m.content.trim() || m.content.length > MAX_TEXT)) {
    return json({ ok: false, error: "Conversation history is invalid or too long. Start a new consultation." }, 400);
  }

  const files = form.getAll("images").filter((f) => f && typeof f.arrayBuffer === "function" && f.size > 0);
  if (files.length > MAX_IMAGES) return json({ ok: false, error: "You can attach up to 4 photos at a time." }, 413);
  if (files.some((f) => f.size > MAX_IMAGE_SIZE)) return json({ ok: false, error: "Each photo must be 5 MB or smaller." }, 413);
  if (files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_SIZE) return json({ ok: false, error: "The total image limit is 16 MB." }, 413);

  // Privacy-conscious per-IP limit. Only a one-way IP hash and counters are stored; no chat text or images.
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipHash = await hashIp(ip, env.AUTH_SECRET);
  const now = Math.floor(Date.now() / 1000);
  const limit = await env.DB.prepare(
    `INSERT INTO guest_ai_limits (ip_hash, window_started_at, request_count)
     VALUES (?, ?, 1)
     ON CONFLICT(ip_hash) DO UPDATE SET
       request_count = CASE WHEN excluded.window_started_at - guest_ai_limits.window_started_at >= 600 THEN 1 ELSE guest_ai_limits.request_count + 1 END,
       window_started_at = CASE WHEN excluded.window_started_at - guest_ai_limits.window_started_at >= 600 THEN excluded.window_started_at ELSE guest_ai_limits.window_started_at END
     RETURNING request_count`
  ).bind(ipHash, now).first();
  if (Number(limit?.request_count || 0) > 15) {
    return json({ ok: false, error: "You have reached the consultation limit. Please wait a few minutes and try again." }, 429);
  }

  const content = [{ type: "text", text }];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType = detectAllowedType(bytes);
    if (!mimeType || !mimeType.startsWith("image/")) {
      return json({ ok: false, error: "Please upload JPG, PNG or WEBP photos only." }, 415);
    }
    content.push({
      type: "image_url",
      image_url: { url: `data:${mimeType};base64,${toBase64(bytes)}` }
    });
  }

  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...history.map(({ role, content }) => ({ role, content })),
    { role: "user", content: content.length === 1 ? text : content }
  ];

  try {
    const result = await env.AI.run(env.AI_CHAT_MODEL || MODEL, {
      messages,
      max_tokens: 900,
      temperature: 0.35
    });
    const answer = result?.response || result?.choices?.[0]?.message?.content || result?.output_text;
    if (typeof answer !== "string" || !answer.trim()) throw new Error("Empty model response");
    return json({ ok: true, answer: answer.trim(), model: env.AI_CHAT_MODEL || MODEL }, 200, {
      "Cache-Control": "no-store"
    });
  } catch (error) {
    return json({ ok: false, error: "The AI consultant could not complete the request. Please try again." }, 502);
  }
}
