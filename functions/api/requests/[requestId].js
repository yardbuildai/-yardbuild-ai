import { currentCustomer, json } from "../auth/_auth.js";
import { ensureProjectNumbers } from "../_project-numbers.js";

const validId = (value) => /^[0-9a-f-]{36}$/i.test(value || "");

export async function onRequestGet({ request, env, params }) {
  if (!env.DB) return json({ ok: false, error: "Request service is temporarily unavailable" }, 503);
  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false }, 401);
  await ensureProjectNumbers(env.DB);

  const id = String(params.requestId || "");
  if (!validId(id)) return json({ ok: false, error: "Request not found" }, 404);

  const item = await env.DB.prepare(
    `SELECT id, project_number, title, description, status, created_at, updated_at, closed_at
       FROM customer_requests
      WHERE id = ? AND customer_id = ?`
  ).bind(id, customer.id).first();

  if (!item) return json({ ok: false, error: "Request not found" }, 404);

  const messages = await env.DB.prepare(
    `SELECT id, sender_type, message, created_at
       FROM customer_request_messages
      WHERE request_id = ?
      ORDER BY created_at ASC
      LIMIT 500`
  ).bind(id).all();

  const documents = await env.DB.prepare(
    `SELECT id, file_name, mime_type, file_size, uploaded_by_type, uploaded_by_id, encryption_status, created_at
       FROM customer_request_documents
      WHERE request_id = ?
      ORDER BY created_at ASC`
  ).bind(id).all();

  return json({
    ok: true,
    request: item,
    messages: messages.results || [],
    documents: documents.results || [],
  });
}
