import { hmac, json, randomToken, sameOrigin } from "./_auth.js";

function makeCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => String(value % 10)).join("");
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB || !env.RESEND_API_KEY || !env.USER_FROM_EMAIL || !env.AUTH_SECRET) {
    return json({ ok: false, error: "Email sign-in is temporarily unavailable" }, 503);
  }

  const adminRequest = request.clone();
  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: "Invalid request" }, 400); }

  const email = String(body.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json({ ok: false, error: "Enter a valid email address" }, 400);
  }

  // Admins use this same public sign-in form, but keep the separate admin OTP/session.
  const administrator = await env.DB.prepare(
    "SELECT email FROM admin_allowlist WHERE email = ? AND status IN ('pending', 'active')"
  ).bind(email).first();
  if (administrator) {
    const { onRequestPost: requestAdminCode } = await import("../admin/request-code.js");
    return requestAdminCode({ request: adminRequest, env });
  }

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipHash = await hmac("customer-auth-ip:" + ip, env.AUTH_SECRET);
  const limits = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM customer_auth_challenges
         WHERE email = ? AND created_at > datetime('now', '-15 minutes')) AS email_count,
       (SELECT COUNT(*) FROM customer_auth_challenges
         WHERE request_ip_hash = ? AND created_at > datetime('now', '-15 minutes')) AS ip_count`
  ).bind(email, ipHash).first();

  if ((limits?.email_count || 0) >= 5 || (limits?.ip_count || 0) >= 15) {
    return json({ ok: false, error: "Too many requests. Please try again later." }, 429);
  }

  const code = makeCode();
  const codeHash = await hmac("customer_login:" + email + ":" + code, env.AUTH_SECRET);

  await env.DB.prepare(
    "UPDATE customer_auth_challenges SET consumed_at = datetime('now') WHERE email = ? AND consumed_at IS NULL"
  ).bind(email).run();

  await env.DB.prepare(
    `INSERT INTO customer_auth_challenges
       (id, email, code_hash, expires_at, request_ip_hash)
     VALUES (?, ?, ?, datetime('now', '+10 minutes'), ?)`
  ).bind(crypto.randomUUID(), email, codeHash, ipHash).run();

  let mail;
  try {
    mail = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.USER_FROM_EMAIL,
        to: [email],
        subject: "Your YARD BUILD AI sign-in code",
        text: `Your sign-in code is: ${code}\n\nIt expires in 10 minutes. If you did not request this code, you can ignore this email.`,
      }),
    });
  } catch (error) {
    console.error("[customer-auth] Resend network request failed:", error instanceof Error ? error.message : String(error));
    await env.DB.prepare(
      "UPDATE customer_auth_challenges SET consumed_at = datetime('now') WHERE email = ? AND consumed_at IS NULL"
    ).bind(email).run();
    return json({ ok: false, error: "Could not send the sign-in email. Please try again later." }, 502);
  }

  if (!mail.ok) {
    const resendError = (await mail.text()).slice(0, 2000);
    console.error("[customer-auth] Resend rejected sign-in email:", mail.status, resendError);
    await env.DB.prepare(
      "UPDATE customer_auth_challenges SET consumed_at = datetime('now') WHERE email = ? AND consumed_at IS NULL"
    ).bind(email).run();
    return json({ ok: false, error: "Could not send the sign-in email. Please try again later." }, 502);
  }

  return json({ ok: true, message: "If the address can receive sign-in mail, a code has been sent." });
}
