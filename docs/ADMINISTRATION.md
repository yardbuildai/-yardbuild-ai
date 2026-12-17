# YARD BUILD AI — Administration foundation

## Scope and environment
- Work against the `test` branch and TEST Cloudflare resources only.
- Do not modify the approved public-site logo or visual design.
- Production D1, R2, secrets and deployment remain untouched.
- The current repository is a static frontend prototype. It has no Worker API, D1/R2 binding, live AI integration, customer authentication or admin authentication yet.

## Administrator bootstrap
- Initial super-admin invitation target: `t35794562262@gmail.com`.
- The address is stored as a **pending allowlist invitation**, not as an active account.
- Activation must require a verified one-time email challenge and server-side allowlist check.
- Never grant admin privileges from a client-supplied role, email field or localStorage value.
- No passwords, OTP codes, API keys or session tokens may be stored in source control.

## Proposed admin areas
1. Dashboard — system health and counts.
2. Enquiries — incoming requests, status, assignment and notes.
3. Customers — verified accounts and account status.
4. AI conversations — metadata and safe operational review; avoid exposing private content by default.
5. Photos — R2 metadata, scan state and controlled access.
6. Team & roles — least-privilege staff permissions.
7. Language QA — coverage and missing translation checks.
8. System tests — automated API checks and manual device/browser test records.
9. Security & audit — login events, denied actions, admin activity and retention.
10. Settings — integrations and environment status (secrets never displayed).

## Initial D1 schema
See `migrations/0001_admin_foundation.sql`. It defines users, pending admin allowlist, one-time auth challenges, hashed sessions, enquiries, AI conversation metadata, photo metadata and audit events.

## Security requirements before activation
- Use Cloudflare Worker endpoints; no direct D1 access from the browser.
- Hash OTPs and session identifiers; short OTP expiry, attempt limits and rate limits.
- Send OTP through a configured mail provider; never log OTP values.
- Use Secure, HttpOnly, SameSite cookies; CSRF protection for state-changing requests.
- Check admin allowlist and role on every protected API request.
- Hash or minimize IP data in audit records; define retention and privacy notices.
- Validate file type, size and ownership; private R2 objects, signed short-lived access URLs.
- Keep TEST and PRODUCTION databases, buckets, secrets and mail credentials separate.

## Next implementation sequence
1. Confirm TEST Cloudflare Pages project and create/verify a dedicated TEST D1 database and private R2 bucket.
2. Bind TEST resources to a Worker/Pages Functions API.
3. Apply the migration to TEST D1 only.
4. Implement email OTP admin login and session middleware.
5. Build the admin UI behind server-side authorization.
6. Add enquiries/photo/AI APIs as each customer-facing feature is implemented.
7. Add automated checks and a manual desktop/mobile test matrix.

Do not expose an admin route as a security boundary until the server-side authentication middleware is live.
