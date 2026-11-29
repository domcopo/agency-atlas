-- NOTE (2026-11-28): renamed from 0038_sales_pipeline.sql because 0038 is the Work hub.
-- It has ALREADY BEEN RUN in Supabase under its old name. Do NOT run it again.
--
-- Agency Atlas: the Sales pipeline board (docs/SALES_COMMAND_CENTER_PLAN.md piece 1;
-- approved 2026-11-25). Builds on Scout (0024).
--
-- Run ONCE in the Supabase SQL Editor, after 0001-0037. Before running it, check that
-- today's daily backup exists (Supabase > Database > Backups).
--
-- What this adds:
-- * Two new stages for Scout prospects: "talked" (talked to the owner) and "proposal"
--   (proposal sent).
-- * Deal fields on each prospect: offers (website / seo / ads), the owner's monthly value
--   override, next follow-up date, county, the three guarantee checks (filled in later by
--   piece 7), and "won confirmed" (owner only).
-- * Salespeople may now move THEIR OWN cards between stages and set offers, follow-up
--   date and guarantee checks. They still can't change business facts, the monthly value,
--   who it's assigned to (other than claiming from the pool), or confirm a win.
-- * Won needs at least one offer. Only the owner confirms a win; a confirmed win only
--   moves for the owner. Moving away from Won clears the confirmation.
-- * Visit outcomes now move a card FORWARD only (talked to owner -> "talked").
-- * scout_stage_moves: an add-only log of every stage change (who, from, to, when),
--   written only by the database.
-- Nothing here talks to GoHighLevel or any outside service. Nothing is deleted.
--
-- Undo (only if needed, before anyone uses the new stages): restore the 0024 versions of
-- private.scout_prospect_rules, private.scout_visit_effect and scout_prospects_edit, drop
-- table public.scout_stage_moves, and drop the new columns.

begin;

-- ---------------------------------------------------------------------------
-- 1. Stages and deal fields
-- ---------------------------------------------------------------------------
alter table public.scout_prospects drop constraint scout_prospects_status_check;
alter table public.scout_prospects add constraint scout_prospects_status_check
  check (status in ('new', 'visited', 'talked', 'interested', 'audit', 'proposal', 'not_interested', 'skipped', 'do_not_contact', 'in_ghl', 'won', 'lost'));

alter table public.scout_prospects
  add column county             text check (char_length(county) <= 40 and private.scout_clean(county)),
  add column offers             text[] not null default '{}' check (cardinality(offers) <= 3 and offers <@ array['website', 'seo', 'ads']::text[]),
  add column monthly_usd        numeric(10, 2) check (monthly_usd between 0 and 100000),
  add column next_follow_up     date,
  add column guarantee_years    boolean not null default false,
  add column guarantee_revenue  boolean not null default false,
  add column guarantee_services boolean not null default false,
  add column won_confirmed_at   timestamptz,
  add column won_confirmed_by   uuid references auth.users (id);

-- How far along a stage is. Keep in step with STAGE_RANK in src/lib/pipeline.ts (a test checks).
create function private.scout_stage_rank(p text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p when 'new' then 0 when 'visited' then 1 when 'talked' then 2 when 'interested' then 3
                when 'audit' then 4 when 'proposal' then 5 when 'won' then 6 else null end
$$;
revoke all on function private.scout_stage_rank(text) from public, anon;
grant execute on function private.scout_stage_rank(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Who may change what (replaces the 0024 version)
-- ---------------------------------------------------------------------------
create or replace function private.scout_prospect_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare me text := private.my_role();
begin
  if tg_op = 'INSERT' then
    new.name_key := private.scout_name_key(new.name);
    if private.scout_known(new.business_key, new.name_key) then
      return null;
    end if;
    new.created_at := now();
    new.updated_at := now();
    new.status := 'new';
    new.claimed_at := case when new.assigned_to is not null then now() end;
    new.next_ok_on := null;
    new.archived_at := null;
    new.ghl_lead_id := null;
    new.audit_id := null;
    new.won_confirmed_at := null;
    new.won_confirmed_by := null;
    return new;
  end if;
  -- Business facts and history never change.
  new.id := old.id;
  new.run_id := old.run_id;
  new.created_by := old.created_by;
  new.business_key := old.business_key;
  new.name_key := old.name_key;
  new.name := old.name;
  new.website := old.website;
  new.category := old.category;
  new.address := old.address;
  new.town := old.town;
  new.lat := old.lat;
  new.lng := old.lng;
  new.maps_url := old.maps_url;
  new.rating := old.rating;
  new.reviews := old.reviews;
  new.signals := old.signals;
  new.score := old.score;
  new.reasons := old.reasons;
  new.angle := old.angle;
  new.created_at := old.created_at;
  new.updated_at := now();

  if me = 'sales' and pg_trigger_depth() > 1 then
    -- A logged visit moving the status (private.scout_visit_effect): only status and
    -- the "try again after" date change; everything else stays.
    new.assigned_to := old.assigned_to;
    new.claimed_at := old.claimed_at;
    new.skip_reason := old.skip_reason;
    new.ghl_lead_id := old.ghl_lead_id;
    new.audit_id := old.audit_id;
    new.archived_at := old.archived_at;
    new.county := old.county;
    new.offers := old.offers;
    new.monthly_usd := old.monthly_usd;
    new.next_follow_up := old.next_follow_up;
    new.guarantee_years := old.guarantee_years;
    new.guarantee_revenue := old.guarantee_revenue;
    new.guarantee_services := old.guarantee_services;
    new.won_confirmed_at := old.won_confirmed_at;
    new.won_confirmed_by := old.won_confirmed_by;
  elsif me = 'sales' and old.assigned_to is null then
    -- From the pool: the only change is claiming it for themselves.
    if not (old.status = 'new' and new.assigned_to = auth.uid())
       or new.status is distinct from old.status
       or new.next_ok_on is distinct from old.next_ok_on
       or new.skip_reason is distinct from old.skip_reason
       or new.ghl_lead_id is distinct from old.ghl_lead_id
       or new.audit_id is distinct from old.audit_id
       or new.archived_at is distinct from old.archived_at
       or new.county is distinct from old.county
       or new.offers is distinct from old.offers
       or new.monthly_usd is distinct from old.monthly_usd
       or new.next_follow_up is distinct from old.next_follow_up
       or new.guarantee_years is distinct from old.guarantee_years
       or new.guarantee_revenue is distinct from old.guarantee_revenue
       or new.guarantee_services is distinct from old.guarantee_services
       or new.won_confirmed_at is distinct from old.won_confirmed_at then
      raise exception 'salespeople can only claim an unclaimed prospect' using errcode = 'insufficient_privilege';
    end if;
    new.claimed_at := now();
    return new;
  elsif me = 'sales' then
    -- Their own card: stage, offers, follow-up date and guarantee checks only.
    if new.assigned_to is distinct from old.assigned_to
       or new.next_ok_on is distinct from old.next_ok_on
       or new.skip_reason is distinct from old.skip_reason
       or new.ghl_lead_id is distinct from old.ghl_lead_id
       or new.audit_id is distinct from old.audit_id
       or new.archived_at is distinct from old.archived_at
       or new.county is distinct from old.county
       or new.monthly_usd is distinct from old.monthly_usd
       or new.won_confirmed_at is distinct from old.won_confirmed_at
       or (new.status is distinct from old.status and new.status not in ('new', 'visited', 'talked', 'interested', 'audit', 'proposal', 'won', 'lost')) then
      raise exception 'salespeople can only move their own card and set its offers, follow-up and guarantee checks' using errcode = 'insufficient_privilege';
    end if;
    if old.won_confirmed_at is not null and new.status is distinct from old.status then
      raise exception 'the owner confirmed this win; only the owner can move it' using errcode = 'insufficient_privilege';
    end if;
    if old.status in ('do_not_contact', 'skipped', 'in_ghl') and new.status is distinct from old.status then
      raise exception 'this business is off the board' using errcode = 'insufficient_privilege';
    end if;
  else
    -- Owner and managers.
    if me <> 'owner' and new.won_confirmed_at is distinct from old.won_confirmed_at then
      raise exception 'only the owner confirms a win' using errcode = 'insufficient_privilege';
    end if;
    if me <> 'owner' and old.won_confirmed_at is not null and new.status is distinct from old.status then
      raise exception 'the owner confirmed this win; only the owner can move it' using errcode = 'insufficient_privilege';
    end if;
    if new.assigned_to is distinct from old.assigned_to then
      new.claimed_at := case when new.assigned_to is not null then now() end;
    end if;
  end if;

  -- Everyone: Won needs an offer; the database stamps a confirmation; leaving Won clears it.
  if new.status = 'won' and cardinality(new.offers) = 0 then
    raise exception 'pick at least one offer before marking it won' using errcode = 'check_violation';
  end if;
  if new.status <> 'won' then
    new.won_confirmed_at := null;
    new.won_confirmed_by := null;
  elsif new.won_confirmed_at is not null and old.won_confirmed_at is null then
    new.won_confirmed_at := now();
    new.won_confirmed_by := auth.uid();
  elsif new.won_confirmed_at is not null then
    new.won_confirmed_at := old.won_confirmed_at;
    new.won_confirmed_by := old.won_confirmed_by;
  end if;
  return new;
end;
$$;

grant update (county, offers, monthly_usd, next_follow_up, guarantee_years, guarantee_revenue, guarantee_services, won_confirmed_at)
  on public.scout_prospects to authenticated;

-- Salespeople may now update their own cards too (the trigger above limits what changes).
drop policy scout_prospects_edit on public.scout_prospects;
create policy scout_prospects_edit on public.scout_prospects for update to authenticated
  using (
    (select private.my_role()) in ('owner', 'manager')
    or (
      (select private.my_role()) = 'sales'
      and archived_at is null
      and ((assigned_to is null and status = 'new') or assigned_to = (select auth.uid()))
    )
  )
  with check (
    (select private.my_role()) in ('owner', 'manager')
    or ((select private.my_role()) = 'sales' and assigned_to = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- 3. Visit outcomes move a card forward only (replaces the 0024 version).
--    Keep in step with stageAfterOutcome in src/lib/pipeline.ts.
-- ---------------------------------------------------------------------------
create or replace function private.scout_visit_effect()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.scout_prospects;
  wait integer;
  target text;
  reopen boolean;
begin
  select * into p from public.scout_prospects where id = new.prospect_id;
  select revisit_days into wait from public.scout_settings where id;
  reopen := p.status in ('not_interested', 'lost');
  if new.outcome in ('do_not_contact', 'no_soliciting') then
    update public.scout_prospects set status = 'do_not_contact', updated_at = now() where id = p.id;
    insert into public.scout_do_not_contact (business_key, name_key, added_by)
      values (p.business_key, p.name_key, new.user_id) on conflict (business_key) do nothing;
    return null;
  end if;
  if new.outcome = 'not_interested' then
    if p.status <> 'won' then
      update public.scout_prospects set status = 'not_interested', next_ok_on = (now() at time zone 'America/New_York')::date + wait, updated_at = now() where id = p.id;
    end if;
    return null;
  end if;
  target := case new.outcome
    when 'wants_audit' then 'audit'
    when 'interested' then 'interested'
    when 'owner' then 'talked'
    when 'not_in' then 'visited'
    when 'staff' then 'visited'
  end;
  if target is null or (reopen and target = 'visited') then
    return null;
  end if;
  if reopen or coalesce(private.scout_stage_rank(p.status), 99) < private.scout_stage_rank(target) then
    update public.scout_prospects set status = target, updated_at = now() where id = p.id;
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Stage changes log (add-only, written only by the database)
-- ---------------------------------------------------------------------------
create table public.scout_stage_moves (
  id           uuid primary key default gen_random_uuid(),
  prospect_id  uuid not null references public.scout_prospects (id),
  user_id      uuid references auth.users (id),
  from_status  text not null,
  to_status    text not null,
  at           timestamptz not null default now()
);
create index scout_stage_moves_prospect_idx on public.scout_stage_moves (prospect_id, at desc);
create index scout_stage_moves_user_idx on public.scout_stage_moves (user_id, at desc);

create function private.scout_stage_track()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    insert into public.scout_stage_moves (prospect_id, user_id, from_status, to_status)
      values (new.id, auth.uid(), old.status, new.status);
  end if;
  return null;
end;
$$;
revoke all on function private.scout_stage_track() from public, anon;
create trigger scout_stage_track after update on public.scout_prospects
  for each row execute function private.scout_stage_track();

revoke all on public.scout_stage_moves from public, anon, authenticated;
grant select on public.scout_stage_moves to authenticated;
-- No insert, update or delete grant: only the trigger above writes it.
alter table public.scout_stage_moves enable row level security;
create policy scout_stage_moves_read on public.scout_stage_moves for select to authenticated
  using ((select private.my_role()) in ('owner', 'manager') or user_id = (select auth.uid()));
create policy scout_stage_moves_requires_2fa on public.scout_stage_moves as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

commit;
