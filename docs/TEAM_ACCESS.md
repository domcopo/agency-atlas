# Giving a team member a login

Only the owner adds, changes and removes people. Since updates **0044** and **0045** this
happens in Atlas: **Account → Team**. Sign-ups from the public stay turned off. The SQL way is kept
at the end as a fallback (before 0044 runs, or to fix something by hand).

## Pick a role first

| Role | Can see | Can do |
|---|---|---|
| **owner** | Everything | Edit clients, import, sync GoHighLevel, the Team page |
| **manager** | All clients, health, check-ins, pipeline | Log check-ins, answer Atlas asks |
| **developer** | Their own work orders, issues and follow-ups; contact dates of their clients; Kit pages for developers | Update status, tick steps, comment |
| **sales** | Open leads in the Sales pipelines (no phones or emails), GoHighLevel user names, their own target, lead follow-ups, Kit pages for sales | Log reach-outs, add/finish lead follow-ups, Refresh leads |
| **va** (0033) | Home (client care), Clients (never prices), client follow-ups (read-only), Kit pages marked for VAs | Log journey touches and check-ins, tick intake, set "No texts", edit client memory, press "Needs the owner", **ask** to pause / mark lost (a manager or the owner approves) |

Rule of thumb: people who lead client work → **manager**; virtual assistants who help with client
communication → **va**. SEO developers → **developer**. Salespeople → **sales** (then link them
to their GoHighLevel user and set a target in Sales → Setup).

**Work profile** (`staff_id`, the person's entry on the team list): what work orders are
assigned to. **Developers and managers need one** (developers see only their own work through
it; managers need it for "My Work"). Sales and VAs don't, so the form doesn't ask. For a
developer or manager, Atlas picks it **automatically**:
- a work profile with the **same name** as their display name (capitals and extra spaces
  ignored) that no other login has → that one;
- no work profile with that name → Atlas **creates** one with their display name (developer →
  SEO developer, manager → client manager);
- the matching one belongs to someone else, or the name is longer than 40 characters → Atlas
  asks you to pick under **Advanced: link to a different work profile** (any free one, or
  **New work profile…** with its own name and job).

The owner role can never be given from the app.

The database enforces all of this (0044 + break-in tests). Hiding a button is not what protects the data.

## One-time setup (owner, before the first invite)

1. **Run updates 0044 and 0045** in the Supabase SQL Editor, in that order
   (`supabase/migrations/0044_team_invites.sql`, then `0045_team_accept_and_return.sql`).
2. **Vercel → Settings → Environment Variables** (Production), then redeploy:
   - `SUPABASE_SECRET_KEY`: Supabase → Project Settings → API Keys → a **secret** key
     (starts `sb_secret_`). Tick **Sensitive**. Never put it anywhere else.
   - `SITE_URL`: the app's address, e.g. `https://<your-app>.vercel.app` (no slash at the end).
3. **Supabase → Authentication → URL Configuration → Redirect URLs**: add `<SITE_URL>/auth/confirm`.
4. **Supabase → Authentication → Emails → Invite user**: change the link in the email to
   `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=invite`
   (the standard link doesn't reach Atlas's `/auth/confirm` step).
5. **Supabase → Authentication → SMTP Settings**: set up your own email sender. Supabase's
   built-in sender only delivers to members of your Supabase organization and only a few
   emails an hour, so staff invites won't arrive without this. If you skip it, Atlas says so:
   "Supabase's built-in email only reaches your Supabase team…" or "Supabase's email limit
   was reached…".

## Add a person (Account → Team)

1. Fill in their **email**, **display name** (what Atlas calls them) and **role**. For a
   developer or manager the work profile is automatic (see above); open **Advanced** only to
   pick a different one.
2. **Send invite.** Atlas saves the invite (the database checks you're the owner, with
   two-factor), then Supabase emails them. The invite list says **Waiting**: they have **no
   access** until they open the email link.
3. They open the email link → they're on the team now (the invite says **Joined**) →
   **Step 1 of 2: choose your password** (12–72 characters) → **set up two-factor** on their
   phone → Home, with their role.

On a **Waiting** invite:
- **Send again**: sends a fresh email (the old link stops working). Use it if the email got
  lost or the link expired.
- **Cancel invite…**: the invite is deleted and the link in their email no longer gives access.

Both only ever delete a login that has **never been accepted** (not confirmed, never signed
in, not on the team). The database marks which logins those are; Atlas checks that mark,
as you, right before. A confirmed or signed-in login is never deleted.

Tips:
- Open invite links in a private window or on the person's own device. If you're signed in
  on the same browser, the link sends you Home instead.
- "That invite link has expired or was already used" → press **Send again** on their invite.
  (Some email systems "pre-open" links to scan them, which can use them up.)
- Try it first with a test VA login (your own second email) and look around as them.

## Change someone's role (Account → Team)

Pick the new role in their card → **Change role…** → confirm "Change X to <role>?". Making
someone a developer or manager uses the same automatic work-profile rule (a profile they
already have is kept). It applies on their next page load. You can't change your own role or
another owner's.

## Remove a person (Account → Team)

**Remove…** → confirm "Remove X? They lose access immediately and can't sign in."
- Their team row is deleted first (the database checks you're the owner, with two-factor), so
  they can't see any data. Then Atlas blocks their sign-in.
- Deleted with them: only their one-per-person settings (sales target, weekly audit cap,
  monthly Scout cap). **Kept:** their ideas (still in your ideas inbox, from "a former
  teammate"), the personal goals set for them, check-ins, work history and activity. If you
  add them back, their ideas and goals are theirs again.
- A salesperson who still has **Scout prospects assigned** can't be removed until those are
  released or reassigned (the database refuses).
- The removal is written to the activity history by the database.

Atlas (the database) also remembers them as a **former member**: their login, work profile,
display name, email and when. Only you can see that, with two-factor; nobody can edit it.

**Add them back:** invite the same email again (any role). Their existing login is linked
again at once, their sign-in is unblocked, and they sign in with their existing password.
Atlas says **"Welcome back: their work history is restored."**: they get the **same work
profile**, so their work orders and history are theirs again. If that work profile belongs
to someone else by then, they come back without it and Atlas says so (developers and
managers then get one by the automatic rule).

## Where they sign in

Atlas is hosted: send them the app address privately. It works on any phone or computer.

---

## Fallback: the SQL way (before 0044/0045, or to fix something by hand)

The SQL Editor has no signed-in person, so these changes are allowed but **not** written to the
activity history.

**Add** (about 3 minutes):

1. Supabase → **Authentication** → **Users** → **Add user** → **Create new user**.
   Their email + a strong temporary password. Tick **Auto Confirm User**.
2. Give them the password in person or by phone call. Not by email or text.
3. **SQL Editor** → **New query**, fill in the values, **Run** (it should say **1 row**):

```sql
insert into public.team_members (user_id, display_name, role, staff_id)
select u.id, 'First name', 'manager',
       (select s.id from public.staff s where s.name = 'Their name as on the team list')
from auth.users u
where lower(u.email) = 'their@email.com';
```

Role must be exactly `manager`, `developer`, `sales` or `va`. On first sign-in they set up
two-factor, then change the temporary password under **Account**.

**Change a role:**

```sql
update public.team_members set role = 'va' where display_name = 'Their first name';
```

**Remove** (blocks all data immediately; also block their sign-in in Supabase → Authentication →
Users if you want them unable to sign in at all):

```sql
delete from public.team_members
where user_id = (select id from auth.users where email = 'their@email.com');
```

Their check-in history stays, which is also why Supabase may refuse to fully delete a user who
logged check-ins. That's expected. After 0044, removing someone this way also deletes their used
invite, so the Team page can invite the same email again; after 0045 it also remembers them as
a former member (with no "removed by").
