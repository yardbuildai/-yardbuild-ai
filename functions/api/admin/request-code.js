import { audit, hmac, json, randomToken, sameOrigin } from "./_auth.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB || !env.RESEND_API_KEY || !env.ADMIN_FROM_EMAIL || !env.AUTH_SECRET) {
    return json({ ok: false, error: "Admin authentication is not configured" }, 503);
  }

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid request" }, 400); }
  const email = String(body.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json({ ok: false, error: "Enter a valid email address" }, 400);
  }

  const allowed = await env.DB.prepare(
    "SELECT email, role, status FROM admin_allowlist WHERE email = ? AND status IN ('pending','active')"
  ).bind(email).first();

  // Do not reveal whether an address is on the administrator allowlist.
  if (!allowed) return json({ ok: true, message: "If the address is authorised, a sign-in code will be sent." });

  const recent = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM admin_auth_challenges WHERE email = ? AND created_at > datetime('now', '-15 minutes')"
  ).bind(email).first();
  if ((recent?.n || 0) >= 5) return json({ ok: false, error: "Too many requests. Try again in 15 minutes." }, 429);

  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
  const codeHash = await hmac(email + ":" + code, env.AUTH_SECRET);
  await env.DB.prepare(
    "UPDATE admin_auth_challenges SET consumed_at = datetime('now') WHERE email = ? AND consumed_at IS NULL"
  ).bind(email).run();
  await env.DB.prepare(
    "INSERT INTO admin_auth_challenges (id, email, code_hash, expires_at) VALUES (?, ?, ?, datetime('now', '+10 minutes'))"
  ).bind(crypto.randomUUID(), email, codeHash).run();

  const mail = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.ADMIN_FROM_EMAIL,
      to: [email],
      subject: "Your YARD BUILD AI admin sign-in code",
      text: `Your administrator sign-in code is: ${code}\n\nIt expires in 10 minutes. If you did not request this code, you can ignore this email.`,
    }),
  });

  if (!mail.ok) {
    await audit(env, null, "admin_otp_send", "error", { email, providerStatus: mail.status });
    return json({ ok: false, error: "Could not send the sign-in email. Please try again later." }, 502);
  }

  await audit(env, { email, role: allowed.role }, "admin_otp_requested");
  return json({ ok: true, message: "If the address is authorised, a sign-in code will be sent." });
}
