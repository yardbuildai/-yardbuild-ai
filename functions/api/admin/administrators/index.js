import { audit, currentAdmin, json, sameOrigin } from "../_auth.js";

const canManageAdmins = (admin) => admin?.role === "super_admin";
const emailPattern = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
const roles = new Set(["admin", "support", "content_manager"]);

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "Administrator registry is unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canManageAdmins(admin)) return json({ ok: false, error: "Only a super administrator can manage administrators" }, 403);

  const result = await env.DB.prepare(
    `SELECT email, role, status, invited_at, activated_at, created_by
       FROM admin_allowlist
      ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
               email COLLATE NOCASE
      LIMIT 200`
  ).all();
  return json({ ok: true, administrators: result.results || [] });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Administrator registry is unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canManageAdmins(admin)) return json({ ok: false, error: "Only a super administrator can manage administrators" }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid request" }, 400); }
  const email = String(body.email || "").trim().toLowerCase();
  const role = String(body.role || "admin").trim();
  if (!emailPattern.test(email) || email.length > 254) return json({ ok: false, error: "Enter a valid email address" }, 400);
  if (!roles.has(role)) return json({ ok: false, error: "Choose a permitted administrator role" }, 400);

  try {
    await env.DB.prepare(
      `INSERT INTO admin_allowlist (email, role, status, invited_at, created_by)
       VALUES (?, ?, 'pending', datetime('now'), ?)`
    ).bind(email, role, admin.email).run();
  } catch (error) {
    if (String(error?.message || "").includes("UNIQUE")) {
      return json({ ok: false, error: "This email is already in the administrator registry" }, 409);
    }
    return json({ ok: false, error: "Could not add the administrator" }, 500);
  }
  await audit(env, admin, "administrator_invited", "success", { email, role });
  return json({ ok: true, administrator: { email, role, status: "pending" }, message: "Administrator added. They can sign in using the email verification code." }, 201);
}
