import { currentCustomer, json, sameOrigin, sha256 } from "../../auth/_auth.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Account service is temporarily unavailable" }, 503);

  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false, error: "Sign in before accepting an expert invitation" }, 401);

  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: "Invalid request" }, 400); }

  const token = String(body.token || "").trim();
  if (token.length < 40 || token.length > 100 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    return json({ ok: false, error: "This invitation is invalid or has expired" }, 400);
  }

  const tokenHash = await sha256(token);
  const invitation = await env.DB.prepare(
    `SELECT i.id, i.expert_id, i.email, e.full_name
       FROM expert_invitations i
       JOIN experts e ON e.id = i.expert_id
      WHERE i.token_hash = ?
        AND i.accepted_at IS NULL
        AND i.revoked_at IS NULL
        AND i.expires_at > datetime('now')
        AND lower(i.email) = lower(?)
        AND lower(e.email) = lower(i.email)
        AND e.status = 'invited'`
  ).bind(tokenHash, customer.email).first();

  if (!invitation) {
    return json({ ok: false, error: "This invitation is invalid, expired, already used, or belongs to another email address" }, 400);
  }

  // Both writes run in one D1 batch. The conditional expert update prevents
  // a different customer account from claiming the same expert profile.
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE experts
          SET customer_account_id = ?, status = 'active',
              activated_at = COALESCE(activated_at, datetime('now')),
              updated_at = datetime('now')
        WHERE id = ?
          AND lower(email) = lower(?)
          AND status = 'invited'
          AND (customer_account_id IS NULL OR customer_account_id = ?)
          AND EXISTS (
            SELECT 1 FROM expert_invitations i
             WHERE i.id = ? AND i.token_hash = ?
               AND i.accepted_at IS NULL AND i.revoked_at IS NULL
               AND i.expires_at > datetime('now')
               AND lower(i.email) = lower(?)
          )`
    ).bind(customer.id, invitation.expert_id, customer.email, customer.id,
      invitation.id, tokenHash, customer.email),
    env.DB.prepare(
      `UPDATE expert_invitations
          SET accepted_at = datetime('now'), accepted_customer_id = ?
        WHERE id = ? AND token_hash = ?
          AND accepted_at IS NULL AND revoked_at IS NULL
          AND expires_at > datetime('now')
          AND lower(email) = lower(?)
          AND EXISTS (
            SELECT 1 FROM experts e
             WHERE e.id = expert_invitations.expert_id
               AND e.customer_account_id = ?
          )`
    ).bind(customer.id, invitation.id, tokenHash, customer.email, customer.id),
  ]);

  const expertLinked = Number(results?.[0]?.meta?.changes || 0) === 1;
  const invitationAccepted = Number(results?.[1]?.meta?.changes || 0) === 1;
  if (!expertLinked || !invitationAccepted) {
    return json({ ok: false, error: "The invitation could not be accepted. It may have already been used." }, 409);
  }

  await env.DB.prepare(
    `INSERT INTO expert_audit_events
       (id, expert_id, actor_email, actor_role, action, outcome, metadata_json)
     VALUES (?, ?, ?, 'expert', 'invitation_accepted', 'success', ?)`
  ).bind(crypto.randomUUID(), invitation.expert_id, customer.email,
    JSON.stringify({ invitationId: invitation.id, customerAccountId: customer.id })).run();

  return json({
    ok: true,
    role: "expert",
    expert: { id: invitation.expert_id, full_name: invitation.full_name },
    message: "Your expert invitation has been accepted.",
  });
}
