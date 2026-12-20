import { currentCustomer, json, sameOrigin } from "../auth/_auth.js";
import { detectAllowedType, encryptDocument, MAX_FILE_SIZE, safeFileName } from "./_documents.js";

const MAX_FILES = 10;
const MAX_TOTAL_SIZE = 50 * 1024 * 1024;

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "Request service is temporarily unavailable" }, 503);
  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false }, 401);

  const result = await env.DB.prepare(
    `SELECT id, project_number, title, description, status, created_at, updated_at, closed_at
       FROM customer_requests
      WHERE customer_id = ?
      ORDER BY updated_at DESC
      LIMIT 100`
  ).bind(customer.id).all();

  return json({ ok: true, requests: result.results || [] });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Request service is temporarily unavailable" }, 503);

  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false }, 401);

  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_TOTAL_SIZE + 512 * 1024) {
    return json({ ok: false, error: "The total upload limit is 50 MB" }, 413);
  }

  let title = "", description = "", files = [];
  const contentType = request.headers.get("Content-Type") || "";
  if (contentType.toLowerCase().includes("multipart/form-data")) {
    let form;
    try { form = await request.formData(); }
    catch { return json({ ok: false, error: "Invalid request form" }, 400); }
    title = String(form.get("title") || "").trim();
    description = String(form.get("description") || "").trim();
    files = form.getAll("files").filter((file) => file && typeof file.arrayBuffer === "function" && file.size > 0);
  } else {
    let body;
    try { body = await request.json(); }
    catch { return json({ ok: false, error: "Invalid request" }, 400); }
    title = String(body.title || "").trim();
    description = String(body.description || "").trim();
  }

  if (title.length < 3 || title.length > 120) {
    return json({ ok: false, error: "Title must be between 3 and 120 characters" }, 400);
  }
  if (description.length < 10 || description.length > 5000) {
    return json({ ok: false, error: "Description must be between 10 and 5,000 characters" }, 400);
  }
  if (files.length > MAX_FILES) return json({ ok: false, error: "You can attach up to 10 files" }, 413);
  if (files.some((file) => file.size > MAX_FILE_SIZE)) {
    return json({ ok: false, error: "Each file must be 10 MB or smaller" }, 413);
  }
  const totalSize = files.reduce((sum, file) => sum + file.size, 0);
  if (totalSize > MAX_TOTAL_SIZE) return json({ ok: false, error: "The total upload limit is 50 MB" }, 413);
  if (files.length && (!env.DOCS || !env.AUTH_SECRET)) {
    return json({ ok: false, error: "Secure document storage is not configured" }, 503);
  }

  // Validate every file before writing anything to R2.
  const validated = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType = detectAllowedType(bytes);
    if (!mimeType) return json({ ok: false, error: "Allowed formats: PDF, JPG, PNG and WEBP" }, 415);
    validated.push({ file, bytes, mimeType, fileName: safeFileName(file.name) });
  }

  // Allocate a unique, sequential project number atomically for this year.
  const projectYear = String(new Date().getUTCFullYear());
  let sequence;
  try {
    sequence = await env.DB.prepare(
      `INSERT INTO project_number_sequences (year, next_number)
       VALUES (?, 1)
       ON CONFLICT(year) DO UPDATE SET
         next_number = project_number_sequences.next_number + 1,
         updated_at = datetime('now')
       RETURNING next_number`
    ).bind(projectYear).first();
  } catch {
    return json({ ok: false, error: "Could not allocate a project number. Please retry." }, 500);
  }
  if (!sequence?.next_number) return json({ ok: false, error: "Could not allocate a project number. Please retry." }, 500);
  const projectNumber = `YB-${projectYear}-${String(sequence.next_number).padStart(4, "0")}`;

  const requestId = crypto.randomUUID();
  const storedKeys = [];
  const documents = [];
  try {
    // Store and encrypt every attachment first. The request is not created until
    // every selected file is safely present in private R2 storage.
    for (const item of validated) {
      const documentId = crypto.randomUUID();
      const storageKey = "customer-requests/" + requestId + "/" + documentId + ".enc";
      const encrypted = await encryptDocument(item.bytes, env.AUTH_SECRET);
      await env.DOCS.put(storageKey, encrypted, {
        httpMetadata: { contentType: "application/octet-stream", cacheControl: "private, no-store" },
        customMetadata: { encryption: "AES-256-GCM", documentId }
      });
      storedKeys.push(storageKey);
      documents.push({
        id: documentId, request_id: requestId, uploaded_by_type: "customer",
        uploaded_by_id: customer.id, file_name: item.fileName, mime_type: item.mimeType,
        file_size: item.file.size, storage_key: storageKey, encryption_status: "encrypted"
      });
    }

    const statements = [
      env.DB.prepare(
        "INSERT INTO customer_requests (id, customer_id, title, description, project_number) VALUES (?, ?, ?, ?, ?)"
      ).bind(requestId, customer.id, title, description, projectNumber),
      env.DB.prepare(
        "INSERT INTO customer_request_messages (id, request_id, sender_type, sender_id, message) VALUES (?, ?, 'customer', ?, ?)"
      ).bind(crypto.randomUUID(), requestId, customer.id, description)
    ];
    for (const doc of documents) {
      statements.push(env.DB.prepare(
        "INSERT INTO customer_request_documents (id, request_id, uploaded_by_type, uploaded_by_id, file_name, mime_type, file_size, storage_key, encryption_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(doc.id, doc.request_id, doc.uploaded_by_type, doc.uploaded_by_id, doc.file_name, doc.mime_type, doc.file_size, doc.storage_key, doc.encryption_status));
    }
    await env.DB.batch(statements);

    const created = await env.DB.prepare(
      "SELECT id, project_number, title, description, status, created_at, updated_at FROM customer_requests WHERE id = ? AND customer_id = ?"
    ).bind(requestId, customer.id).first();

    return json({
      ok: true,
      request: created,
      documents: documents.map(({ id, file_name, mime_type, file_size, encryption_status }) =>
        ({ id, file_name, mime_type, file_size, encryption_status }))
    }, 201);
  } catch (error) {
    // Best-effort cleanup: do not leave orphaned encrypted objects if D1 fails.
    await Promise.all(storedKeys.map((key) => env.DOCS.delete(key).catch(() => null)));
    return json({ ok: false, error: "The request and its files could not be saved. Please retry." }, 500);
  }
}
