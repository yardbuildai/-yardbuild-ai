import { audit, currentAdmin, json, sameOrigin } from "./_auth.js";

const canManage = (admin) => ["super_admin", "admin"].includes(admin?.role);
const validId = (value) => /^[0-9a-f-]{36}$/i.test(value || "");

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "Assignment service is unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canManage(admin)) return json({ ok: false, error: "Insufficient permissions" }, 403);

  const [requests, experts] = await Promise.all([
    env.DB.prepare(
      `SELECT r.id, r.project_number, r.title, r.status, r.created_at,
              a.expert_id, e.full_name AS expert_name, a.status AS assignment_status
         FROM customer_requests r
         LEFT JOIN expert_request_assignments a
           ON a.request_id = r.id AND a.status IN ('assigned', 'in_progress')
         LEFT JOIN experts e ON e.id = a.expert_id
        WHERE r.status <> 'closed'
        ORDER BY r.created_at DESC
        LIMIT 300`
    ).all(),
    env.DB.prepare(
      `SELECT id, full_name, email
         FROM experts
        WHERE status = 'active'
        ORDER BY full_name COLLATE NOCASE
        LIMIT 300`
    ).all()
  ]);

  return json({ ok: true, requests: requests.results || [], experts: experts.results || [] });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Assignment service is unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canManage(admin)) return json({ ok: false, error: "Insufficient permissions" }, 403);

  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: "Invalid request" }, 400); }

  const requestId = String(body.request_id || "");
  const expertId = String(body.expert_id || "");
  if (!validId(requestId) || !validId(expertId)) {
    return json({ ok: false, error: "Choose a valid request and active expert" }, 400);
  }

  const [requestRow, expert] = await Promise.all([
    env.DB.prepare("SELECT id, status FROM customer_requests WHERE id = ?").bind(requestId).first(),
    env.DB.prepare("SELECT id, status FROM experts WHERE id = ?").bind(expertId).first()
  ]);
  if (!requestRow || requestRow.status === "closed") return json({ ok: false, error: "The request is unavailable or closed" }, 404);
  if (!expert || expert.status !== "active") return json({ ok: false, error: "Only an activated expert can receive an assignment" }, 409);

  const current = await env.DB.prepare(
    "SELECT id FROM expert_request_assignments WHERE request_id = ? AND status IN ('assigned', 'in_progress') LIMIT 1"
  ).bind(requestId).first();
  if (current) return json({ ok: false, error: "This request is already assigned. Revoke the current assignment before assigning another expert." }, 409);

  const assignmentId = crypto.randomUUID();
  try {
    await env.DB.prepare(
      `INSERT INTO expert_request_assignments (id, request_id, expert_id, assigned_by)
       VALUES (?, ?, ?, ?)`
    ).bind(assignmentId, requestId, expertId, admin.email).run();
  } catch (error) {
    if (String(error?.message || "").includes("UNIQUE")) {
      return json({ ok: false, error: "This request already has an active expert assignment" }, 409);
    }
    return json({ ok: false, error: "Could not assign the request" }, 500);
  }

  await audit(env, admin, "request_assigned_to_expert", "success", { requestId, expertId, assignmentId });
  return json({ ok: true, assignment: { id: assignmentId, request_id: requestId, expert_id: expertId } }, 201);
}
