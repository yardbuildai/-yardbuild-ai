# YARD BUILD AI — customer email sign-in

## Scope
- TEST branch and TEST Cloudflare Pages project only.
- Customer sign-in is separate from the administrator sign-in system.
- This implementation deliberately does not read or modify the legacy `users` and `sessions` tables.
- It uses additive `customer_*` tables and the separate `yb_customer_session` cookie.
- No production resources or secrets are changed by these source commits.

## TEST D1 migration
Apply `migrations/0003_customer_auth.sql` to the TEST D1 database only. Do not apply it to production. It creates:
- `customer_accounts`
- `customer_auth_challenges`
- `customer_sessions`

Existing legacy and `admin_*` tables are not altered.

## TEST Pages environment variables
Configure these in the TEST Pages project:
- `RESEND_API_KEY` — TEST Resend API key.
- `USER_FROM_EMAIL` — verified sender address for customer sign-in mail.
- `AUTH_SECRET` — long random secret; use the same value as the admin OTP helper expects, but configure it only in the TEST environment.

Do not store secret values in Git.

## Endpoints
- `POST /api/auth/request-code` — request a six-digit email code.
- `POST /api/auth/verify-code` — verify the code, create/activate a customer account and issue a session.
- `GET /api/auth/session` — inspect the current customer session.
- `POST /api/auth/logout` — revoke the session and clear its cookie.

Codes expire after 10 minutes. A challenge permits at most five attempts. Requests are limited to five per email and fifteen per source-IP hash per 15 minutes. Codes and session tokens are never stored in plaintext. Customer sessions expire after 30 days and are stored as SHA-256 token hashes. Cookies are HttpOnly, Secure and SameSite=Lax.

## Deployment and verification
After the migration and TEST environment variables are configured, deploy the `test` branch to the TEST Pages project. Verify request-code, email delivery, successful and failed code entry, session persistence, logout, rate limiting, and that the production site/database remain unchanged.

The public account UI has not yet been connected to these endpoints. Do not treat the API implementation alone as a finished customer cabinet.
