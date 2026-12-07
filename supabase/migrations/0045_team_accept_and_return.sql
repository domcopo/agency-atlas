-- 0045_team_accept_and_return.sql
-- Team page, part 2 (docs/TEAM_ACCESS.md, docs/TEAM_INVITES_PLAN.md). 0044 already ran on
-- live and is not edited; everything here replaces or adds to it.
--
--   A. Link on ACCEPT. A login joins the team only once its email is CONFIRMED (the person
--      opened the invite link). Supabase creates the login when the invite email goes out,
--      so before this an unaccepted invite already counted as a team member. Now:
--        - new login, not confirmed yet          -> not on the team (invite says "Waiting")
--        - the person accepts (email confirmed)  -> linked (invite says "Joined")
--        - invite added for an already-confirmed login (a returning person) -> linked at once
--      team_invites.used_at now means "accepted".
--   B. Resend / cancel. team_invite_status (owner + two-factor view) says, per invite, whether
--      its login is still unaccepted: not confirmed, never signed in, not on the team. Only
--      such a login may be deleted by the app (to send the invite again, or to cancel it).
--      The owner may delete a WAITING invite (cancel); used invites stay.
--   C. Former members. Removing someone remembers their login, work profile (staff_id),
--      display name, email and when, in former_members (owner + two-factor; nobody else, no
--      app writes). If that login joins again, it gets the same work profile back (unless
--      another login has it now), so their work history is theirs again.
--
-- Run ONCE in the SQL Editor, after 0044. Undo at the end.

begin;

-- ---------------------------------------------------------------------------
-- C. former_members: written only by the database (team_members_history below).
-- ---------------------------------------------------------------------------
create table public.former_members (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  email        text check (email is null or char_length(email) <= 254),  -- owner only, never shown to anyone else
  display_name text not null check (char_length(display_name) between 1 and 60),
  role         text not null,
  staff_id     uuid references public.staff (id) on delete set null,
  removed_at   timestamptz not null default now(),
  removed_by   uuid references auth.users (id) on delete set null       -- null when removed in the SQL Editor
);
revoke all on public.former_members from public, anon, authenticated;
grant select on public.former_members to authenticated;
alter table public.former_members enable row level security;
create policy former_members_read on public.former_members for select to authenticated
  using ((select private.my_role()) = 'owner');
create policy former_members_requires_2fa on public.former_members as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

-- Same as 0044, plus: a removal is remembered in former_members (also from the SQL Editor).
create or replace function private.team_members_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare me uuid := auth.uid();
begin
  if tg_op = 'DELETE' then
    insert into public.former_members (user_id, email, display_name, role, staff_id, removed_at, removed_by)
    select old.user_id, lower(u.email), old.display_name, old.role, old.staff_id, now(), me
      from auth.users u where u.id = old.user_id
    on conflict (user_id) do update
      set email = excluded.email, display_name = excluded.display_name, role = excluded.role,
          staff_id = excluded.staff_id, removed_at = excluded.removed_at, removed_by = excluded.removed_by;
    -- The email can be invited again later.
    delete from public.team_invites where used_by = old.user_id;
    if me is not null then
      insert into public.activity (kind, summary, actor)
      values ('team_removed', left('Removed ' || old.display_name || ' (' || old.role || ') from the team', 200), me);
    end if;
    return old;
  end if;
  if (new.role is distinct from old.role or new.staff_id is distinct from old.staff_id) and me is not null then
    insert into public.activity (kind, summary, actor)
    values ('team_role_changed',
            left(new.display_name || ': ' || old.role || ' to ' || new.role
                 || case when new.staff_id is distinct from old.staff_id then ' (work profile changed)' else '' end, 200),
            me);
  end if;
  return new;
end;
$$;
revoke all on function private.team_members_history() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- A + C. The one place a login joins the team. Only a CONFIRMED login. A returning person
-- gets their former work profile back when the invite names none (or names that same one)
-- and no other login has it now.
-- ---------------------------------------------------------------------------
create or replace function private.link_team_invite(p_user uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.team_invites;
  fm public.former_members;
  profile uuid;
  back boolean := false;
  who uuid;
begin
  if not exists (select 1 from auth.users where id = p_user and email_confirmed_at is not null) then
    return;  -- not accepted yet: no access
  end if;
  select * into inv from public.team_invites
   where email = lower(p_email) and used_at is null
   for update;
  if not found then return; end if;

  profile := inv.staff_id;
  select * into fm from public.former_members where user_id = p_user;
  if found then
    back := true;
    if fm.staff_id is not null and (profile is null or profile = fm.staff_id)
       and not exists (select 1 from public.team_members where staff_id = fm.staff_id) then
      profile := fm.staff_id;
    end if;
  end if;

  insert into public.team_members (user_id, display_name, role, staff_id)
  values (p_user, inv.display_name, inv.role, profile)
  on conflict do nothing;  -- already a member, or that work profile is linked to another login
  if found then
    update public.team_invites set used_by = p_user, used_at = now() where email = inv.email;
    delete from public.former_members where user_id = p_user;
    -- Credited to the owner who sent the invite (Supabase's own update has no signed-in user).
    who := coalesce(auth.uid(), inv.created_by);
    if who is not null then
      insert into public.activity (kind, summary, actor)
      values ('team_invited',
              left(inv.display_name || case when back then ' came back as ' else ' joined as ' end || inv.role
                   || case when back and profile is not distinct from fm.staff_id and profile is not null
                           then ' (work history restored)' else '' end, 200),
              who);
    end if;
  end if;
end;
$$;
revoke all on function private.link_team_invite(uuid, text) from public, anon, authenticated;

-- New login: links only if already confirmed (e.g. created in the dashboard with Auto Confirm).
create or replace function private.on_auth_user_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is not null and new.email_confirmed_at is not null then
    perform private.link_team_invite(new.id, new.email);
  end if;
  return new;
exception when others then
  -- Never stop Supabase from creating the user. Unlinked = no access (safe).
  raise warning 'team invite link skipped (%)', sqlstate;
  return new;
end;
$$;
revoke all on function private.on_auth_user_created() from public, anon, authenticated;

-- The person accepted the invite (Supabase confirms the email when the link is opened).
create function private.on_auth_user_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is not null then
    perform private.link_team_invite(new.id, new.email);
  end if;
  return new;
exception when others then
  -- Never stop Supabase from confirming the user. Unlinked = no access (safe).
  raise warning 'team invite link skipped (%)', sqlstate;
  return new;
end;
$$;
revoke all on function private.on_auth_user_confirmed() from public, anon, authenticated;
create trigger link_team_invite_on_confirm
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function private.on_auth_user_confirmed();

-- Invite added: links an existing login only if it is confirmed (a returning person).
create or replace function private.on_team_invite_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid;
begin
  select id into uid from auth.users
   where lower(email) = new.email and email_confirmed_at is not null;
  if uid is not null then
    perform private.link_team_invite(uid, new.email);
  end if;
  return null;
end;
$$;
revoke all on function private.on_team_invite_added() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- B. Invite status for the owner, and cancel.
--    Like team_overview: runs with the view owner's rights (reads auth.users), so its WHERE
--    clause is the lock: two-factor + owner. unaccepted_login = the ONLY kind of login the
--    app may delete: it exists, is not confirmed, never signed in, not on the team, and its
--    invite is unused. The app checks this right before deleting.
-- ---------------------------------------------------------------------------
create view public.team_invite_status as
  select i.email, i.display_name, i.role, i.staff_id, s.name as staff_name,
         i.created_at, i.used_at,
         u.id as login_id,
         (u.id is not null and u.email_confirmed_at is not null) as login_confirmed,
         (u.id is not null and u.last_sign_in_at is not null) as login_signed_in,
         exists (select 1 from public.team_members tm where tm.user_id = u.id) as on_team,
         exists (select 1 from public.former_members f where f.user_id = u.id) as returning,
         (u.id is not null and u.email_confirmed_at is null and u.last_sign_in_at is null
          and i.used_at is null
          and not exists (select 1 from public.team_members tm where tm.user_id = u.id)) as unaccepted_login
  from public.team_invites i
  left join public.staff s on s.id = i.staff_id
  left join auth.users u on lower(u.email) = i.email
  where (select auth.jwt() ->> 'aal') = 'aal2'
    and (select private.my_role()) = 'owner';
revoke all on public.team_invite_status from public, anon, authenticated;
grant select on public.team_invite_status to authenticated;

-- Cancel: the owner may delete a WAITING invite. team_invites_requires_2fa (0044) applies.
grant delete on public.team_invites to authenticated;
create policy team_invites_cancel on public.team_invites for delete to authenticated
  using ((select private.my_role()) = 'owner' and used_at is null);

commit;

-- UNDO (people already linked stay on the team; former_members rows are lost):
-- begin;
-- drop policy team_invites_cancel on public.team_invites;
-- revoke delete on public.team_invites from authenticated;
-- drop view public.team_invite_status;
-- drop trigger link_team_invite_on_confirm on auth.users;
-- drop function private.on_auth_user_confirmed();
-- Then re-run these four functions exactly as written in 0044:
--   private.link_team_invite, private.on_auth_user_created, private.on_team_invite_added,
--   private.team_members_history  (copy each "create function" block, as "create or replace").
-- drop table public.former_members;
-- commit;
