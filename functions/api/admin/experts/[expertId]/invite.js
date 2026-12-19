import { audit, currentAdmin, json, sameOrigin } from "../../_auth.js";

const canManage = (admin) => ["super_admin", "admin"].includes(admin?.role);
const validId = (value) => /^[0-9a-f-]{36}$/i.test(value || "");

export async function onRequestPost({ request, env, params }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Expert registry is unavailable" }, 503);
  if (!env.RESEND_API_KEY || !env.USER_FROM_EMAIL) {
    return json({ ok: false, error: "Invitation email is not configured" }, 503);
  }

  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canManage(admin)) return json({ ok: false, error: "Insufficient permissions" }, 403);

  const expertId = String(params.expertId || "");
  if (!validId(expertId)) return json({ ok: false, error: "Expert not found" }, 404);

  const expert = await env.DB.prepare(
    "SELECT id, email, full_name, status, customer_account_id FROM experts WHERE id = ?"
  ).bind(expertId).first();

  if (!expert) return json({ ok: false, error: "Expert not found" }, 404);
  if (expert.customer_account_id) {
    return json({ ok: false, error: "This expert profile is already linked to an account" }, 409);
  }
  if (!["draft", "invited"].includes(expert.status)) {
    return json({ ok: false, error: "Only draft or invited expert profiles can be invited" }, 409);
  }

  const tokenBytes = new Uint8Array(32);
  crypto.getRandomValues(tokenBytes);
  const token = btoa(String.fromCharCode(...tokenBytes))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const tokenHash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const invitationId = crypto.randomUUID();
  const origin = new URL(request.url).origin;
  const invitationUrl = origin + "/?expert_invite=" + encodeURIComponent(token);

  // Retire any earlier unaccepted invitation before creating a replacement.
  await env.DB.prepare(
    "UPDATE expert_invitations SET revoked_at = datetime('now') WHERE expert_id = ? AND accepted_at IS NULL AND revoked_at IS NULL"
  ).bind(expertId).run();

  await env.DB.prepare(
    `INSERT INTO expert_invitations
       (id, expert_id, email, token_hash, expires_at, created_by)
     VALUES (?, ?, ?, ?, datetime('now', '+7 days'), ?)`
  ).bind(invitationId, expertId, expert.email, tokenHash, admin.email).run();

  await env.DB.prepare(
    "UPDATE experts SET status = 'invited', invited_at = datetime('now'), updated_at = datetime('now') WHERE id = ?"
  ).bind(expertId).run();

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
        to: [expert.email],
        subject: "Invitation to join YARD BUILD AI as an expert",
        text: `Hello ${expert.full_name},\n\nYou have been invited to join YARD BUILD AI as an expert.\n\nOpen this secure invitation link and sign in with ${expert.email}:\n${invitationUrl}\n\nThe link expires in 7 days and can be used once.\n\nIf you were not expecting this invitation, you can ignore this email.`,
      }),
    });
  } catch (error) {
    console.error("[expert-invitation] Email delivery failed:", error instanceof Error ? error.message : String(error));
    await env.DB.prepare("UPDATE expert_invitations SET revoked_at = datetime('now') WHERE id = ?").bind(invitationId).run();
    await env.DB.prepare("UPDATE experts SET status = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(expert.status, expertId).run();
    return json({ ok: false, error: "Could not send the invitation email. Please try again later." }, 502);
  }

  if (!mail.ok) {
    console.error("[expert-invitation] Resend rejected the email:", mail.status);
    await env.DB.prepare("UPDATE expert_invitations SET revoked_at = datetime('now') WHERE id = ?").bind(invitationId).run();
    await env.DB.prepare("UPDATE experts SET status = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(expert.status, expertId).run();
    return json({ ok: false, error: "Could not send the invitation email. Please try again later." }, 502);
  }

  await audit(env, admin, "expert_invitation_sent", "success", { expertId, invitationId });
  await env.DB.prepare(
    `INSERT INTO expert_audit_events (id, expert_id, actor_email, actor_role, action, outcome, metadata_json)
     VALUES (?, ?, ?, ?, 'invitation_sent', 'success', ?)`
  ).bind(crypto.randomUUID(), expertId, admin.email, admin.role,
    JSON.stringify({ invitationId })).run();

  return json({ ok: true, message: "Invitation sent", expiresInDays: 7 });
}
