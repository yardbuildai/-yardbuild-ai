import { audit, canAccess, currentAdmin, json, sameOrigin } from "../_auth.js";

const validId = (value) => /^[0-9a-f-]{36}$/i.test(value || "");
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const statuses = new Set(["draft", "invited", "active", "suspended", "archived"]);
const availabilityStatuses = new Set(["available", "limited", "unavailable", "unknown"]);

function parseSpecializations(value) {
  if (!Array.isArray(value)) return null;
  const items = value.map((item) => String(item || "").trim()).filter(Boolean);
  if (items.length > 12 || items.some((item) => item.length > 80)) return null;
  return [...new Set(items)];
}

export async function onRequestPatch({ request, env, params }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Expert registry is unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canAccess(admin, "experts_manage")) return json({ ok: false, error: "Insufficient permissions" }, 403);

  const id = String(params.expertId || "");
  if (!validId(id)) return json({ ok: false, error: "Expert not found" }, 404);
  const existing = await env.DB.prepare("SELECT id, status, customer_account_id FROM experts WHERE id = ?").bind(id).first();
  if (!existing) return json({ ok: false, error: "Expert not found" }, 404);

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid request" }, 400); }

  const allowed = ["full_name", "email", "phone", "specializations", "qualification", "experience_years", "languages", "service_areas", "availability_status", "workload_capacity", "status", "internal_notes"];
  if (!Object.keys(body).some((key) => allowed.includes(key))) return json({ ok: false, error: "No editable fields supplied" }, 400);

  const sets = [];
  const values = [];
  const add = (column, value) => { sets.push(column + " = ?"); values.push(value); };

  if ("full_name" in body) {
    const value = String(body.full_name || "").trim();
    if (value.length < 2 || value.length > 160) return json({ ok: false, error: "Name must be between 2 and 160 characters" }, 400);
    add("full_name", value);
  }
  if ("email" in body) {
    const value = String(body.email || "").trim().toLowerCase();
    if (!emailPattern.test(value) || value.length > 254) return json({ ok: false, error: "Enter a valid email address" }, 400);
    add("email", value);
  }
  if ("phone" in body) {
    const value = String(body.phone || "").trim();
    if (value.length > 40) return json({ ok: false, error: "Phone is too long" }, 400);
    add("phone", value || null);
  }
  if ("specializations" in body) {
    const value = parseSpecializations(body.specializations);
    if (!value) return json({ ok: false, error: "Invalid specializations" }, 400);
    add("specializations_json", JSON.stringify(value));
  }
  if ("languages" in body) {
    const value = parseSpecializations(body.languages);
    if (!value) return json({ ok: false, error: "Invalid languages" }, 400);
    add("languages_json", JSON.stringify(value));
  }
  if ("service_areas" in body) {
    const value = parseSpecializations(body.service_areas);
    if (!value) return json({ ok: false, error: "Invalid service areas" }, 400);
    add("service_areas_json", JSON.stringify(value));
  }
  if ("availability_status" in body) {
    const value = String(body.availability_status || "");
    if (!availabilityStatuses.has(value)) return json({ ok: false, error: "Invalid availability status" }, 400);
    add("availability_status", value);
  }
  if ("workload_capacity" in body) {
    const value = body.workload_capacity === "" || body.workload_capacity == null ? null : Number(body.workload_capacity);
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 100)) return json({ ok: false, error: "Workload capacity must be between 0 and 100" }, 400);
    add("workload_capacity", value);
  }
  if ("qualification" in body) {
    const value = String(body.qualification || "").trim();
    if (value.length > 2000) return json({ ok: false, error: "Qualification is too long" }, 400);
    add("qualification", value || null);
  }
  if ("experience_years" in body) {
    const value = body.experience_years === "" || body.experience_years == null ? null : Number(body.experience_years);
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 80)) return json({ ok: false, error: "Experience must be a whole number between 0 and 80" }, 400);
    add("experience_years", value);
  }
  if ("status" in body) {
    const value = String(body.status || "");
    if (!statuses.has(value)) return json({ ok: false, error: "Invalid expert status" }, 400);
    if (value === "active" && existing.status !== "active") {
      if (!existing.customer_account_id) {
        return json({ ok: false, error: "The expert must accept the invitation and link an account before activation" }, 409);
      }
      const accepted = await env.DB.prepare(
        "SELECT id FROM expert_invitations WHERE expert_id = ? AND accepted_at IS NOT NULL AND revoked_at IS NULL LIMIT 1"
      ).bind(id).first();
      if (!accepted) {
        return json({ ok: false, error: "A verified expert invitation is required before activation" }, 409);
      }
    }
    add("status", value);
    if (value === "invited") sets.push("invited_at = COALESCE(invited_at, datetime('now'))");
    if (value === "active") sets.push("activated_at = COALESCE(activated_at, datetime('now'))");
  }
  if ("internal_notes" in body) {
    const value = String(body.internal_notes || "").trim();
    if (value.length > 5000) return json({ ok: false, error: "Internal notes are too long" }, 400);
    add("internal_notes", value || null);
  }

  sets.push("updated_at = datetime('now')");
  try {
    await env.DB.prepare("UPDATE experts SET " + sets.join(", ") + " WHERE id = ?")
      .bind(...values, id).run();
  } catch (error) {
    if (String(error?.message || "").includes("UNIQUE")) return json({ ok: false, error: "An expert with this email already exists" }, 409);
    return json({ ok: false, error: "Could not update the expert" }, 500);
  }

  await audit(env, admin, "expert_updated", "success", { expertId: id, fields: Object.keys(body).filter((key) => allowed.includes(key)) });
  return json({ ok: true, expertId: id });
}
