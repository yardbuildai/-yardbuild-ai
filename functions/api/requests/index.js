import { currentCustomer, json, sameOrigin } from "../auth/_auth.js";
import { ensureProjectNumbers, renumberAllProjectsSql } from "../_project-numbers.js";
import { detectAllowedType, encryptDocument, MAX_FILE_SIZE, safeFileName } from "./_documents.js";

const MAX_FILES = 10;
const MAX_TOTAL_SIZE = 50 * 1024 * 1024;

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "Request service is temporarily unavailable" }, 503);
  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false }, 401);
  await ensureProjectNumbers(env.DB);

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

  let title = "", description = "", files = [], guestConversationId = "";
  const contentType = request.headers.get("Content-Type") || "";
  if (contentType.toLowerCase().includes("multipart/form-data")) {
    let form;
    try { form = await request.formData(); }
    catch { return json({ ok: false, error: "Invalid request form" }, 400); }
    title = String(form.get("title") || "").trim();
    description = String(form.get("description") || "").trim();
    guestConversationId = String(form.get("guest_conversation_id") || "");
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

  if (guestConversationId && !/^[0-9a-f-]{36}$/i.test(guestConversationId)) {
    return json({ ok: false, error: "The AI consultation reference is invalid. Please reopen the consultation and try again." }, 400);
  }
  if (guestConversationId && (!env.DOCS || !env.AUTH_SECRET)) {
    return json({ ok: false, error: "Secure consultation transfer is not configured." }, 503);
  }

  let guestConversation = null, guestMessages = [], guestDocuments = [];
  if (guestConversationId) {
    guestConversation = await env.DB.prepare(
      "SELECT id, status FROM guest_ai_conversations WHERE id = ? AND status = 'open'"
    ).bind(guestConversationId).first();
    if (!guestConversation) return json({ ok: false, error: "The AI consultation is no longer available for transfer." }, 409);
    const [messageRows, documentRows] = await Promise.all([
      env.DB.prepare("SELECT role, message, created_at FROM guest_ai_messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 100").bind(guestConversationId).all(),
      env.DB.prepare("SELECT id, file_name, mime_type, file_size, storage_key FROM guest_ai_documents WHERE conversation_id = ? ORDER BY created_at ASC").bind(guestConversationId).all()
    ]);
    guestMessages = messageRows.results || [];
    guestDocuments = documentRows.results || [];
  }

  const requestId = crypto.randomUUID();
  const storedKeys = [];
  const documents = [];
  const transferredDocuments = [];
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

    // Copy the guest consultation's encrypted photos into the project namespace.
    for (const guestDoc of guestDocuments) {
      const source = await env.DOCS.get(guestDoc.storage_key);
      if (!source) throw new Error("A saved consultation photo is missing");
      const documentId = crypto.randomUUID();
      const storageKey = "customer-requests/" + requestId + "/" + documentId + ".enc";
      const encryptedObject = new Uint8Array(await source.arrayBuffer());
      await env.DOCS.put(storageKey, encryptedObject, {
        httpMetadata: { contentType: "application/octet-stream", cacheControl: "private, no-store" },
        customMetadata: { encryption: "AES-256-GCM", documentId }
      });
      storedKeys.push(storageKey);
      transferredDocuments.push({
        id: documentId, request_id: requestId, uploaded_by_type: "customer",
        uploaded_by_id: customer.id, file_name: guestDoc.file_name, mime_type: guestDoc.mime_type,
        file_size: guestDoc.file_size, storage_key: storageKey, encryption_status: "encrypted"
      });
    }

    const statements = [
      env.DB.prepare(
        "INSERT INTO customer_requests (id, customer_id, title, description) VALUES (?, ?, ?, ?)"
      ).bind(requestId, customer.id, title, description),
      env.DB.prepare(
        "INSERT INTO customer_request_messages (id, request_id, sender_type, sender_id, message) VALUES (?, ?, 'customer', ?, ?)"
      ).bind(crypto.randomUUID(), requestId, customer.id, description)
    ];
    for (const entry of guestMessages) {
      statements.push(env.DB.prepare(
        "INSERT INTO customer_request_messages (id, request_id, sender_type, sender_id, message, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), requestId, entry.role === "assistant" ? "system" : "customer",
        entry.role === "assistant" ? null : customer.id, entry.message, entry.created_at));
    }
    for (const doc of documents) {
      statements.push(env.DB.prepare(
        "INSERT INTO customer_request_documents (id, request_id, uploaded_by_type, uploaded_by_id, file_name, mime_type, file_size, storage_key, encryption_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(doc.id, doc.request_id, doc.uploaded_by_type, doc.uploaded_by_id, doc.file_name, doc.mime_type, doc.file_size, doc.storage_key, doc.encryption_status));
    }
    for (const doc of transferredDocuments) {
      statements.push(env.DB.prepare(
        "INSERT INTO customer_request_documents (id, request_id, uploaded_by_type, uploaded_by_id, file_name, mime_type, file_size, storage_key, encryption_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(doc.id, doc.request_id, doc.uploaded_by_type, doc.uploaded_by_id, doc.file_name, doc.mime_type, doc.file_size, doc.storage_key, doc.encryption_status));
    }
    if (guestConversationId) {
      statements.push(env.DB.prepare(
        "UPDATE guest_ai_conversations SET status = 'claimed', customer_id = ?, claimed_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND status = 'open'"
      ).bind(customer.id, guestConversationId));
    }
    // Renumber all projects in the same D1 batch as creation so numbering is
    // always chronological and there are no gaps from failed submissions.
    statements.push(env.DB.prepare(renumberAllProjectsSql));
    await env.DB.batch(statements);

    const created = await env.DB.prepare(
      "SELECT id, project_number, title, description, status, created_at, updated_at FROM customer_requests WHERE id = ? AND customer_id = ?"
    ).bind(requestId, customer.id).first();

    return json({
      ok: true,
      request: created,
      documents: [...documents, ...transferredDocuments].map(({ id, file_name, mime_type, file_size, encryption_status }) =>
        ({ id, file_name, mime_type, file_size, encryption_status })),
      consultation_transferred: Boolean(guestConversationId)
    }, 201);
  } catch (error) {
    // Best-effort cleanup: do not leave orphaned encrypted objects if D1 fails.
    await Promise.all(storedKeys.map((key) => env.DOCS.delete(key).catch(() => null)));
    return json({ ok: false, error: "The request and its files could not be saved. Please retry." }, 500);
  }
}
