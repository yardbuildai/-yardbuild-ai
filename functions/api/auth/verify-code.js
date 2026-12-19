import { hmac, json, randomToken, sameOrigin, customerSessionCookie, sha256 } from "./_auth.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB || !env.AUTH_SECRET) {
    return json({ ok: false, error: "Email sign-in is temporarily unavailable" }, 503);
  }

  const adminRequest = request.clone();
  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: "Invalid request" }, 400); }

  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 254 || !/^\d{6}$/.test(code)) {
    return json({ ok: false, error: "The code is invalid or expired" }, 400);
  }

  // Admins use the same OTP form, but verification creates only an admin session.
  const administrator = await env.DB.prepare(
    "SELECT email FROM admin_allowlist WHERE email = ? AND status IN ('pending', 'active')"
  ).bind(email).first();
  if (administrator) {
    const { onRequestPost: verifyAdminCode } = await import("../admin/verify-code.js");
    return verifyAdminCode({ request: adminRequest, env });
  }

  const challenge = await env.DB.prepare(
    `SELECT id, code_hash, attempts
       FROM customer_auth_challenges
      WHERE email = ? AND consumed_at IS NULL
        AND expires_at > datetime('now')
      ORDER BY created_at DESC LIMIT 1`
  ).bind(email).first();

  if (!challenge || challenge.attempts >= 5) {
    return json({ ok: false, error: "The code is invalid or expired" }, 401);
  }

  const supplied = await hmac("customer_login:" + email + ":" + code, env.AUTH_SECRET);
  if (supplied !== challenge.code_hash) {
    await env.DB.prepare(
      "UPDATE customer_auth_challenges SET attempts = attempts + 1 WHERE id = ? AND consumed_at IS NULL AND attempts < 5"
    ).bind(challenge.id).run();
    return json({ ok: false, error: "The code is invalid or expired" }, 401);
  }

  // Atomically consume the challenge so two simultaneous verification requests
  // cannot both mint a session from the same one-time code.
  const claimed = await env.DB.prepare(
    `UPDATE customer_auth_challenges
        SET consumed_at = datetime('now')
      WHERE id = ? AND consumed_at IS NULL
        AND expires_at > datetime('now') AND attempts < 5
        AND code_hash = ?
      RETURNING id`
  ).bind(challenge.id, supplied).first();

  if (!claimed) return json({ ok: false, error: "The code is invalid or expired" }, 401);

  const accountId = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO customer_accounts (id, email)
     VALUES (?, ?)
     ON CONFLICT(email) DO UPDATE SET updated_at = datetime('now')
     WHERE customer_accounts.status = 'active'`
  ).bind(accountId, email).run();

  const account = await env.DB.prepare(
    "SELECT id, email, status FROM customer_accounts WHERE email = ?"
  ).bind(email).first();

  if (!account || account.status !== "active") {
    return json({ ok: false, error: "This account is unavailable. Please contact support." }, 403);
  }

  const token = randomToken(32);
  const tokenHash = await sha256(token);
  await env.DB.prepare(
    "INSERT INTO customer_sessions (id_hash, customer_id, expires_at) VALUES (?, ?, datetime('now', '+30 days'))"
  ).bind(tokenHash, account.id).run();

  return json(
    { ok: true, customer: { id: account.id, email: account.email } },
    200,
    { "Set-Cookie": customerSessionCookie(token) }
  );
}
