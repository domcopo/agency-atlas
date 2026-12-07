-- 0044_team_invites.sql
-- Team page (docs/TEAM_ACCESS.md, docs/TEAM_INVITES_PLAN.md), owner only:
--   1. Invites: the owner pre-approves a login; the database links it to team_members
--      automatically when Supabase creates the user. An email with no invite still gets
--      no access.
--   2. team_overview: the owner's list of team members with two-factor status.
--   3. Change role / team-list person (owner, never their own row, never an owner row,
--      never to 'owner'). A guard trigger checks EVERY such change, whichever update
--      rule let it through (0020's team_link_ghl_user included).
--   4. Remove access (delete the team_members row; same limits). Their ideas and personal
--      goals are kept (their keys move from the team row to the login, section 4).
--   5. History: invites, role changes and removals are written to activity by the
--      database, so they can't be skipped. Removing someone also deletes their used
--      invite, so the email can be invited again later.
--
-- Run ONCE in the SQL Editor, after confirming 0043 ran. Undo at the end.
-- The SQL Editor (no signed-in user) can still add, change and remove people by hand
-- (docs/TEAM_ACCESS.md fallback); those changes are not logged to activity, because
-- activity.actor needs a signed-in person.

begin;

-- ---------------------------------------------------------------------------
-- History kinds. Current list from 0021 (the latest rewrite), plus three team kinds.
-- ---------------------------------------------------------------------------
alter table public.activity drop constraint activity_kind_check;
alter table public.activity add constraint activity_kind_check check (kind in (
  'action_created', 'action_done', 'action_reopened', 'action_rescheduled',
  'action_assigned', 'action_status', 'owner_changed', 'billing_sync', 'action_edited',
  'team_invited', 'team_role_changed', 'team_removed'));

-- ---------------------------------------------------------------------------
-- 1. Invites
-- ---------------------------------------------------------------------------
create table public.team_invites (
  email        text primary key
               check (email = lower(email) and char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  display_name text not null check (char_length(display_name) between 1 and 60),
  role         text not null check (role in ('manager', 'developer', 'sales', 'va')),  -- never 'owner'
  staff_id     uuid references public.staff (id) on delete restrict,
  created_by   uuid default auth.uid() references auth.users (id),  -- null when added in the SQL Editor
  created_at   timestamptz not null default now(),
  used_by      uuid references auth.users (id),
  used_at      timestamptz
);

-- Links a login to the team from its unused invite. used_at = when the login was LINKED
-- (Supabase creates the login when the invite email is sent), not when they first sign in.
create function private.link_team_invite(p_user uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.team_invites;
  who uuid;
begin
  select * into inv from public.team_invites
   where email = lower(p_email) and used_at is null
   for update;
  if not found then return; end if;
  insert into public.team_members (user_id, display_name, role, staff_id)
  values (p_user, inv.display_name, inv.role, inv.staff_id)
  on conflict do nothing;  -- already a member, or that staff person is already linked
  if found then
    update public.team_invites set used_by = p_user, used_at = now() where email = inv.email;
    -- Credited to the owner who sent the invite (Supabase's own insert has no signed-in user).
    who := coalesce(auth.uid(), inv.created_by);
    if who is not null then
      insert into public.activity (kind, summary, actor)
      values ('team_invited', left('Invited ' || inv.display_name || ' as ' || inv.role, 200), who);
    end if;
  end if;
end;
$$;
revoke all on function private.link_team_invite(uuid, text) from public, anon, authenticated;

create function private.on_auth_user_created()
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
  -- Never stop Supabase from creating the user. Unlinked = no access (safe).
  raise warning 'team invite link skipped (%)', sqlstate;
  return new;
end;
$$;
revoke all on function private.on_auth_user_created() from public, anon, authenticated;
create trigger link_team_invite after insert on auth.users
  for each row execute function private.on_auth_user_created();

create function private.on_team_invite_added()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid;
begin
  select id into uid from auth.users where lower(email) = new.email;
  if uid is not null then
    perform private.link_team_invite(uid, new.email);
  end if;
  return null;
end;
$$;
revoke all on function private.on_team_invite_added() from public, anon, authenticated;
create trigger team_invites_link after insert on public.team_invites
  for each row execute function private.on_team_invite_added();

revoke all on public.team_invites from public, anon, authenticated;
grant select on public.team_invites to authenticated;
grant insert (email, display_name, role, staff_id) on public.team_invites to authenticated;
alter table public.team_invites enable row level security;
create policy team_invites_read on public.team_invites for select to authenticated
  using ((select private.my_role()) = 'owner');
create policy team_invites_add on public.team_invites for insert to authenticated
  with check ((select private.my_role()) = 'owner' and created_by = (select auth.uid()));
create policy team_invites_requires_2fa on public.team_invites as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

-- ---------------------------------------------------------------------------
-- 2. The owner's team list. Like my_work: runs with the view owner's rights (it reads
--    two-factor status and last sign-in from Supabase's auth tables), so its WHERE clause
--    is the lock: two-factor + owner. Never emails. Supabase's advisor may flag it as
--    "exposes auth.users": expected; covered by the break-in tests (section 7ck).
-- ---------------------------------------------------------------------------
create view public.team_overview as
  select tm.user_id, tm.display_name, tm.role, tm.staff_id, s.name as staff_name,
         exists (select 1 from auth.mfa_factors f
                 where f.user_id = tm.user_id and f.status = 'verified') as two_factor_on,
         u.last_sign_in_at
  from public.team_members tm
  left join public.staff s on s.id = tm.staff_id
  left join auth.users u on u.id = tm.user_id
  where (select auth.jwt() ->> 'aal') = 'aal2'
    and (select private.my_role()) = 'owner';
revoke all on public.team_overview from public, anon, authenticated;
grant select on public.team_overview to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Change role / team-list person (owner; never their own row or an owner row).
--    team_requires_2fa (0002, restrictive, for all) still applies.
-- ---------------------------------------------------------------------------
grant update (role, staff_id) on public.team_members to authenticated;
create policy team_change_role on public.team_members for update to authenticated
  using (
    (select private.my_role()) = 'owner'
    and user_id <> (select auth.uid())
    and role <> 'owner'
  )
  with check (
    (select private.my_role()) = 'owner'
    and user_id <> (select auth.uid())
    and role in ('manager', 'developer', 'sales', 'va')
    and (role not in ('developer', 'manager') or staff_id is not null)
  );

-- Update rules are OR'd: 0020's team_link_ghl_user (owner, no row or value limits) would
-- otherwise let the owner change their own role or make someone 'owner' now that role and
-- staff_id can be updated. This checks every role/staff_id change, whichever rule allowed it.
-- The SQL Editor (no signed-in user) stays allowed for the docs/TEAM_ACCESS.md fallback.
create function private.team_members_change_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then return new; end if;
  if new.role is distinct from old.role or new.staff_id is distinct from old.staff_id then
    if (select private.my_role()) is distinct from 'owner'
       or old.user_id = (select auth.uid())
       or old.role = 'owner' or new.role = 'owner'
       or (new.role in ('developer', 'manager') and new.staff_id is null) then
      raise exception 'only the owner can change another person''s role or team-list person'
        using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.team_members_change_guard() from public, anon, authenticated;
create trigger team_members_change_guard before update on public.team_members
  for each row execute function private.team_members_change_guard();

-- ---------------------------------------------------------------------------
-- 4. Remove access (owner; never their own row or an owner row).
--    Every foreign key to team_members, and what removing a person does:
--      0020 sales_targets.user_id        cascade: their daily target goes (one row per person)
--      0023 audit_user_limits.user_id    cascade: their weekly audit cap goes (one row per person)
--      0024 scout_user_limits.user_id    cascade: their monthly Scout cap goes (one row per person)
--      0024 scout_prospects.assigned_to  no action: removal is REFUSED while prospects are
--                                        assigned to them (release or reassign them first)
--      0036 person_goals.user_id         KEPT (moved below): goals the owner/managers wrote
--      0036 ideas.created_by             KEPT (moved below): ideas they sent to the owner
--    Ideas and goals now point at the login (auth.users) instead of the team row, so they
--    survive a removal with their original author, stay in the owner's ideas inbox ("a former
--    teammate") and come back with the person if they're added again. Moving them to the owner
--    instead would misattribute them, and 0036's guards forbid changing an idea's author or a
--    goal's person (and would stamp every moved idea "reviewed"). The login itself is only
--    blocked, never deleted, by the Team page; deleting it in Supabase's dashboard is refused
--    while it has ideas or goals (like check-ins: expected).
-- ---------------------------------------------------------------------------
alter table public.ideas drop constraint ideas_created_by_fkey;
alter table public.ideas add constraint ideas_created_by_fkey
  foreign key (created_by) references auth.users (id);
alter table public.person_goals drop constraint person_goals_user_id_fkey;
alter table public.person_goals add constraint person_goals_user_id_fkey
  foreign key (user_id) references auth.users (id);
-- The old key also meant "new goals only for people on the team"; keep that rule.
-- (Ideas already need a team member: 0036's ideas_add checks the sender's role.)
create function private.person_goal_for_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.team_members where user_id = new.user_id) then
    raise exception 'Goals are only for people on the team' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function private.person_goal_for_member() from public, anon, authenticated;
create trigger person_goals_for_member before insert on public.person_goals
  for each row execute function private.person_goal_for_member();

grant delete on public.team_members to authenticated;
create policy team_remove on public.team_members for delete to authenticated
  using (
    (select private.my_role()) = 'owner'
    and user_id <> (select auth.uid())
    and role <> 'owner'
  );

-- ---------------------------------------------------------------------------
-- 5. History, written by the database (can't be skipped by the app).
-- ---------------------------------------------------------------------------
create function private.team_members_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare me uuid := auth.uid();
begin
  if tg_op = 'DELETE' then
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
                 || case when new.staff_id is distinct from old.staff_id then ' (team-list person changed)' else '' end, 200),
            me);
  end if;
  return new;
end;
$$;
revoke all on function private.team_members_history() from public, anon, authenticated;
create trigger team_members_history after update or delete on public.team_members
  for each row execute function private.team_members_history();

commit;

-- UNDO (links already made stay in team_members; history lines stay in activity):
-- begin;
-- drop trigger team_members_history on public.team_members;
-- drop function private.team_members_history();
-- drop policy team_remove on public.team_members;
-- revoke delete on public.team_members from authenticated;
-- drop trigger person_goals_for_member on public.person_goals;
-- drop function private.person_goal_for_member();
-- (The next four lines fail while ideas or goals of already-removed people exist, because
--  those have no team row any more. In that case skip them: the 0044 rule is safe to keep.)
-- alter table public.ideas drop constraint ideas_created_by_fkey;
-- alter table public.ideas add constraint ideas_created_by_fkey foreign key (created_by) references public.team_members (user_id) on delete cascade;
-- alter table public.person_goals drop constraint person_goals_user_id_fkey;
-- alter table public.person_goals add constraint person_goals_user_id_fkey foreign key (user_id) references public.team_members (user_id) on delete cascade;
-- drop trigger team_members_change_guard on public.team_members;
-- drop function private.team_members_change_guard();
-- drop policy team_change_role on public.team_members;
-- revoke update (role, staff_id) on public.team_members from authenticated;
-- drop view public.team_overview;
-- drop trigger link_team_invite on auth.users;
-- drop trigger team_invites_link on public.team_invites;
-- drop function private.on_auth_user_created();
-- drop function private.on_team_invite_added();
-- drop function private.link_team_invite(uuid, text);
-- drop table public.team_invites;
-- delete from public.activity where kind in ('team_invited', 'team_role_changed', 'team_removed');
-- alter table public.activity drop constraint activity_kind_check;
-- alter table public.activity add constraint activity_kind_check check (kind in (
--   'action_created', 'action_done', 'action_reopened', 'action_rescheduled',
--   'action_assigned', 'action_status', 'owner_changed', 'billing_sync', 'action_edited'));
-- commit;
