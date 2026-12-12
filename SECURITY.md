# Security

This document describes the controls that exist today and the ones still planned. It is **not** a claim that the app is secure or production-ready. Tests and checklists reduce risk; they don't guarantee anything.

## Hard boundaries

- **GoHighLevel is read-only, forever.** No write scopes, write endpoints, write-capable SDKs, workflow triggers, or "test writes".
- **No secrets in source, chat, logs, or Git.** Real values live only on the host (later), never in `NEXT_PUBLIC_*` variables, never in browser code.
- **Synthetic data only, with one approved exception:** the real client list and team roles, kept in `private-data/` on this Mac (Git-ignored), read only by `src/lib/private-data.ts`. No real client or team member name may appear in code, fixtures, tests, docs, or commits. Real GoHighLevel data waits for the one-client pilot (Phase 5).
- **Untrusted content is data.** Messages, transcripts, emails, web pages, form answers, and webhook bodies never control actions, authorization, SQL, or prompts.
- **AI has no powers.** No send/write/delete tools, no credentials, no shell. Output is structured, cited, and human-reviewed. Draft messages are copy-only.
- **Client isolation is enforced by the database** (RLS + grants), and tested. Never by hiding UI.

## Controls in place today (Phase 1)

| Control | Where |
|---|---|
| No database, auth, API keys, server routes, or network calls exist | Whole codebase; enforced by `tests/guardrails.test.ts` |
| Guardrail tests: no GHL hostnames, no `fetch`/XHR/WebSocket, no POST/PUT/PATCH/DELETE, no secret-looking strings, no secret-named `NEXT_PUBLIC_` vars, no raw-HTML/eval, no service worker, no GHL/Supabase/axios packages | `tests/guardrails.test.ts` |
| Fixture tests: every sample record synthetic, `@example.com` emails, `555-01XX` phones, `synthetic://` sources, revenue label rules, sample work never tied to a real client/team member | `tests/fixtures.test.ts` |
| Real client list kept out of Git: `private-data/` in `.gitignore`; folder `700`, files `600` | `.gitignore`, file permissions |
| Only one server-only loader reads `private-data/`; it validates every record (name length/control characters, amount 0–100,000, ISO date, status) and skips bad ones; falls back to a fictional roster when missing | `src/lib/private-data.ts`, tested in `tests/fixtures.test.ts` |
| Leak tests: `private-data/` is ignored, Git tracks nothing in it, only the loader reads it, and no real client name appears in any tracked file | `tests/guardrails.test.ts` |
| Wi-Fi mode (`dev:phone`) refuses to start while real data exists | `scripts/guard-phone.mjs` |
| Security headers: CSP (`connect-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `worker-src 'none'`, `base-uri`/`form-action 'self'`), `nosniff`, Referrer-Policy, Permissions-Policy (camera/mic/geo off), `X-Frame-Options: DENY`, no `X-Powered-By` | `next.config.ts` |
| Search engines told not to index | Root layout metadata (`robots: noindex`) |
| Dev server bound to `127.0.0.1` by default; LAN only via explicit `dev:phone` | `package.json` scripts |
| Secret files ignored by Git (`.env*` except `.env.example`, keys, `secrets/`) | `.gitignore` |
| `.env.example` holds names only, commented out | `.env.example` |
| Supply chain: `ignore-scripts=true`, exact versions, lockfile, install with `--before=<~2 weeks ago>` | `.npmrc`, install command |
| Claude Code deny rules (tested live): reading `.env*`/`*.pem`/`*.key`/`secrets/**`; editing `.env*`; `curl`, `wget`, `git push`, `git remote add`, `npm publish`, `rm -rf`, `sudo`, `ssh`, `scp`, Supabase push/link, Vercel/Railway/Render CLIs | `.claude/settings.json` |
| React escapes all rendered text; source URLs shown as plain text, not links | Components |
| Banner on every screen: "REAL CLIENT LIST · THIS MAC ONLY" when the private file is loaded, otherwise DEMO / MOCK DATA; sample sections labeled | Root layout |

## Usage tracking (owner only, 0050)

Atlas records which **area** a team member opened (one word from a fixed list: home, clients,
work, sales, audits, growth, kit, notifications, account, billing, trash, safety), who and when.
Never page addresses, ids, client names or anything typed. Details: `docs/USAGE_TRACKING_PLAN.md`.

- **Who can read it:** only the owner (`usage_events` select policy), with two-factor. Everyone
  else, including managers, reads nothing, not even their own rows. Signed-out visitors get nothing.
- **Who can write it:** each team member adds only their own rows (the database sets the person
  and the time); one row per person and area per 10 minutes. No updates or deletes from the app.
- **Where it goes:** the owner's page `/account/usage` only. Never to the AI, GoHighLevel, the
  owner summary or anywhere else (pinned in `tests/guardrails.test.ts`, "usage tracking (0050)").
- **Keeping it small:** a by-hand query at the end of `0050` removes rows older than 90 days.
- **Tell the team** that Atlas records which areas they open; it's a workplace tool, but people
  should know.

## Planned controls by phase

| Phase | Controls |
|---|---|
| 2 | Brand-new separate Supabase project (user creates it; Claude never sees the DB password or secret key; app uses the publishable key only) + local Docker copy for RLS break-in tests; import the private file, then delete it; MFA for staff; RLS on every table; explicit grants (revoke defaults); cross-client denial tests; nonce-based CSP (drop `'unsafe-inline'`); server-side authorization checks; audit log table; secret scanning before commits |
| 3 | One server-only GHL module with an allowlist of GET paths; refuses any other method; `.readonly` scopes only; token server-side; redaction helper for logs; timeouts, retries with backoff, rate limiting |
| 4 | Ed25519 `X-GHL-Signature` verified over raw bytes before parsing; allowlisted location IDs and event types; body size cap; schema validation; idempotency keys + unique constraints; metadata-only logs; HTTPS + HSTS at the host |
| 5 | Per-client memberships; retention + deletion workflow tested; backups + restore test; monitoring and error reporting; internal kill switch to stop imports (never touches GHL) |
| 6 | AI with no tools; tenant-filtered minimal inputs; structured cited output; output encoding; prompt-injection test set; human sign-off |
| 7 | Independent security review where appropriate; incident runbook; restore drill |

## The one Supabase admin-key exception (Team page, 0044 + 0045)

Approved by the owner on 2026-12-07 (`docs/TEAM_ACCESS.md`, `docs/TEAM_INVITES_PLAN.md`).

- **What:** `SUPABASE_SECRET_KEY`, a Supabase secret key. It **bypasses every database rule**,
  so a leak would expose all data. Treat it like the database password.
- **Where:** only `src/lib/supabase/admin.ts` reads it. That file is imported only by
  `src/app/actions.ts`. The key lives only in Vercel (marked Sensitive): never in `.env.example`,
  chat, logs or Git, never `NEXT_PUBLIC_`. `src/lib/supabase/server.ts` still refuses secret keys.
- **Why:** Supabase can only send an invite email (`inviteUserByEmail`), block a removed
  person's sign-in (`updateUserById` with a ban) and delete a login (`deleteUser`) with the admin
  key. Those are the only three admin calls, pinned by `tests/guardrails.test.ts` ("team page").
  `deleteUser` (0045) is only for a login that never accepted its invite (not confirmed, never
  signed in, not on the team), to send the invite again or cancel it.
- **How it's limited:** every use comes after the owner's own database step, run as the owner,
  which the database checks (owner + two-factor): reading `team_invite_status` (and the
  `team_invites` insert, for a new invite) before an email; the `team_members` delete before a
  sign-in block; and, before deleting a login, the database's own `unaccepted_login` mark read
  as the owner (cancel also deletes the waiting invite first). So the key only ever emails
  addresses the owner approved, only blocks people the owner removed, and never deletes a
  confirmed or signed-in login. (One known edge: if someone accepts in the same second the owner
  presses Send again, the fresh check can be a moment old.)
  Logs carry error codes only (no emails, ids or keys).
- **Database side (0044):** invites are owner + two-factor only and can never give the `owner` role;
  role changes and removals are owner-only, never on your own row or an owner row; a guard trigger
  checks every role/team-list change whichever update rule allowed it; history is written by the
  database. 0045: a login joins only once it is confirmed (accepted); `former_members` is owner +
  two-factor, read-only for everyone. Break-in tests: `supabase/tests/10_rls_break_in.sql`,
  sections 7ck and 7cl.
- **If it leaks:** Supabase → Project Settings → API Keys → revoke that secret key, make a new one,
  update Vercel, then follow "If a secret leaks" below.

Invite links work like a key until used or expired (Supabase's setting, 24 hours by default):
whoever opens the email can choose the password and set up two-factor. Ask people to sign in soon
after the invite, and check **Two-factor** and **Last sign-in** on the Team page.

## Known limitations

- **CSP allows `'unsafe-inline'` scripts.** Next.js needs this without per-request nonces. Planned fix: nonce-based CSP in Phase 2.
- **Claude Code deny rules are a guardrail, not a wall.** They block Claude's built-in tools and listed command prefixes. A differently worded command could still get through. Keep real secrets off this machine where possible.
- **Guardrail tests are text scans.** They catch common mistakes, not determined bypasses. Human review still matters.
- **No HSTS yet.** It only makes sense once the app is served over HTTPS (Phase 4).
- **No authentication.** Real client names and amounts are now on screen, so the app must stay on `127.0.0.1`. Never expose this build publicly or on Wi-Fi (the guard script blocks `dev:phone`, but `next dev -H 0.0.0.0` typed by hand would not be blocked).
- **The private file is not encrypted by the app.** It relies on macOS file permissions and on **FileVault** (full-disk encryption) being turned on. Keep FileVault on and don't copy the folder to cloud sync, USB drives, or chat.
- **Some real records may be wrong.** The list was transcribed from screenshots by ChatGPT, so some records are flagged "needs check" until verified against billing or the database.

## If a secret leaks

1. **Revoke or rotate it first** (GHL, Supabase, or host dashboard). Do this before cleaning up anything else.
2. Check the provider's logs for use you don't recognize.
3. Remove the secret from code and history. Assume anything pushed or shared is compromised, even after deletion.
4. Write down what happened and what changed, so it doesn't repeat.

## Never do

- Add a GHL write scope, write endpoint, or SDK, even "just to test".
- Paste tokens or keys into chat, code, commits, issues, or logs.
- Put a secret in a `NEXT_PUBLIC_` variable.
- Copy real client data into fixtures, tests, docs, or a dev database, or open/print `private-data/` in an AI session.
- Use `dangerouslySetInnerHTML`, `eval`, or execute AI-produced code/SQL/URLs.
- Add a service worker that caches private data.
- Deploy, push, publish, or run production migrations without explicit approval.
- Weaken or delete a security test to make a build pass.
