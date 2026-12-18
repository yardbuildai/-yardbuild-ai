import { audit, cookieValue, currentAdmin, json, sameOrigin, sha256 } from "./_auth.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  const admin = await currentAdmin(request, env);
  const token = cookieValue(request, "yb_admin_session");
  if (token) {
    await env.DB.prepare("UPDATE admin_sessions SET revoked_at = datetime('now') WHERE id_hash = ?")
      .bind(await sha256(token)).run();
  }
  if (admin) await audit(env, admin, "admin_logout");
  return json({ ok: true }, 200, {
    "Set-Cookie": "yb_admin_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
  });
}
