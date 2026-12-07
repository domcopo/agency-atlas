# Team page plan (0044): invites, team list, change role, remove

Status: **approved by the owner 2026-12-07, built on branch `login-fix`, not yet tested** (the owner
runs `npm run check` and `npm run test:rls`). Migration `0044_team_invites.sql` has not run anywhere.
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
- Resend = add the same email again. If they already finished signing up, Supabase answers
  "already has a login" and Atlas checks they're on the team before unblocking them.
- Owner setup steps (secret key, SITE_URL, redirect URL, invite email template, own SMTP sender):
  `docs/TEAM_ACCESS.md`.
