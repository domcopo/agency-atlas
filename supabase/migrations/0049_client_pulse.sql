-- 0049: Client Pulse, automatic message summaries (docs/CLIENT_PULSE_PLAN.md, M2 step 1,
-- approved 2026-12-10). Builds on 0048.
--
-- When the owner or a manager opens Atlas, it checks clients the owner switched on: if a
-- client has new messages and wasn't checked in the last hour, Atlas writes a fresh summary
-- (the same summary as "Read recent messages"; never the messages themselves).
--
-- * client_message_summaries.source – 'manual' (a person tapped Save) or 'auto'.
--   The database refuses an automatic summary for a client within 50 minutes of the last
--   one, and past the daily cap below.
-- * message_auto_settings – one row: on/off for the whole agency (OFF until the owner turns
--   it on), per-visit cap, daily cap. Owner edits; owner + managers read.
-- * message_auto_clients – per client: the owner's on/off switch, when it was last checked,
--   and the TIMES of the last message each way (times only, no text). Owner + managers read;
--   only the owner turns a client on or off; owner and managers record checks.
--
-- Run once in the Supabase SQL Editor, after 0048. Safe before the app update.

begin;

-- ---------------------------------------------------------------------------
-- 1. Where a summary came from.
-- ---------------------------------------------------------------------------
alter table public.client_message_summaries
  add column source text not null default 'manual' check (source in ('manual', 'auto'));
create index client_message_summaries_auto_idx on public.client_message_summaries (created_at) where source = 'auto';

-- ---------------------------------------------------------------------------
-- 2. Settings (one row).
-- ---------------------------------------------------------------------------
create table public.message_auto_settings (
  id          boolean primary key default true check (id),
  enabled     boolean not null default false,
  per_visit   integer not null default 10 check (per_visit between 1 and 20),
  per_day     integer not null default 60 check (per_day between 1 and 200),
  updated_by  uuid references auth.users (id),
  updated_at  timestamptz not null default now()
);
insert into public.message_auto_settings (id) values (true);

revoke all on public.message_auto_settings from public, anon, authenticated;
grant select on public.message_auto_settings to authenticated;
grant update (enabled, per_visit, per_day, updated_by, updated_at) on public.message_auto_settings to authenticated;
alter table public.message_auto_settings enable row level security;
create policy message_auto_settings_read on public.message_auto_settings for select to authenticated
  using ((select private.my_role()) in ('owner', 'manager'));
create policy message_auto_settings_edit on public.message_auto_settings for update to authenticated
  using ((select private.my_role()) = 'owner')
  with check ((select private.my_role()) = 'owner' and updated_by = (select auth.uid()));
create policy message_auto_settings_requires_2fa on public.message_auto_settings as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

-- ---------------------------------------------------------------------------
-- 3. Per client: the switch, the last check, and message times (never text).
-- ---------------------------------------------------------------------------
create table public.message_auto_clients (
  client_id         uuid primary key references public.clients (id) on delete cascade,
  auto_on           boolean not null default false,
  checked_at        timestamptz not null default '2000-01-01T00:00:00Z',
  last_inbound_at   timestamptz,
  last_outbound_at  timestamptz,
  summarized_through timestamptz,
  updated_at        timestamptz not null default now()
);

-- Only the owner turns a client on or off. Times can't be set in the future.
create function private.message_auto_clients_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' or new.auto_on is distinct from old.auto_on)
     and (select private.my_role()) is distinct from 'owner' then
    raise exception 'only the owner switches automatic summaries' using errcode = '42501';
  end if;
  -- (least() would turn an empty time into now(), so each is capped only when set.)
  if new.checked_at > now() then new.checked_at := now(); end if;
  if new.last_inbound_at > now() then new.last_inbound_at := now(); end if;
  if new.last_outbound_at > now() then new.last_outbound_at := now(); end if;
  if new.summarized_through > now() then new.summarized_through := now(); end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.message_auto_clients_guard() from public, anon;
grant execute on function private.message_auto_clients_guard() to authenticated;
create trigger message_auto_clients_guard before insert or update on public.message_auto_clients
  for each row execute function private.message_auto_clients_guard();

revoke all on public.message_auto_clients from public, anon, authenticated;
grant select, insert on public.message_auto_clients to authenticated;
grant update (auto_on, checked_at, last_inbound_at, last_outbound_at, summarized_through, updated_at) on public.message_auto_clients to authenticated;
alter table public.message_auto_clients enable row level security;
create policy message_auto_clients_read on public.message_auto_clients for select to authenticated
  using ((select private.my_role()) in ('owner', 'manager'));
create policy message_auto_clients_add on public.message_auto_clients for insert to authenticated
  with check ((select private.my_role()) = 'owner');
create policy message_auto_clients_edit on public.message_auto_clients for update to authenticated
  using ((select private.my_role()) in ('owner', 'manager'))
  with check ((select private.my_role()) in ('owner', 'manager'));
create policy message_auto_clients_requires_2fa on public.message_auto_clients as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

-- ---------------------------------------------------------------------------
-- 4. Caps on automatic summaries, checked by the database too.
-- ---------------------------------------------------------------------------
create function private.message_summary_auto_caps()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.message_auto_settings%rowtype;
begin
  if new.source is distinct from 'auto' then
    return new;
  end if;
  select * into s from public.message_auto_settings where id;
  if not found or not s.enabled then
    raise exception 'automatic summaries are off' using errcode = '42501';
  end if;
  if not exists (select 1 from public.message_auto_clients m where m.client_id = new.client_id and m.auto_on) then
    raise exception 'automatic summaries are off for this client' using errcode = '42501';
  end if;
  if exists (select 1 from public.client_message_summaries c
             where c.client_id = new.client_id and c.source = 'auto' and c.created_at > now() - interval '50 minutes') then
    raise exception 'this client was summarized less than an hour ago' using errcode = '23514';
  end if;
  if (select count(*) from public.client_message_summaries c
      where c.source = 'auto' and c.created_at > now() - interval '24 hours') >= s.per_day then
    raise exception 'daily cap on automatic summaries reached' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.message_summary_auto_caps() from public, anon, authenticated;
alter function private.message_summary_auto_caps() owner to postgres;
create trigger client_message_summaries_auto_caps before insert on public.client_message_summaries
  for each row execute function private.message_summary_auto_caps();

commit;

-- ---------------------------------------------------------------------------
-- UNDO (only if something is wrong; one block in the SQL Editor). Removes automatic summaries.
--
-- begin;
-- drop trigger client_message_summaries_auto_caps on public.client_message_summaries;
-- drop function private.message_summary_auto_caps();
-- drop table public.message_auto_clients;
-- drop function private.message_auto_clients_guard();
-- drop table public.message_auto_settings;
-- delete from public.client_message_summaries where source = 'auto';
-- alter table public.client_message_summaries drop column source;
-- commit;
