import { canAccess, currentAdmin, json } from "./_auth.js";

const allowedOutcomes = new Set(["success", "denied", "error"]);

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "Audit log is unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canAccess(admin, "audit_read")) return json({ ok: false, error: "Insufficient permissions" }, 403);

  const url = new URL(request.url);
  const actor = String(url.searchParams.get("actor") || "").trim().toLowerCase().slice(0, 254);
  const action = String(url.searchParams.get("action") || "").trim().slice(0, 100);
  const outcome = String(url.searchParams.get("outcome") || "").trim();
  const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") || "50", 10) || 50));

  if (outcome && !allowedOutcomes.has(outcome)) {
    return json({ ok: false, error: "Invalid audit outcome filter" }, 400);
  }

  const conditions = [];
  const values = [];
  if (actor) { conditions.push("LOWER(COALESCE(actor_email, '')) LIKE ?"); values.push("%" + actor.replace(/[\\%_]/g, "\\$&") + "%"); }
  if (action) { conditions.push("action = ?"); values.push(action); }
  if (outcome) { conditions.push("outcome = ?"); values.push(outcome); }

  const where = conditions.length ? "WHERE " + conditions.join(" AND ") : "";
  const result = await env.DB.prepare(
    `SELECT id, actor_email, actor_role, action, outcome, metadata_json, created_at
       FROM admin_audit_events
       ${where}
      ORDER BY created_at DESC, id DESC
      LIMIT ?`
  ).bind(...values, limit).all();

  return json({ ok: true, events: result.results || [], limit });
}
