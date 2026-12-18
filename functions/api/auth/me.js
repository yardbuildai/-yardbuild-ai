import { json, currentCustomer } from "./_auth.js";

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "Account service is temporarily unavailable" }, 503);
  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false }, 401);
  return json({ ok: true, authenticated: true, customer });
}
