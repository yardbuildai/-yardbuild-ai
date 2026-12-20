import { currentCustomer, json } from "../../auth/_auth.js";
import { ensureProjectNumbers } from "../../_project-numbers.js";

async function currentActiveExpert(request, env) {
  const customer = await currentCustomer(request, env);
  if (!customer) return { error: json({ ok: false, authenticated: false }, 401) };
  const expert = await env.DB.prepare(
    `SELECT id, full_name
       FROM experts
      WHERE customer_account_id = ? AND status = 'active'
      LIMIT 1`
  ).bind(customer.id).first();
  if (!expert) return { error: json({ ok: false, error: "Active expert access is required" }, 403) };
  return { customer, expert };
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "Expert workspace is temporarily unavailable" }, 503);
  const access = await currentActiveExpert(request, env);
  if (access.error) return access.error;
  await ensureProjectNumbers(env.DB);

  const result = await env.DB.prepare(
    `SELECT r.id, r.project_number, r.title, r.description, r.status, r.created_at, r.updated_at,
            a.status AS assignment_status, a.assigned_at
       FROM expert_request_assignments a
       JOIN customer_requests r ON r.id = a.request_id
      WHERE a.expert_id = ?
        AND a.status IN ('assigned', 'in_progress')
      ORDER BY a.updated_at DESC, r.updated_at DESC
      LIMIT 100`
  ).bind(access.expert.id).all();

  return json({
    ok: true,
    expert: { id: access.expert.id, full_name: access.expert.full_name },
    requests: result.results || []
  });
}
