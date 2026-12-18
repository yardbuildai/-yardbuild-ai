import { currentCustomer, json, sameOrigin } from "../auth/_auth.js";

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "Request service is temporarily unavailable" }, 503);
  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false }, 401);

  const result = await env.DB.prepare(
    `SELECT id, title, description, status, created_at, updated_at, closed_at
       FROM customer_requests
      WHERE customer_id = ?
      ORDER BY updated_at DESC
      LIMIT 100`
  ).bind(customer.id).all();

  return json({ ok: true, requests: result.results || [] });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "Invalid request origin" }, 403);
  if (!env.DB) return json({ ok: false, error: "Request service is temporarily unavailable" }, 503);

  const customer = await currentCustomer(request, env);
  if (!customer) return json({ ok: false, authenticated: false }, 401);

  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: "Invalid request" }, 400); }

  const title = String(body.title || "").trim();
  const description = String(body.description || "").trim();
  if (title.length < 3 || title.length > 120) {
    return json({ ok: false, error: "Title must be between 3 and 120 characters" }, 400);
  }
  if (description.length < 10 || description.length > 5000) {
    return json({ ok: false, error: "Description must be between 10 and 5,000 characters" }, 400);
  }

  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO customer_requests (id, customer_id, title, description) VALUES (?, ?, ?, ?)"
    ).bind(id, customer.id, title, description),
    env.DB.prepare(
      "INSERT INTO customer_request_messages (id, request_id, sender_type, sender_id, message) VALUES (?, ?, 'customer', ?, ?)"
    ).bind(crypto.randomUUID(), id, customer.id, description),
  ]);

  const created = await env.DB.prepare(
    "SELECT id, title, description, status, created_at, updated_at FROM customer_requests WHERE id = ? AND customer_id = ?"
  ).bind(id, customer.id).first();

  return json({ ok: true, request: created }, 201);
}
