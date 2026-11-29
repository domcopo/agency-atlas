# Plan: audit requests (a person runs the audit in the Claude Project, Atlas tracks and stores it)

Status: **built 2026-11-29 (owner approved; branch `audit-ceiling`).** Migration `0043_audit_requests.sql` written and break-in tested; the owner runs it in the SQL Editor.
Builds on the audit builder (`docs/AUDIT_BUILDER_PLAN.md`, `0023`) and Attach results
(`docs/AUDIT_RESULTS_PLAN.md`). The automatic in-Atlas run (`docs/AUDIT_RUN_PLAN.md`,
`docs/AUDIT_CEILING_PLAN.md`) stays as the instant "quick look".

## Why
The owner's Claude Project makes the audit they want (Semrush numbers, their layout). Semrush
works there through the Claude connector, but not from Atlas without the ~$200/month API.
Money is tight, so for now a person runs the Project and Atlas does the rest: the request,
the prompt, who's on it, the due date, the finished link, and the "it's ready" notice. When
the Semrush API is affordable, the same requests can fill themselves (later phase), with no
rebuild.

## How it works
1. **Request** (owner, manager, sales; phone or computer): from a saved SEO audit, tap
   **Request full audit**. Pick who does it (any developer, owner or manager), a due date
   (default: next business day) and an optional note. One minute.
2. **Atlas writes the brief**: the owner's **master audit prompt** (see below) with the
   INPUTS filled in from the audit: business, website, niche, services, home town and state,
   towns + radius, audit date, and the plan prices from Audits → Settings. Anything Atlas
   doesn't know (Google profile link, job value, close rate) stays `UNKNOWN` so Claude flags
   it. At the end it adds the `ATLAS-RESULTS v1` template so the numbers can come back into
   Atlas. Copy-only; Atlas never sends it anywhere. No ChatGPT step.
3. **The person assigned sees it** on their Work tab ("Audit requests", newest due first),
   with a **Copy brief** button. They tap **Start** (status: In progress).
4. **They run it in the Claude Project**, save the PDF to Google Drive, and on the request
   paste the **Drive link** and, if Claude gave one, the `ATLAS-RESULTS v1` block. Tap
   **Ready**.
5. **The requester gets a notice.** On the request they open the link, and tap **Use these
   numbers** to fill the saved audit's pages (the existing Attach results checker runs again).
   They tap **Sent** after sending it to the prospect.
6. Status line on every request: Requested → In progress → Ready → Sent (or Cancelled).

## The master audit prompt (owner's, 2026-11-29)
- The owner's "Universal SEO Audit Engine" prompt is the brief's body. Claude normally gets the
  audit right first time with it.
- It is kept **in the database, owner-editable** (Audits → Settings → "Audit prompt"), not
  hard-coded, so the owner can tune it without a code change. Code ships a starter copy with
  any real company names replaced by "the reference audit" (no real client or prospect names
  in code). The owner can paste their exact version into Settings.
- Atlas fills only the INPUTS block and the three package prices (from Settings, so prices
  always match the rest of Atlas). It never rewrites the rest of the prompt.
- Reference audit PDF: the person running it attaches it in the Claude Project (it already
  lives there); Atlas never stores or sends it.

## Who sees what (database rules, tested)
- Owner and managers: all requests.
- Sales: requests they made.
- Developers: **only requests assigned to them**. They never get access to the `audits`
  table (amounts, other audits, sales data). The brief is copied into the request when it's
  made, so they have everything they need without it.
- A developer may only change status (Start / Ready), the link and the results block on
  their own requests. Only the requester, owner or manager can cancel or mark Sent.
- Numbers reach the audit only when someone who can edit that audit taps **Use these
  numbers** (same checker as today). Developers can't write to audits.
- Two-factor (`aal2`) required, like every table.

## Database (`0043_audit_requests.sql`)
`audit_settings.project_prompt` (text, ≤ 30 KB, owner edits; everyone who can request reads).
`audit_requests`: id, audit_id, requested_by, assigned_to, status, due_on, note, brief
(text, ≤ 20 KB), result_url, results_text (≤ 400 KB), timestamps (set by the database).
- No emails or phone numbers in the note (same check as the intake).
- `result_url` must be `https://` on `drive.google.com` or `docs.google.com` (to start).
- No deletes; cancel instead.
- Break-in tests in `supabase/tests/10_rls_break_in.sql`: a developer can't read others'
  requests or any audit; sales can't read others'; nobody can change requested_by or the
  brief afterwards.
- The app keeps working before 0043 is run ("needs 0043").

## App changes
- `src/lib/audit/request.ts` (new, pure, tested): `buildProjectBrief`, status rules
  (`canMove(role, from, to)`), link check.
- `src/app/actions.ts`: `requestAudit`, `moveAuditRequest`, `saveAuditRequestResult`,
  `useAuditRequestResults` (calls the same checker as `attachAuditResults`). Each starts
  with `notWhilePreviewing()`.
- `data-source.ts`: read requests.
- Screens: **Request full audit** card on `/audits/[id]`; request list on `/audits`
  (owner/managers/sales); **Audit requests** card on Work for whoever is assigned;
  notice when Ready (existing notifications if their rules allow it, otherwise a badge).

## Before it works for developers (owner to check, outside the app)
Developers need their own way into the Claude Project and Semrush, without the owner's
password: e.g. a Claude Team seat that shares the Project, and a Semrush user seat (Semrush
plans limit users). If that's not possible yet, the owner runs requests themselves; the rest
works the same.

## Risks
- Prospect business details (name, website, towns) go to the developer assigned. Business
  facts only; no personal contact details.
- A Drive link can be shared wider than intended: set Drive sharing to the agency, not
  "anyone with the link", unless sending to the prospect.
- Claude Project numbers are made by Claude, not Atlas's own math. The checker catches bad
  shapes and ranges, not every mistake, so whoever runs it skims the headline numbers.

## Testing
Unit tests (brief, status rules, link check), guardrails (no new network calls, actions
start with the preview check), RLS break-in tests, `npm run check`, then a live run: request
on the Mahoning audit, assign, move through each status, use the numbers.

## Done means
A rep can request a full audit from a phone, the assigned person sees only their requests
with a ready-to-copy brief, the link and numbers come back into Atlas, the rep is told, and
every step is locked by the database and tested.

## Later (not in this build)
- Semrush API month-long test: requests fill themselves.
- PDF uploads stored in Atlas (needs storage rules), and audits shown in the client portal.

## Owner answers (2026-11-29)
- Build it with 0043. Developers can see audit requests (only their own).
- The master audit prompt is the brief; prices come from Audits → Settings (plans).

## As built
- `0043_audit_requests.sql`: `audit_settings.project_prompt`; `audit_requests` with RLS,
  `private.audit_request_guard` (who may change what, allowed moves, stamps, assignee must be a
  linked developer/owner/manager), notices `audit_request` / `audit_ready`. 39 break-in tests (7cj).
- `src/lib/audit/project-prompt.ts` (starter copy, reference company name removed),
  `src/lib/audit/request.ts` (`buildProjectBrief`: prompt + INPUTS block + ATLAS-RESULTS template;
  typed values kept to one line; `requestMoves` mirrors the guard; `isResultUrl`;
  `nextBusinessDay`). Tests: `tests/audit-request.test.ts`.
- Actions: `requestAudit`, `moveAuditRequest`, `saveAuditRequestWork`, `assignAuditRequest`,
  `saveProjectPrompt`; `attachAuditResults` marks the request's numbers used when it came from one.
- Screens: `/audits/requests` (list), `/audits/requests/[id]` (brief, buttons, assign, Drive link +
  reply, "Use these numbers" = Attach results prefilled), "Full audit (Claude Project)" card on each
  saved SEO audit, "Audit requests" row on `/audits`, the prompt in Audits → Settings, a Work card
  for developers, two new notice kinds (also fixed: mutes for kinds added after 0017 now save).
- Sales can't pick who runs it (they can't read the team); the owner/managers are told and assign.
- Developers' preview mode doesn't open request pages (look-only preview is unchanged).
