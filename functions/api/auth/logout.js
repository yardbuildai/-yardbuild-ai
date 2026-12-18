import { clearCustomerSessionCookie, currentCustomer, json, sameOrigin, sha256 } from "./_auth.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Authentication is unavailable" }, 503);

  const customer = await currentCustomer(request, env);
  const cookie = request.headers.get("Cookie") || "";
  const item = cookie.split(";").map((part) => part.trim())
    .find((part) => part.startsWith("yb_customer_session="));

  if (item) {
    let token = "";
    try { token = decodeURIComponent(item.slice("yb_customer_session=".length)); }
    catch { token = ""; }
    if (token && token.length <= 200) {
      await env.DB.prepare(
        "UPDATE customer_sessions SET revoked_at = datetime('now') WHERE id_hash = ? AND revoked_at IS NULL"
      ).bind(await sha256(token)).run();
    }
  }

  return json({ ok: true, signedOut: Boolean(customer) }, 200, {
    "Set-Cookie": clearCustomerSessionCookie(),
  });
}
