import { currentAdmin, json } from "../_auth.js";
import { ensureProjectNumbers } from "../../_project-numbers.js";

const canManage = (admin) => ["super_admin", "admin"].includes(admin?.role);

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "Client request service is unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canManage(admin)) return json({ ok: false, error: "Insufficient permissions" }, 403);
  await ensureProjectNumbers(env.DB);

  try {
    const result = await env.DB.prepare(
      `SELECT r.id, r.project_number, r.title, r.description, r.status, r.created_at, r.updated_at,
              c.email AS customer_email,
              (SELECT m.message FROM customer_request_messages m
                WHERE m.request_id = r.id ORDER BY m.created_at DESC LIMIT 1) AS latest_message,
              (SELECT m.created_at FROM customer_request_messages m
                WHERE m.request_id = r.id ORDER BY m.created_at DESC LIMIT 1) AS latest_message_at,
              (SELECT a.expert_id FROM expert_request_assignments a
                WHERE a.request_id = r.id AND a.status IN ('assigned', 'in_progress')
                ORDER BY a.assigned_at DESC LIMIT 1) AS expert_id,
              (SELECT e.full_name FROM expert_request_assignments a
                JOIN experts e ON e.id = a.expert_id
                WHERE a.request_id = r.id AND a.status IN ('assigned', 'in_progress')
                ORDER BY a.assigned_at DESC LIMIT 1) AS expert_name
         FROM customer_requests r
         JOIN customer_accounts c ON c.id = r.customer_id
        ORDER BY r.updated_at DESC, r.created_at DESC
        LIMIT 300`
    ).all();
    return json({ ok: true, requests: result.results || [] });
  } catch {
    return json({ ok: false, error: "Could not load client requests. Check the customer request schema and database migration." }, 500);
  }
}
