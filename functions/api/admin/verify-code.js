import { audit, hmac, json, randomToken, sameOrigin, sessionCookie, sha256 } from "./_auth.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB || !env.AUTH_SECRET) return json({ ok: false, error: "Admin authentication is not configured" }, 503);

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid request" }, 400); }
  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) {
    return json({ ok: false, error: "Invalid email or code" }, 400);
  }

  const admin = await env.DB.prepare(
    "SELECT email, role, status FROM admin_allowlist WHERE email = ? AND status IN ('pending','active')"
  ).bind(email).first();
  if (!admin) return json({ ok: false, error: "The code is invalid or expired" }, 401);

  const challenge = await env.DB.prepare(
    "SELECT id, code_hash, attempts FROM admin_auth_challenges WHERE email = ? AND consumed_at IS NULL AND expires_at > datetime('now') ORDER BY created_at DESC LIMIT 1"
  ).bind(email).first();
  if (!challenge || challenge.attempts >= 5) return json({ ok: false, error: "The code is invalid or expired" }, 401);

  const supplied = await hmac(email + ":" + code, env.AUTH_SECRET);
  if (supplied !== challenge.code_hash) {
    await env.DB.prepare("UPDATE admin_auth_challenges SET attempts = attempts + 1 WHERE id = ?").bind(challenge.id).run();
    await audit(env, { email, role: admin.role }, "admin_otp_verify", "denied");
    return json({ ok: false, error: "The code is invalid or expired" }, 401);
  }

  await env.DB.prepare("UPDATE admin_auth_challenges SET consumed_at = datetime('now') WHERE id = ?").bind(challenge.id).run();
  if (admin.status === "pending") {
    await env.DB.prepare(
      "UPDATE admin_allowlist SET status = 'active', activated_at = datetime('now') WHERE email = ? AND status = 'pending'"
    ).bind(email).run();
  }

  const token = randomToken(32);
  const tokenHash = await sha256(token);
  await env.DB.prepare(
    "INSERT INTO admin_sessions (id_hash, email, role, expires_at) VALUES (?, ?, ?, datetime('now', '+8 hours'))"
  ).bind(tokenHash, email, admin.role).run();

  await audit(env, { email, role: admin.role }, "admin_login");
  return json(
    { ok: true, admin: { email, role: admin.role } },
    200,
    { "Set-Cookie": sessionCookie(token) }
  );
}
