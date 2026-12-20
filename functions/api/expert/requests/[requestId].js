import { currentCustomer, json } from "../../auth/_auth.js";
import { ensureProjectNumbers } from "../../_project-numbers.js";

const validId = (value) => /^[0-9a-f-]{36}$/i.test(value || "");

export async function onRequestGet({ request, env, params }) {
  if (!env.DB) return json({ ok: false, error: "Expert workspace is temporarily unavailable" }, 503);
  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false }, 401);

  const expert = await env.DB.prepare(
    `SELECT id FROM experts
      WHERE customer_account_id = ? AND status = 'active'
      LIMIT 1`
  ).bind(customer.id).first();
  if (!expert) return json({ ok: false, error: "Active expert access is required" }, 403);
  await ensureProjectNumbers(env.DB);

  const requestId = String(params.requestId || "");
  if (!validId(requestId)) return json({ ok: false, error: "Request not found" }, 404);

  const item = await env.DB.prepare(
    `SELECT r.id, r.project_number, r.title, r.description, r.status, r.created_at, r.updated_at,
            a.status AS assignment_status, a.assigned_at
       FROM expert_request_assignments a
       JOIN customer_requests r ON r.id = a.request_id
      WHERE a.expert_id = ? AND a.request_id = ?
        AND a.status IN ('assigned', 'in_progress')`
  ).bind(expert.id, requestId).first();

  // Assignment ownership is checked before any request content is returned.
  if (!item) return json({ ok: false, error: "Request not found" }, 404);

  const [messages, documents] = await Promise.all([
    env.DB.prepare(
      `SELECT CASE WHEN m.sender_type = 'team' AND m.sender_id LIKE 'expert:%' THEN 'expert'
                   WHEN m.sender_type = 'team' AND m.sender_id LIKE 'admin:%' THEN 'admin'
                   WHEN m.sender_type = 'team' AND m.sender_id IS NULL THEN 'system'
                   WHEN m.sender_type = 'team' THEN 'admin' ELSE m.sender_type END AS sender_type,
              m.sender_id, m.message, m.created_at, e.full_name AS sender_name
         FROM customer_request_messages m
         LEFT JOIN experts e ON e.id = substr(m.sender_id, 8)
              AND m.sender_type = 'team' AND m.sender_id LIKE 'expert:%'
        WHERE m.request_id = ?
        ORDER BY m.created_at ASC
        LIMIT 300`
    ).bind(requestId).all(),
    env.DB.prepare(
      `SELECT id, file_name, mime_type, file_size, uploaded_by_type, uploaded_by_id, encryption_status, created_at
         FROM customer_request_documents
        WHERE request_id = ?
        ORDER BY created_at ASC`
    ).bind(requestId).all()
  ]);

  // Experts may view project attachments, but receive no storage keys or
  // download links. The separate preview endpoint re-checks assignment access.
  return json({
    ok: true,
    request: item,
    messages: messages.results || [],
    documents: documents.results || []
  });
}
