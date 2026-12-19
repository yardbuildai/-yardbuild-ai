# YARD BUILD AI — Administration foundation

## Scope and environment
- Work against the `test` branch and TEST Cloudflare resources only.
- Do not modify the approved public-site logo or visual design.
- Production D1, R2, secrets and deployment remain untouched.
- The current public website is a static frontend prototype; admin authentication is being added through Pages Functions.

## TEST database compatibility
The bound TEST D1 database already contains legacy tables named `users`, `sessions` and `audit_log` with a different schema. Do not apply `0001_admin_foundation.sql` to that database.
Use only `migrations/0002_admin_auth_additive.sql` for the current TEST setup. It creates separate `admin_*` tables and does not alter or delete existing data or tables.

## Administrator bootstrap
- Initial super-admin invitation target: `t35794562262@gmail.com`.
- The address is stored as a pending allowlist invitation, not as an active account.
- First successful OTP verification activates the allowlist entry.
- Never grant admin privileges from a client-supplied role, email field or localStorage value.
- No passwords, OTP codes, API keys or session tokens may be stored in source control.

## TEST Pages Functions environment variables
Configure these only in the TEST Pages project:
- `RESEND_API_KEY` — TEST Resend API key.
- `ADMIN_FROM_EMAIL` — verified sender address, e.g. the approved YARD BUILD AI sender on the configured domain.
- `AUTH_SECRET` — long random secret used to HMAC OTP values.

Do not put secret values in GitHub files or send them in chat. Production secrets must remain separate.

## Implemented admin authentication endpoints
- `POST /api/admin/request-code` — sends a 6-digit email code to an allowlisted address; code expires in 10 minutes.
- `POST /api/admin/verify-code` — verifies the code, activates a pending allowlist invitation, and issues an 8-hour HttpOnly/Secure/SameSite session cookie.
- `GET /api/admin/session` — returns the current authenticated administrator.
- `POST /api/admin/logout` — revokes the current session.

OTP hashes and session hashes are stored in D1. OTP attempts are limited to five per challenge and requests are limited to five per address per 15 minutes. Authentication events are written to `admin_audit_events`.

## Security requirements before activation
- Keep the TEST D1 and TEST R2 bindings isolated from production.
- Use Secure, HttpOnly, SameSite cookies; short OTP expiry, attempt limits and request limits.
- Check the server-side allowlist and role for every protected API request.
- Never log OTP values or session tokens.
- Hash or minimize IP data in audit records; define retention and privacy notices.
- Validate file type, size and ownership; private R2 objects, signed short-lived access URLs.
- Keep TEST and PRODUCTION databases, buckets, secrets and mail credentials separate.

## TEST administrator portal
- Open `/admin.html` on the TEST Pages domain. The page is intentionally not linked from the public navigation and is marked `noindex,nofollow`.
- The portal uses only `/api/admin/*` endpoints and the separate `yb_admin_session` HttpOnly cookie. It does not read or modify the customer `yb_customer_session` cookie.
- After sign-in it displays the authenticated administrator identity and a read-only list of experts from `/api/admin/experts`.
- Expert registry reads and writes are limited server-side to `super_admin` and `admin` roles. The customer-facing endpoints are unchanged.
- Existing sessions are checked against the current allowlist status on every request; revoking an administrator invalidates their existing session.

## Next activation and verification sequence
1. Confirm `0002_admin_auth_additive.sql` has been applied to TEST D1 only. Do not apply `0001_admin_foundation.sql` to the legacy TEST database.
2. Confirm `0005_experts_registry.sql` has been applied to TEST D1 so the `experts` table exists.
3. Configure `RESEND_API_KEY`, `ADMIN_FROM_EMAIL` and `AUTH_SECRET` in the TEST Pages project only.
4. Wait for the TEST branch deployment, then open `/admin.html` on the TEST domain.
5. Verify OTP delivery to the allowlisted administrator, login, session persistence, expert registry loading and logout.
6. Verify customer login still works independently and that a customer session cannot access `/api/admin/experts`.
7. Do not copy these settings or changes into Production until TEST checks pass.

Do not expose an admin route as a security boundary until server-side authorization is live.
