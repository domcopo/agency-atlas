# Team page plan (0044 + 0045): invites, team list, change role, remove, link on accept, former members

Status: **0044 approved and run on live 2026-12-07. 0045 approved 2026-12-07, built on branch
`login-fix`, not yet tested** (the owner runs `npm run check` and `npm run test:rls`) and not run
anywhere. Section "0045" below supersedes the 0044 notes it mentions.
How-to for the owner: `docs/TEAM_ACCESS.md`.

## What it does

Account → Team (owner only, everywhere):
1. **Invite:** email, display name, role (manager / developer / sales / va, never owner), team-list
   person (required for developer and manager; "New person…" adds one). Supabase emails an invite →
   `/auth/confirm` → `/welcome` (choose a password, 12–72) → `/mfa` → Home. No SQL.
2. **Team list** (`team_overview`): name, role, team-list person, two-factor on / not set up, last
   sign-in. No emails.
3. **Change role** (and team-list person) for anyone except owners and yourself.
4. **Remove access:** deletes the team row, then blocks sign-in. Invite the same email to add them back.

Also fixes the redirect loop: people not on the team go to `/no-access` (was `/login?not-on-team=1`,
which `/login` bounced back to `/`).

## Database (0044)

- `team_invites` (owner + two-factor; never `owner`; no edits or deletes from the app). Triggers link
  a login to its unused invite when Supabase creates it, or right away if the login already exists.
  `used_at` = when it was **linked** (Supabase creates the login when the email goes out), so the
  screen says "Linked", not "Accepted".
- `team_overview` view (like `my_work`): owner + two-factor only; reads `auth.mfa_factors` and
  `auth.users.last_sign_in_at`. Supabase's advisor may flag it ("exposes auth.users"): expected.
- `team_change_role` update rule + `team_remove` delete rule: owner, never own row, never an owner
  row, role in the four, developer/manager need `staff_id`. The 0002 two-factor rule still applies.
- `team_members_change_guard`: checks every role/staff change whichever update rule allowed it
  (0020's `team_link_ghl_user` had no row or value limits). The SQL Editor (no signed-in user) is allowed.
- `team_members_history`: on delete, removes the used invite (so the email can be invited again);
  writes `team_role_changed` / `team_removed` to `activity`; `team_invited` is written when an invite
  links. Only when someone is signed in (`activity.actor` is required), so SQL Editor fixes aren't logged.
- `activity_kind_check` = 0021's list + the three team kinds.

## App

- `src/lib/supabase/admin.ts`: the one admin-key file (`sendTeamInvite`, `blockSignIn`).
- `src/app/actions.ts`: `inviteTeamMember`, `changeTeamRole`, `removeTeamMember`, `setFirstPassword`.
  Each: `notWhilePreviewing()`, owner check, the database step as the owner first, admin key after.
- `src/lib/data-source.ts`: `getTeamSetup()` ("needs_0044" before the update runs).
- `src/lib/team.ts` (rules, tested in `tests/team.test.ts`), `src/lib/welcome.ts` (cookie).
- Screens: `src/app/(app)/account/team/page.tsx`, `src/components/forms/TeamForms.tsx`,
  `src/app/welcome/page.tsx` + `WelcomePasswordForm.tsx`, `src/app/no-access/page.tsx`,
  login message for `?link=expired|bad`, Team link on Account (owner only).
- `src/app/auth/confirm/route.ts`: GET only, `type=invite` + `token_hash` (≤200), sets the 15-minute
  welcome cookie.
- `src/proxy.ts`: signed out → `/login`, `/auth/confirm`; aal1 → `/mfa`, `/welcome`, `/auth/confirm`;
  aal2 on any of those → `/`.

## Known edges

- A salesperson with Scout prospects assigned can't be removed (0024's `assigned_to` has no delete
  rule); the screen says to release or reassign them first.
- Every foreign key to team_members (listed in 0044 section 4): the one-row-per-person settings
  (sales target, audit cap, Scout cap) cascade; Scout prospects block the removal; ideas and personal
  goals are KEPT: 0044 points them at the login (auth.users) instead of the team row, so they keep
  their author and come back if the person is re-added. (Moving them to the owner was rejected: it
  misattributes them, and 0036's guards forbid it and would stamp every idea "reviewed".) A new
  trigger keeps "goals only for team members".
- Managers can read the new history lines (activity is owner + managers); they have no client, so
  they don't show on client timelines.
- (0044) Resend = add the same email again. Replaced in 0045 by **Send again** / **Cancel invite**.
- Owner setup steps (secret key, SITE_URL, redirect URL, invite email template, own SMTP sender):
  `docs/TEAM_ACCESS.md`.

## 0045: link on accept, resend/cancel, former members, automatic work profile

How the pieces fit: `private.link_team_invite` is still the only place a login joins the team.
- **A. Link on accept.** It now links only a **confirmed** login. Supabase creates the login,
  unconfirmed, when the invite email goes out. When the person opens the link, Supabase confirms
  the email; a new trigger (`link_team_invite_on_confirm`, after update of `email_confirmed_at`)
  links them. A login that was already confirmed (a returning person) is linked as soon as the
  invite is added. `used_at` now means **accepted**: the list says Waiting / Joined. The two
  auth.users triggers keep "never block Supabase" (exception → warning, no link = no access).
- **C. Former members.** On removal, `team_members_history` also writes `former_members`
  (login, email, display name, role, work profile, when, by whom; owner + two-factor, select
  only, no app writes). When that login joins again, the link step gives back the same work
  profile when the invite names none (or the same one) and no other login has it, deletes the
  former row, and writes "X came back as role (work history restored)" to history.
- **B. Resend / cancel** is safe only because of A: an unaccepted invite leaves a login that is
  unconfirmed, never signed in and not on the team. The owner-only view `team_invite_status`
  marks exactly those (`unaccepted_login`). The app reads it, as the owner, and only then calls
  `deleteUnacceptedInvitee` (`auth.admin.deleteUser`, the third and last admin call) to send a
  fresh invite (**Send again**) or after deleting the waiting invite (**Cancel invite**; new
  delete rule `team_invites_cancel`: owner, `used_at is null`). A returning person's login
  is confirmed, so it is never deleted: it is relinked and unblocked.
- **Work profile** (`pickWorkProfile` in `src/lib/team.ts`, tested): sales/VA none; developer /
  manager: same-name free profile → use; none → create with the display name (developer →
  seo_developer, manager → client_manager); taken by someone else or name > 40 → ask under
  "Advanced: link to a different work profile". Role changes use the same rule.
- **D. Send errors** in plain English (`inviteSendProblem`): Supabase's email limit, built-in
  email only reaching the Supabase team. Logs carry the error code only.
- **E. Tests:** `supabase/tests/10_rls_break_in.sql` section 7ck (rewritten for link-on-accept)
  and 7cl (former members, invite status marks, cancel, remove → invite again restores the work
  profile; taken profile → back without it); guardrails "team page (0044 + 0045)".

Known edges (0045):
- Before 0045 runs, the Team page still lists invites and people, but inviting is off ("needs 0045").
- People linked under 0044 before they accepted stay linked (0045 doesn't undo links).
- Send again re-checks the database just before deleting the unaccepted login; if the person
  accepts in that same second, the check can be a moment old. Cancel deletes the invite first,
  so someone who accepts after that can't join with it.
- An orphan work profile can be left if an invite is refused after Atlas created the profile
  (no deletes on `staff` from the app); it shows under Advanced and can be reused.
