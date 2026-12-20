import { audit, canAccess, currentAdmin, json, sameOrigin } from "../_auth.js";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseSpecializations(value) {
  if (!Array.isArray(value)) return null;
  const items = value.map((item) => String(item || "").trim()).filter(Boolean);
  if (items.length > 12 || items.some((item) => item.length > 80)) return null;
  return [...new Set(items)];
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "Expert registry is unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canAccess(admin, "experts_manage")) return json({ ok: false, error: "Insufficient permissions" }, 403);

  const result = await env.DB.prepare(
    `SELECT id, email, full_name, phone, specializations_json, qualification,
            experience_years, languages_json, service_areas_json, availability_status,
            workload_capacity, rating_average, completed_jobs,
            status, created_at, updated_at, invited_at, activated_at,
            customer_account_id,
            (SELECT accepted_at FROM expert_invitations i WHERE i.expert_id = experts.id
              ORDER BY i.created_at DESC LIMIT 1) AS invitation_accepted_at
       FROM experts
      ORDER BY CASE status WHEN 'invited' THEN 0 WHEN 'active' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END,
               full_name COLLATE NOCASE
      LIMIT 500`
  ).all();

  const experts = (result.results || []).map((row) => {
    let specializations = [];
    try { specializations = JSON.parse(row.specializations_json || "[]"); } catch {}
    let languages = [], service_areas = [];
    try { languages = JSON.parse(row.languages_json || "[]"); } catch {}
    try { service_areas = JSON.parse(row.service_areas_json || "[]"); } catch {}
    const { specializations_json, languages_json, service_areas_json, ...expert } = row;
    return { ...expert, specializations, languages, service_areas };
  });
  return json({ ok: true, experts });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Expert registry is unavailable" }, 503);
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  if (!canAccess(admin, "experts_manage")) return json({ ok: false, error: "Insufficient permissions" }, 403);

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid request" }, 400); }

  const fullName = String(body.full_name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const phone = String(body.phone || "").trim();
  const qualification = String(body.qualification || "").trim();
  const experience = body.experience_years === "" || body.experience_years == null
    ? null : Number(body.experience_years);
  const specializations = parseSpecializations(body.specializations ?? []);
  const languages = parseSpecializations(body.languages ?? []);
  const serviceAreas = parseSpecializations(body.service_areas ?? []);
  const availability = String(body.availability_status || "unknown");
  const workload = body.workload_capacity === "" || body.workload_capacity == null ? null : Number(body.workload_capacity);

  if (fullName.length < 2 || fullName.length > 160) return json({ ok: false, error: "Name must be between 2 and 160 characters" }, 400);
  if (!emailPattern.test(email) || email.length > 254) return json({ ok: false, error: "Enter a valid email address" }, 400);
  if (phone.length > 40 || qualification.length > 2000) return json({ ok: false, error: "One or more fields are too long" }, 400);
  if (experience !== null && (!Number.isInteger(experience) || experience < 0 || experience > 80)) {
    return json({ ok: false, error: "Experience must be a whole number between 0 and 80" }, 400);
  }
  if (!specializations || !languages || !serviceAreas) return json({ ok: false, error: "Invalid specializations, languages or service areas" }, 400);
  if (!["available", "limited", "unavailable", "unknown"].includes(availability)) return json({ ok: false, error: "Invalid availability status" }, 400);
  if (workload !== null && (!Number.isInteger(workload) || workload < 0 || workload > 100)) return json({ ok: false, error: "Workload capacity must be between 0 and 100" }, 400);

  const id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      `INSERT INTO experts
        (id, email, full_name, phone, specializations_json, qualification, experience_years,
         languages_json, service_areas_json, availability_status, workload_capacity, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`
    ).bind(id, email, fullName, phone || null, JSON.stringify(specializations),
      qualification || null, experience, JSON.stringify(languages), JSON.stringify(serviceAreas),
      availability, workload, admin.email).run();
  } catch (error) {
    const message = String(error?.message || "");
    if (message.includes("UNIQUE")) return json({ ok: false, error: "An expert with this email already exists" }, 409);
    return json({ ok: false, error: "Could not create the expert" }, 500);
  }

  await audit(env, admin, "expert_created", "success", { expertId: id });
  return json({
    ok: true,
    expert: { id, email, full_name: fullName, phone: phone || null,
      specializations, qualification: qualification || null,
      experience_years: experience, languages, service_areas: serviceAreas,
      availability_status: availability, workload_capacity: workload, status: "draft" }
  }, 201);
}
