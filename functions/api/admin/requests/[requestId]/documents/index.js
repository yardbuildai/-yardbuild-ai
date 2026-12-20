import { currentAdmin, json, sameOrigin, audit } from "../../../_auth.js";
import { detectAllowedType, encryptDocument, MAX_FILE_SIZE, safeFileName } from "../../../../requests/_documents.js";

const canManage = (admin) => ["super_admin", "admin"].includes(admin?.role);
const validId = (value) => /^[0-9a-f-]{36}$/i.test(value || "");

export async function onRequestPost({ request, env, params }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB || !env.DOCS || !env.AUTH_SECRET) return json({ ok: false, error: "Document storage is not configured" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canManage(admin)) return json({ ok: false, error: "Insufficient permissions" }, 403);

  const requestId = String(params.requestId || "");
  if (!validId(requestId)) return json({ ok: false, error: "Project not found" }, 404);
  const project = await env.DB.prepare("SELECT id, status FROM customer_requests WHERE id = ?").bind(requestId).first();
  if (!project) return json({ ok: false, error: "Project not found" }, 404);
  if (project.status === "closed") return json({ ok: false, error: "This project is closed" }, 409);

  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_FILE_SIZE + 128 * 1024) return json({ ok: false, error: "File exceeds the 10 MB limit" }, 413);
  let form;
  try { form = await request.formData(); } catch { return json({ ok: false, error: "Invalid upload" }, 400); }
  const file = form.get("file");
  if (!file || typeof file.arrayBuffer !== "function" || !file.size) return json({ ok: false, error: "Choose a file to upload" }, 400);
  if (file.size > MAX_FILE_SIZE) return json({ ok: false, error: "File exceeds the 10 MB limit" }, 413);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = detectAllowedType(bytes);
  if (!mimeType) return json({ ok: false, error: "Allowed formats: PDF, JPG, PNG and WEBP" }, 415);
  let encrypted;
  try { encrypted = await encryptDocument(bytes, env.AUTH_SECRET); }
  catch { return json({ ok: false, error: "Could not encrypt this file" }, 500); }

  const documentId = crypto.randomUUID();
  const storageKey = "customer-requests/" + requestId + "/" + documentId + ".enc";
  const fileName = safeFileName(file.name);
  try {
    await env.DOCS.put(storageKey, encrypted, {
      httpMetadata: { contentType: "application/octet-stream", cacheControl: "private, no-store" },
      customMetadata: { encryption: "AES-256-GCM", documentId }
    });
    await env.DB.prepare(
      "INSERT INTO customer_request_documents (id, request_id, uploaded_by_type, uploaded_by_id, file_name, mime_type, file_size, storage_key, encryption_status) VALUES (?, ?, 'team', ?, ?, ?, ?, ?, 'encrypted')"
    ).bind(documentId, requestId, "admin:" + admin.email, fileName, mimeType, file.size, storageKey).run();
    await env.DB.prepare("UPDATE customer_requests SET updated_at = datetime('now') WHERE id = ?").bind(requestId).run();
  } catch {
    try { await env.DOCS.delete(storageKey); } catch {}
    return json({ ok: false, error: "Could not save the uploaded file" }, 500);
  }
  await audit(env, admin, "project_document_uploaded", "success", { requestId, documentId });
  return json({ ok: true, document: { id: documentId, file_name: fileName, mime_type: mimeType, file_size: file.size, uploaded_by_type: "team", uploaded_by_id: "admin:" + admin.email, encryption_status: "encrypted" } }, 201);
}
