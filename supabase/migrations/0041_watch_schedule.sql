-- Agency Atlas: SEO Watcher, stage F (approved by the owner 2026-11-28, docs/SEO_WATCHER_PLAN.md,
-- "Next stages"). Numbered 0041 (next free after 0040 journey steps). Needs 0027.
--
-- Run ONCE in the Supabase SQL Editor, after 0027. Before running it, check that today's daily
-- backup exists (Supabase > Database > Backups). Nothing existing is deleted or rewritten:
-- watched clients start on "only when someone taps Run" until the owner picks how often.
--
-- What this adds:
-- * watch_clients.every_days  how often a watched client is checked: 7, 14, 30 or 91 days;
--                              empty = only when someone taps Run.
-- * watch_targets             things we track that are NOT our clients (owner/managers only):
--                              'business' = a website we don't work for (a prospect or a
--                              competitor), 'market' = keywords in cities with no website
--                              (who holds the top spots, how searches move).
-- * Lists and results (keywords, cities, competitors, rank checks, volumes) belong to EITHER
--   a watched client OR a tracked target, never both and never neither.
-- * watch_runs: target_ids, how the round ran ('prompt' = copy to Claude Code, 'app' = Run now
--   inside Atlas, 'auto' = started when someone opened Atlas and it was due), a 'failed' end,
--   and a short error. A round already running for the same thing (last 15 minutes) blocks a
--   second one, so two people opening Atlas at once can't double-spend.
-- * The monthly cap counts each round's real cost, but never less than 30% of its estimate
--   (the same floor as audits, 0037), so a wrong "real cost" can't remove the cap.
--
-- Who sees what: tracked targets, their lists and results are owner/managers only (developers
-- and salespeople see none; 0027's watch_can_see(null) is false for them). Clients: unchanged.
-- No outside service is called by the database. GoHighLevel isn't involved.

begin;

-- ---------------------------------------------------------------------------
-- 1. How often a watched client is checked
-- ---------------------------------------------------------------------------
alter table public.watch_clients add column every_days integer check (every_days is null or every_days in (7, 14, 30, 91));
grant update (every_days) on public.watch_clients to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Tracked targets (not our clients)
-- ---------------------------------------------------------------------------
create table public.watch_targets (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('business', 'market')),
  -- A short name we choose ("Rival roofer, Akron"). Plain text; no phones or emails.
  label       text not null check (char_length(label) between 2 and 60 and label !~ '[<>{}\\]' and private.scout_clean(label)),
  -- A business has a website; a market watch has none.
  domain      text check (domain is null or private.watch_domain_ok(domain)),
  niche       text not null check (char_length(niche) between 1 and 60 and private.scout_clean(niche)),
  every_days  integer check (every_days is null or every_days in (7, 14, 30, 91)),
  active      boolean not null default true,
  added_by    uuid not null default auth.uid() references auth.users (id),
  added_at    timestamptz not null default now(),
  constraint watch_targets_domain_by_kind check ((kind = 'business') = (domain is not null))
);

create function private.watch_target_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.added_by := auth.uid();
    new.added_at := now();
  else
    new.kind := old.kind;
    new.added_by := old.added_by;
    new.added_at := old.added_at;
  end if;
  return new;
end;
$$;
revoke all on function private.watch_target_guard() from public, anon;
create trigger watch_target_guard before insert or update on public.watch_targets
  for each row execute function private.watch_target_guard();

revoke all on public.watch_targets from public, anon, authenticated;
grant select, insert on public.watch_targets to authenticated;
grant update (label, domain, niche, every_days, active) on public.watch_targets to authenticated;
alter table public.watch_targets enable row level security;
create policy watch_targets_read on public.watch_targets for select to authenticated
  using ((select private.my_role()) in ('owner', 'manager'));
create policy watch_targets_add on public.watch_targets for insert to authenticated
  with check ((select private.my_role()) in ('owner', 'manager'));
create policy watch_targets_edit on public.watch_targets for update to authenticated
  using ((select private.my_role()) in ('owner', 'manager'))
  with check ((select private.my_role()) in ('owner', 'manager'));
create policy watch_targets_requires_2fa on public.watch_targets as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

-- ---------------------------------------------------------------------------
-- 3. Lists and results: a client's OR a target's. The 0027 read policies already use
--    watch_can_see(client_id); with no client that is owner/managers only.
-- ---------------------------------------------------------------------------
alter table public.watch_keywords alter column client_id drop not null;
alter table public.watch_keywords add column target_id uuid references public.watch_targets (id) on delete cascade;
alter table public.watch_keywords add constraint watch_keywords_one_owner check (num_nonnulls(client_id, target_id) = 1);
alter table public.watch_keywords add constraint watch_keywords_target_keyword_key unique (target_id, keyword);

alter table public.watch_markets alter column client_id drop not null;
alter table public.watch_markets add column target_id uuid references public.watch_targets (id) on delete cascade;
alter table public.watch_markets add constraint watch_markets_one_owner check (num_nonnulls(client_id, target_id) = 1);
alter table public.watch_markets add constraint watch_markets_target_city_key unique (target_id, city, state);

alter table public.watch_competitors alter column client_id drop not null;
alter table public.watch_competitors add column target_id uuid references public.watch_targets (id) on delete cascade;
alter table public.watch_competitors add constraint watch_competitors_one_owner check (num_nonnulls(client_id, target_id) = 1);
alter table public.watch_competitors add constraint watch_competitors_target_domain_key unique (target_id, domain);

alter table public.watch_rank_checks alter column client_id drop not null;
alter table public.watch_rank_checks add column target_id uuid references public.watch_targets (id) on delete cascade;
alter table public.watch_rank_checks add constraint watch_rank_checks_one_owner check (num_nonnulls(client_id, target_id) = 1);
create index watch_rank_checks_target_idx on public.watch_rank_checks (target_id, checked_on) where target_id is not null;

alter table public.watch_volumes alter column client_id drop not null;
alter table public.watch_volumes add column target_id uuid references public.watch_targets (id) on delete cascade;
alter table public.watch_volumes add constraint watch_volumes_one_owner check (num_nonnulls(client_id, target_id) = 1);

-- Same limits as before, counted per client OR per target; the owner can't be switched later.
create or replace function private.watch_list_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.watch_settings;
  lim integer;
  used integer;
begin
  if tg_op = 'INSERT' then
    new.added_by := auth.uid();
    new.created_at := now();
  else
    new.client_id := old.client_id;
    new.target_id := old.target_id;
    new.added_by := old.added_by;
    new.created_at := old.created_at;
  end if;
  if not new.active or (tg_op = 'UPDATE' and old.active) then
    return new;
  end if;
  select * into s from public.watch_settings where id;
  if tg_table_name = 'watch_keywords' then
    lim := s.keywords_per_client;
    select count(*) into used from public.watch_keywords
      where client_id is not distinct from new.client_id and target_id is not distinct from new.target_id and active and id <> new.id;
  elsif tg_table_name = 'watch_markets' then
    lim := s.markets_per_client;
    select count(*) into used from public.watch_markets
      where client_id is not distinct from new.client_id and target_id is not distinct from new.target_id and active and id <> new.id;
  else
    lim := s.competitors_per_client;
    select count(*) into used from public.watch_competitors
      where client_id is not distinct from new.client_id and target_id is not distinct from new.target_id and active and id <> new.id;
  end if;
  if used >= lim then
    raise exception 'this list is full (% of %)', used, lim using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Results line up with their client or target (keyword and city both belong to it).
create or replace function private.watch_result_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_at := now();
  if tg_table_name = 'watch_rank_checks' then
    if new.checked_on > (now() at time zone 'America/New_York')::date then
      raise exception 'check dated in the future' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.watch_keywords k where k.id = new.keyword_id and k.client_id is not distinct from new.client_id and k.target_id is not distinct from new.target_id)
       or not exists (select 1 from public.watch_markets m where m.id = new.market_id and m.client_id is not distinct from new.client_id and m.target_id is not distinct from new.target_id) then
      raise exception 'keyword and city must belong to the same client' using errcode = 'check_violation';
    end if;
  else
    if new.month > date_trunc('month', now() at time zone 'America/New_York')::date then
      raise exception 'volume dated in the future' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.watch_markets m where m.id = new.market_id and m.client_id is not distinct from new.client_id and m.target_id is not distinct from new.target_id) then
      raise exception 'city must belong to the client' using errcode = 'check_violation';
    end if;
  end if;
  if new.run_id is not null and not exists (select 1 from public.watch_runs r where r.id = new.run_id and r.status = 'planned') then
    raise exception 'results can only be added to a run that is still waiting for them' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Rounds: targets, how they ran, a failed end, no double runs, the 30% floor
-- ---------------------------------------------------------------------------
alter table public.watch_runs add column target_ids uuid[] not null default '{}';
alter table public.watch_runs add column mode text not null default 'prompt' check (mode in ('prompt', 'app', 'auto'));
alter table public.watch_runs add column error text check (error is null or char_length(error) <= 300);
alter table public.watch_runs drop constraint watch_runs_client_ids_check;
alter table public.watch_runs add constraint watch_runs_what_check check (
  cardinality(client_ids) + cardinality(target_ids) between 1 and 100
);
alter table public.watch_runs drop constraint watch_runs_status_check;
alter table public.watch_runs add constraint watch_runs_status_check check (status in ('planned', 'attached', 'failed'));
grant update (error) on public.watch_runs to authenticated;

create or replace function private.watch_run_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cap numeric;
  month_start timestamptz := date_trunc('month', now() at time zone 'America/New_York') at time zone 'America/New_York';
  used numeric;
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
    new.status := 'planned';
    new.actual_usd := null;
    new.checks_saved := null;
    new.attached_at := null;
    new.error := null;
    -- Every target named must exist (arrays can't carry foreign keys).
    if exists (select 1 from unnest(new.target_ids) t where not exists (select 1 from public.watch_targets w where w.id = t)) then
      raise exception 'unknown tracked item' using errcode = 'check_violation';
    end if;
    -- One round at a time for the same thing (inside Atlas; a copied prompt can wait).
    if new.mode <> 'prompt' and exists (
      select 1 from public.watch_runs r
      where r.status = 'planned' and r.mode <> 'prompt' and r.created_at > now() - interval '15 minutes'
        and (r.client_ids && new.client_ids or r.target_ids && new.target_ids)
    ) then
      raise exception 'a round for this is already running' using errcode = 'check_violation';
    end if;
    select monthly_usd into cap from public.watch_settings where id;
    select coalesce(sum(case when actual_usd is null then est_usd else greatest(actual_usd, est_usd * 0.30) end), 0)
      into used from public.watch_runs where created_at >= month_start;
    if used + new.est_usd > cap then
      raise exception 'over the monthly Watcher cap' using errcode = 'check_violation';
    end if;
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.client_ids := old.client_ids;
    new.target_ids := old.target_ids;
    new.mode := old.mode;
    new.pairs := old.pairs;
    new.volumes := old.volumes;
    new.est_usd := old.est_usd;
    if old.status <> 'planned' then
      raise exception 'results are already attached to this run' using errcode = 'check_violation';
    end if;
    new.attached_at := now();
  end if;
  return new;
end;
$$;

drop policy watch_runs_attach on public.watch_runs;
create policy watch_runs_attach on public.watch_runs for update to authenticated
  using ((select private.my_role()) in ('owner', 'manager'))
  with check (status in ('attached', 'failed'));

-- ---------------------------------------------------------------------------
-- 5. The names view gains the schedule (added at the end, so the view can be replaced)
-- ---------------------------------------------------------------------------
create or replace view public.watch_client_names as
  select w.client_id, c.slug, c.name, c.start_date, c.services, w.domain, w.niche, w.active, w.every_days
  from public.watch_clients w
  join public.clients c on c.id = w.client_id
  where (select auth.jwt() ->> 'aal') = 'aal2'
    and c.trashed_at is null
    and (select private.watch_can_see(w.client_id));

commit;

-- Undo (only if asked; check nothing was tracked first, or that losing it is fine):
--   begin;
--   drop table public.watch_targets cascade;  -- also removes target lists and results
--   alter table public.watch_runs drop column target_ids, drop column mode, drop column error;
--   alter table public.watch_clients drop column every_days;
--   -- then re-run the 0027 definitions of watch_list_guard, watch_result_guard,
--   -- watch_run_guard, watch_runs_attach and the watch_client_names view
--   commit;
