import { json, sameOrigin } from "../auth/_auth.js";

const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const LANGUAGES = new Set(["en", "ru", "el", "de", "ro"]);

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB || !env.AI) return json({ ok: false, error: "Voice input is temporarily unavailable." }, 503);
  if (!env.AUTH_SECRET || String(env.AUTH_SECRET).length < 32) return json({ ok: false, error: "The consultation service is not configured securely." }, 503);

  const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
  if (!contentType.startsWith("audio/")) return json({ ok: false, error: "Please record an audio message." }, 415);
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > MAX_AUDIO_BYTES) return json({ ok: false, error: "The voice message must be 8 MB or smaller." }, 413);

  const audio = new Uint8Array(await request.arrayBuffer());
  if (!audio.length || audio.length > MAX_AUDIO_BYTES) return json({ ok: false, error: "The voice message is empty or too large." }, 413);

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.AUTH_SECRET + ":" + ip));
  const ipHash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const now = Math.floor(Date.now() / 1000);
  const limit = await env.DB.prepare(`INSERT INTO guest_ai_limits (ip_hash, window_started_at, request_count) VALUES (?, ?, 1)
    ON CONFLICT(ip_hash) DO UPDATE SET
    request_count = CASE WHEN excluded.window_started_at - guest_ai_limits.window_started_at >= 600 THEN 1 ELSE guest_ai_limits.request_count + 1 END,
    window_started_at = CASE WHEN excluded.window_started_at - guest_ai_limits.window_started_at >= 600 THEN excluded.window_started_at ELSE guest_ai_limits.window_started_at END
    RETURNING request_count`).bind(ipHash, now).first();
  if (Number(limit?.request_count || 0) > 15) return json({ ok: false, error: "You have reached the voice consultation limit. Please wait a few minutes." }, 429);

  const language = LANGUAGES.has(request.headers.get("X-AI-Language")) ? request.headers.get("X-AI-Language") : "en";
  try {
    const result = await env.AI.run("@cf/openai/whisper", { audio: [...audio] });
    const text = String(result?.text || "").trim();
    if (!text) return json({ ok: false, error: "No speech was recognised. Please try again." }, 422);
    return json({ ok: true, text, language }, 200);
  } catch (error) {
    console.error("guest_ai_transcription_failed", { language, errorName: String(error?.name || "Error"), errorMessage: String(error?.message || "Unknown error").slice(0, 400) });
    return json({ ok: false, error: "Speech recognition failed. Please try again or type your message." }, 502);
  }
}
