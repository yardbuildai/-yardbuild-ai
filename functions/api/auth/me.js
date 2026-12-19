import { json, currentAdmin, currentCustomer } from "./_auth.js";

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "Account service is temporarily unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (admin) return json({ ok: true, authenticated: true, admin, role: "admin", roles: ["admin"] });

  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false }, 401);

  // A customer account may also own one expert profile. Only an activated
  // profile grants expert-mode access; an accepted invitation remains pending
  // until an administrator activates it.
  const expert = await env.DB.prepare(
    `SELECT id, full_name, status, specializations_json
       FROM experts
      WHERE customer_account_id = ?
      LIMIT 1`
  ).bind(customer.id).first();

  let expertProfile = null;
  let expertPending = false;
  if (expert) {
    let specializations = [];
    try { specializations = JSON.parse(expert.specializations_json || "[]"); } catch {}
    expertProfile = {
      id: expert.id,
      full_name: expert.full_name,
      status: expert.status,
      specializations
    };
    expertPending = expert.status === "invited";
  }

  const roles = ["client"];
  if (expert?.status === "active") roles.push("expert");

  return json({
    ok: true,
    authenticated: true,
    customer,
    role: "client",
    roles,
    expert: expertProfile,
    expert_pending: expertPending
  });
}
