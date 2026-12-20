import { currentCustomer, json, sameOrigin } from "../../../auth/_auth.js";

const validId = (value) => /^[0-9a-f-]{36}$/i.test(value || "");

async function getAssignedExpert(env, customerId, requestId) {
  return env.DB.prepare(
    `SELECT e.id, e.full_name
       FROM experts e
       JOIN expert_request_assignments a ON a.expert_id = e.id
      WHERE e.customer_account_id = ? AND e.status = 'active'
        AND a.request_id = ? AND a.status IN ('assigned', 'in_progress')
      LIMIT 1`
  ).bind(customerId, requestId).first();
}

export async function onRequestPost({ request, env, params }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Message service is temporarily unavailable" }, 503);

  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false }, 401);

  const requestId = String(params.requestId || "");
  if (!validId(requestId)) return json({ ok: false, error: "Project not found" }, 404);

  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: "Invalid request" }, 400); }

  const message = String(body.message || "").trim();
  if (!message || message.length > 5000) {
    return json({ ok: false, error: "Message must be between 1 and 5,000 characters" }, 400);
  }

  const expert = await getAssignedExpert(env, customer.id, requestId);
  if (!expert) return json({ ok: false, error: "This project is not assigned to your expert account" }, 404);

  const project = await env.DB.prepare(
    "SELECT id, status FROM customer_requests WHERE id = ?"
  ).bind(requestId).first();
  if (!project) return json({ ok: false, error: "Project not found" }, 404);
  if (project.status === "closed") return json({ ok: false, error: "This project is closed" }, 409);

  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO customer_request_messages (id, request_id, sender_type, sender_id, message) VALUES (?, ?, 'team', ?, ?)"
    ).bind(id, requestId, 'expert:' + expert.id, message),
    env.DB.prepare(
      "UPDATE customer_requests SET updated_at = datetime('now'), status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END WHERE id = ?"
    ).bind(requestId)
  ]);

  const created = await env.DB.prepare(
    `SELECT m.id,
            CASE WHEN m.sender_type = 'team' AND m.sender_id LIKE 'expert:%' THEN 'expert'
                 WHEN m.sender_type = 'team' AND m.sender_id LIKE 'admin:%' THEN 'admin'
                   WHEN m.sender_type = 'team' AND m.sender_id IS NULL THEN 'system'
                   WHEN m.sender_type = 'team' THEN 'admin' ELSE m.sender_type END AS sender_type,
            m.sender_id, m.message, m.created_at,
            e.full_name AS sender_name
       FROM customer_request_messages m
       LEFT JOIN experts e ON e.id = substr(m.sender_id, 8)
            AND m.sender_type = 'team' AND m.sender_id LIKE 'expert:%'
      WHERE m.id = ?`
  ).bind(id).first();

  return json({ ok: true, message: created }, 201);
}
