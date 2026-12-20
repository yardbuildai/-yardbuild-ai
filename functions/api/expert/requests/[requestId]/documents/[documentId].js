import { currentCustomer, json } from "../../../../auth/_auth.js";
import { decryptDocument } from "../../../../requests/_documents.js";

const validId = (value) => /^[0-9a-f-]{36}$/i.test(value || "");

export async function onRequestGet({ request, env, params }) {
  if (!env.DB || !env.DOCS || !env.AUTH_SECRET) {
    return json({ ok: false, error: "Document preview is not configured" }, 503);
  }

  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false }, 401);

  const requestId = String(params.requestId || "");
  const documentId = String(params.documentId || "");
  if (!validId(requestId) || !validId(documentId)) {
    return json({ ok: false, error: "Document not found" }, 404);
  }

  const expert = await env.DB.prepare(
    `SELECT id FROM experts
      WHERE customer_account_id = ? AND status = 'active'
      LIMIT 1`
  ).bind(customer.id).first();
  if (!expert) return json({ ok: false, error: "Active expert access is required" }, 403);

  // The expert can preview files only while the project is assigned to them.
  const document = await env.DB.prepare(
    `SELECT d.id, d.file_name, d.mime_type, d.storage_key, d.encryption_status
       FROM customer_request_documents d
       JOIN expert_request_assignments a ON a.request_id = d.request_id
      WHERE d.id = ? AND d.request_id = ? AND a.expert_id = ?
        AND a.status IN ('assigned', 'in_progress')`
  ).bind(documentId, requestId, expert.id).first();

  if (!document || document.encryption_status !== "encrypted" ||
      !String(document.mime_type || "").startsWith("image/")) {
    return json({ ok: false, error: "Image preview not found" }, 404);
  }

  const object = await env.DOCS.get(document.storage_key);
  if (!object) return json({ ok: false, error: "Image file is missing" }, 404);

  try {
    const encrypted = new Uint8Array(await object.arrayBuffer());
    const plain = await decryptDocument(encrypted, env.AUTH_SECRET);
    return new Response(plain, {
      headers: {
        "Content-Type": document.mime_type,
        "Content-Length": String(plain.byteLength),
        "Content-Disposition": "inline",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch {
    return json({ ok: false, error: "Could not decrypt this image" }, 500);
  }
}
