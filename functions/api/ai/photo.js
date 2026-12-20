import { decryptDocument } from "../requests/_documents.js";
import { json } from "../auth/_auth.js";

const validId = (value) => /^[0-9a-f-]{36}$/i.test(value || "");
async function hashIp(ip, secret) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret + ":" + ip));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function onRequestGet({ request, env }) {
  if (!env.DB || !env.DOCS || !env.AUTH_SECRET || String(env.AUTH_SECRET).length < 32) {
    return json({ ok: false, error: "Photo storage is unavailable." }, 503);
  }
  const url = new URL(request.url);
  const documentId = String(url.searchParams.get("id") || "");
  const conversationId = String(url.searchParams.get("conversation_id") || "");
  if (!validId(documentId) || !validId(conversationId)) {
    return json({ ok: false, error: "Photo not found." }, 404);
  }

  const ipHash = await hashIp(request.headers.get("CF-Connecting-IP") || "unknown", env.AUTH_SECRET);
  const document = await env.DB.prepare(
    `SELECT d.storage_key, d.mime_type
       FROM guest_ai_documents d
       JOIN guest_ai_conversations c ON c.id = d.conversation_id
      WHERE d.id = ? AND d.conversation_id = ?
        AND c.ip_hash = ? AND c.status = 'open'
        AND d.encryption_status = 'encrypted'`
  ).bind(documentId, conversationId, ipHash).first();

  if (!document) return json({ ok: false, error: "Photo not found." }, 404);
  if (!["image/jpeg", "image/png", "image/webp"].includes(document.mime_type)) {
    return json({ ok: false, error: "Photo type is not supported." }, 415);
  }

  try {
    const object = await env.DOCS.get(document.storage_key);
    if (!object) return json({ ok: false, error: "Photo not found." }, 404);
    const encrypted = new Uint8Array(await object.arrayBuffer());
    const bytes = await decryptDocument(encrypted, env.AUTH_SECRET);
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": document.mime_type,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox"
      }
    });
  } catch {
    return json({ ok: false, error: "Photo could not be opened." }, 500);
  }
}
