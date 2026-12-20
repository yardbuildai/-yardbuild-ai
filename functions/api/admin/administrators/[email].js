import { audit, canAccess, currentAdmin, json, sameOrigin } from "../_auth.js";

const roles = new Set(["admin", "support", "content_manager"]);

export async function onRequestPatch({ request, env, params }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Administrator registry is unavailable" }, 503);
  const actor = await currentAdmin(request, env);
  if (!actor) return json({ ok: false, authenticated: false }, 401);
  if (!canAccess(actor, "admin_manage")) return json({ ok: false, error: "Only a super administrator can manage administrators" }, 403);

  const email = decodeURIComponent(String(params?.email || "")).trim().toLowerCase();
  if (!email || email === actor.email.toLowerCase()) {
    return json({ ok: false, error: "You cannot change your own administrator account here" }, 400);
  }
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid request" }, 400); }

  const existing = await env.DB.prepare(
    "SELECT email, role, status FROM admin_allowlist WHERE email = ?"
  ).bind(email).first();
  if (!existing) return json({ ok: false, error: "Administrator not found" }, 404);

  const role = body.role == null ? existing.role : String(body.role);
  const status = body.status == null ? existing.status : String(body.status);
  if (!roles.has(role) && !(role === "super_admin" && existing.role === "super_admin")) {
    return json({ ok: false, error: "Invalid administrator role" }, 400);
  }
  if (!["pending", "active", "revoked"].includes(status)) {
    return json({ ok: false, error: "Invalid administrator status" }, 400);
  }

  if (existing.role === "super_admin" && existing.status === "active" &&
      (role !== "super_admin" || status !== "active")) {
    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM admin_allowlist WHERE role = 'super_admin' AND status = 'active'"
    ).first();
    if (Number(count?.n || 0) <= 1) {
      return json({ ok: false, error: "The last active super administrator cannot be demoted or revoked" }, 409);
    }
  }

  await env.DB.prepare(
    "UPDATE admin_allowlist SET role = ?, status = ?, activated_at = CASE WHEN ? = 'active' THEN COALESCE(activated_at, datetime('now')) ELSE activated_at END WHERE email = ?"
  ).bind(role, status, status, email).run();

  if (status === "revoked") {
    await env.DB.prepare(
      "UPDATE admin_sessions SET revoked_at = datetime('now') WHERE email = ? AND revoked_at IS NULL"
    ).bind(email).run();
  }
  await audit(env, actor, "administrator_updated", "success", { email, previousRole: existing.role, role, previousStatus: existing.status, status });
  return json({ ok: true, administrator: { email, role, status } });
}
