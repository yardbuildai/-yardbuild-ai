const encoder = new TextEncoder();

export function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function hmac(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomToken(bytes = 32) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return btoa(String.fromCharCode(...data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function cookieValue(request, name) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.split(";").map((v) => v.trim()).find((v) => v.startsWith(name + "="));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

// Central permission matrix. Enforce capabilities in every API, not only in the UI.
const ADMIN_PERMISSIONS = {
  super_admin: new Set(["admin_manage", "projects_read", "projects_reply", "projects_assign", "experts_manage", "documents_read", "documents_upload", "content_manage", "audit_read"]),
  admin: new Set(["projects_read", "projects_reply", "projects_assign", "experts_manage", "documents_read", "documents_upload", "audit_read"]),
  support: new Set(["projects_read", "projects_reply", "documents_read"]),
  content_manager: new Set(["content_manage"]),
};

export function canAccess(admin, permission) {
  return Boolean(admin?.role && ADMIN_PERMISSIONS[admin.role]?.has(permission));
}

export function requirePermission(admin, permission) {
  return canAccess(admin, permission);
}

export async function currentAdmin(request, env) {
  const token = cookieValue(request, "yb_admin_session");
  if (!token || !env.DB) return null;
  const hash = await sha256(token);
  // Read the current allowlist role and status on every request. Revoking an
  // administrator therefore invalidates existing sessions immediately.
  const row = await env.DB.prepare(
    `SELECT s.email, a.role
       FROM admin_sessions s
       JOIN admin_allowlist a ON a.email = s.email
      WHERE s.id_hash = ?
        AND s.revoked_at IS NULL
        AND s.expires_at > datetime('now')
        AND a.status = 'active'`
  ).bind(hash).first();
  if (!row) return null;
  await env.DB.prepare(
    "UPDATE admin_sessions SET last_seen_at = datetime('now') WHERE id_hash = ?"
  ).bind(hash).run();
  return row;
}

export async function audit(env, actor, action, outcome = "success", metadata = null) {
  await env.DB.prepare(
    "INSERT INTO admin_audit_events (id, actor_email, actor_role, action, outcome, metadata_json) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(
    crypto.randomUUID(),
    actor?.email || null,
    actor?.role || null,
    action,
    outcome,
    metadata ? JSON.stringify(metadata) : null
  ).run();
}

export function sessionCookie(token, maxAge = 28800) {
  return `yb_admin_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}
