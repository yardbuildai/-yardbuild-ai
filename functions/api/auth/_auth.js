import { currentAdmin, hmac, json, randomToken, sameOrigin, sha256 } from "../admin/_auth.js";

export { currentAdmin, json, sameOrigin };

export function customerSessionCookie(token, maxAge = 2592000) {
  return `yb_customer_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearCustomerSessionCookie() {
  return "yb_customer_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
}

export async function currentCustomer(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  const item = cookie.split(";").map((part) => part.trim())
    .find((part) => part.startsWith("yb_customer_session="));
  if (!item) return null;
  let token;
  try { token = decodeURIComponent(item.slice("yb_customer_session=".length)); }
  catch { return null; }
  if (!token || token.length > 200) return null;

  const idHash = await sha256(token);
  const row = await env.DB.prepare(
    `SELECT c.id, c.email
       FROM customer_sessions s
       JOIN customer_accounts c ON c.id = s.customer_id
      WHERE s.id_hash = ?
        AND s.revoked_at IS NULL
        AND s.expires_at > datetime('now')
        AND c.status = 'active'
        AND NOT EXISTS (
          SELECT 1 FROM admin_allowlist a
           WHERE a.email = c.email AND a.status IN ('pending', 'active')
        )`
  ).bind(idHash).first();

  if (!row) return null;
  await env.DB.prepare(
    "UPDATE customer_sessions SET last_seen_at = datetime('now') WHERE id_hash = ?"
  ).bind(idHash).run();
  return row;
}

export { hmac, randomToken, sha256 };
