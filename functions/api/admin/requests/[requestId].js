import { audit, currentAdmin, json, sameOrigin } from "../_auth.js";
import { ensureProjectNumbers } from "../../_project-numbers.js";

const canManage = (admin) => ["super_admin", "admin"].includes(admin?.role);
const validId = (value) => /^[0-9a-f-]{36}$/i.test(value || "");

export async function onRequestGet({ request, env, params }) {
  if (!env.DB) return json({ ok: false, error: "Client request service is unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canManage(admin)) return json({ ok: false, error: "Insufficient permissions" }, 403);
  await ensureProjectNumbers(env.DB);

  const requestId = String(params.requestId || "");
  if (!validId(requestId)) return json({ ok: false, error: "Request not found" }, 404);

  const item = await env.DB.prepare(
    `SELECT r.id, r.project_number, r.title, r.description, r.status, r.created_at, r.updated_at,
            r.closed_at, c.email AS customer_email
       FROM customer_requests r
       JOIN customer_accounts c ON c.id = r.customer_id
      WHERE r.id = ?`
  ).bind(requestId).first();
  if (!item) return json({ ok: false, error: "Request not found" }, 404);

  const [messages, documents, assignment] = await Promise.all([
    env.DB.prepare(
      `SELECT m.id,
              CASE WHEN m.sender_type = 'team' AND m.sender_id LIKE 'expert:%' THEN 'expert'
                   WHEN m.sender_type = 'team' AND m.sender_id LIKE 'admin:%' THEN 'admin'
                   WHEN m.sender_type = 'team' AND m.sender_id IS NULL THEN 'system'
                   WHEN m.sender_type = 'team' THEN 'admin' ELSE m.sender_type END AS sender_type,
              m.sender_id, m.message, m.created_at, e.full_name AS sender_name
         FROM customer_request_messages m
         LEFT JOIN experts e ON e.id = substr(m.sender_id, 8)
              AND m.sender_type = 'team' AND m.sender_id LIKE 'expert:%'
        WHERE m.request_id = ? ORDER BY m.created_at ASC LIMIT 500`
    ).bind(requestId).all(),
    env.DB.prepare(
      `SELECT id, file_name, mime_type, file_size, uploaded_by_type, uploaded_by_id, encryption_status, created_at
         FROM customer_request_documents
        WHERE request_id = ? ORDER BY created_at ASC`
    ).bind(requestId).all(),
    env.DB.prepare(
      `SELECT a.id, a.expert_id, a.status, a.assigned_at, a.updated_at, e.full_name AS expert_name, e.email AS expert_email
         FROM expert_request_assignments a
         JOIN experts e ON e.id = a.expert_id
        WHERE a.request_id = ? AND a.status IN ('assigned', 'in_progress')
        ORDER BY a.assigned_at DESC LIMIT 1`
    ).bind(requestId).first()
  ]);

  return json({
    ok: true,
    request: item,
    messages: messages.results || [],
    documents: documents.results || [],
    assignment: assignment || null
  });
}

export async function onRequestPost({ request, env, params }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Client request service is unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canManage(admin)) return json({ ok: false, error: "Insufficient permissions" }, 403);

  const requestId = String(params.requestId || "");
  if (!validId(requestId)) return json({ ok: false, error: "Request not found" }, 404);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid request" }, 400); }
  const message = String(body.message || "").trim();
  if (!message || message.length > 5000) return json({ ok: false, error: "Message must be between 1 and 5,000 characters" }, 400);

  const item = await env.DB.prepare("SELECT id, status FROM customer_requests WHERE id = ?").bind(requestId).first();
  if (!item) return json({ ok: false, error: "Request not found" }, 404);
  if (item.status === "closed") return json({ ok: false, error: "This request is closed" }, 409);

  const messageId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO customer_request_messages (id, request_id, sender_type, sender_id, message) VALUES (?, ?, 'team', ?, ?)"
    ).bind(messageId, requestId, 'admin:' + admin.email, message),
    env.DB.prepare(
      "UPDATE customer_requests SET updated_at = datetime('now'), status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END WHERE id = ?"
    ).bind(requestId)
  ]);
  const created = await env.DB.prepare(
    "SELECT id, 'admin' AS sender_type, sender_id, message, created_at FROM customer_request_messages WHERE id = ?"
  ).bind(messageId).first();
  await audit(env, admin, "client_request_message_sent", "success", { requestId, messageId });
  return json({ ok: true, message: created }, 201);
}
