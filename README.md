# YARD BUILD AI
**Smart Building Solutions**

Initial static website prototype for the YARD BUILD AI test environment.

## Current prototype
- Responsive landing page focused on repair, renovation, restoration and modernisation (not new-build construction).
- Five interface languages: English, Greek, Russian, German and Romanian.
- Language preference saved in the browser.
- Local image preview for selected property photos (files are not uploaded to a server yet).
- Responsive desktop and mobile layouts.

## Cloudflare Pages
- Repository: `yardbuildai/-yardbuild-ai`
- Test branch: `test`
- Framework preset: None
- Build command: leave empty
- Build output directory: `/` (repository root)
- Root directory: leave empty

## Important
The test site now includes customer registration, project workflows, private D1/R2 document storage and a public guest AI consultation interface. The AI endpoint requires the test Workers AI binding and D1 rate-limit migration described below. Do not use the test site for sensitive or production customer data until the full privacy, access-control and retention review is complete.
Test environment deployment: `https://yardbuildai-test.pages.dev`


## Guest AI consultant (test environment)
- Public consultation is available on the landing page without account registration or project creation.
- Visitors can chat with the AI consultant and attach up to four JPG, PNG or WEBP photos (5 MB each, 16 MB total).
- Guest conversation history is kept in the current browser page only. Guest messages and photo bytes are not written to D1 or R2 and are not added to a customer project.
- The API applies a per-IP request limit using a one-way IP hash and counters in D1.
- The AI model is selected server-side through `AI_CHAT_MODEL`; default: `@cf/google/gemma-4-26b-a4b-it`.
- Required Pages bindings for the **test** environment: D1 binding `DB`, Workers AI binding `AI`, and existing secret `AUTH_SECRET` (minimum 32 characters).
- Apply migration `migrations/0010_guest_ai_limits.sql` to the **test D1 database** before testing the public AI endpoint.
- In Cloudflare Pages: Settings → Bindings → Add → Workers AI; set variable name to `AI`, then redeploy the test branch. Pages Functions AI bindings are configured in the Cloudflare dashboard.
- Do not configure the AI binding or run migrations against production as part of this test stage.
