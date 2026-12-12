-- Agency Atlas: owner-only usage tracking (docs/USAGE_TRACKING_PLAN.md, requested 2026-12-12).
-- Numbered 0050 (next free after 0049 Client Pulse).
--
-- Run ONCE in the Supabase SQL Editor. Before running it, check that today's daily backup
-- exists (Supabase > Database > Backups). Undo steps and a by-hand cleanup query are at the end.
-- Nothing existing is changed; the app works before this is run (it just logs nothing).
--
-- What this adds:
-- * usage_events – one row when a team member opens an area of Atlas: WHO (their login),
--                  WHICH AREA (one word from a fixed list) and WHEN. Never page addresses,
--                  ids, client names or anything typed.
--                  Each person adds only their own rows; ONLY the owner reads them.
--                  The same person + area is recorded at most once every 10 minutes (the
--                  database quietly skips the repeat). No updates or deletes from the app.
-- Two-factor (aal2) on the table. Signed-out visitors get nothing.

begin;

create table public.usage_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  feature     text not null check (feature in (
                'home', 'clients', 'work', 'sales', 'audits', 'growth',
                'kit', 'notifications', 'account', 'billing', 'trash', 'safety')),
  created_at  timestamptz not null default now()
);
create index usage_events_created_idx on public.usage_events (created_at);
create index usage_events_user_created_idx on public.usage_events (user_id, created_at);

-- Always the signed-in person and the real time; a repeat of the same area by the same
-- person within 10 minutes is skipped without an error (people can't read their own rows,
-- so the app can't check this itself).
create function private.usage_events_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.user_id := auth.uid();
  new.created_at := now();
  if exists (
    select 1 from public.usage_events u
    where u.user_id = new.user_id and u.feature = new.feature and u.created_at > now() - interval '10 minutes'
  ) then
    return null;
  end if;
  return new;
end;
$$;
revoke execute on function private.usage_events_guard() from public, anon, authenticated;
create trigger usage_events_guard before insert on public.usage_events
  for each row execute function private.usage_events_guard();

revoke all on public.usage_events from public, anon, authenticated;
grant select on public.usage_events to authenticated;
grant insert (feature) on public.usage_events to authenticated;
alter table public.usage_events enable row level security;

create policy usage_events_read on public.usage_events for select to authenticated
  using ((select private.my_role()) = 'owner');
create policy usage_events_add on public.usage_events for insert to authenticated
  with check ((select private.my_role()) is not null and user_id = (select auth.uid()));
create policy usage_events_requires_2fa on public.usage_events as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');

commit;

-- ---------------------------------------------------------------------------
-- CLEANUP (by hand, owner only, whenever you like). Atlas only shows the last 30 days;
-- this removes rows older than 90 days. Run it as one statement in the SQL Editor.
--
-- delete from public.usage_events where created_at < now() - interval '90 days';
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- UNDO (only if something is wrong; one block in the SQL Editor). This removes all usage
-- history. The app keeps working (the Usage page then says it needs 0050).
--
-- begin;
-- drop table public.usage_events;
-- drop function private.usage_events_guard();
-- commit;
