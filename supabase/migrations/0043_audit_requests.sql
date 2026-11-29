-- 0043: Audit requests (docs/AUDIT_REQUESTS_PLAN.md).
-- A rep asks for a full audit; a person (developer, owner or manager) runs it in the owner's
-- Claude Project with the brief Atlas wrote, then puts the Google Drive link (and, if Claude
-- gave one, the ATLAS-RESULTS block) back on the request. Atlas never sends anything.
--
-- * audit_settings.project_prompt – the owner's master audit prompt (owner edits; owner,
--   managers and salespeople read, like the rest of the settings row).
-- * audit_requests – one row per request. Owner/managers read all; a salesperson reads the
--   ones they made; a developer reads ONLY the ones assigned to them (never the audits table).
--   Status moves are checked by the database; nobody can change who asked, the audit, the
--   title or the brief afterwards. No deletes: cancel instead. Two-factor required.
-- * Notices: "audit_request" (to the person assigned; to owners + managers when nobody is
--   assigned yet) and "audit_ready" (to whoever asked).
--
-- Run once in the Supabase SQL Editor. Safe before the app update (the app says "needs 0043").

begin;

-- ---------------------------------------------------------------------------
-- 1. The master audit prompt
-- ---------------------------------------------------------------------------
alter table public.audit_settings
  add column project_prompt text check (project_prompt is null or char_length(project_prompt) between 1 and 30000);
grant update (project_prompt) on public.audit_settings to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Requests
-- ---------------------------------------------------------------------------
create table public.audit_requests (
  id              uuid primary key default gen_random_uuid(),
  audit_id        uuid not null references public.audits (id) on delete restrict,
  requested_by    uuid not null default auth.uid() references auth.users (id),
  assigned_staff  uuid references public.staff (id) on delete restrict,
  status          text not null default 'requested'
                    check (status in ('requested', 'in_progress', 'ready', 'sent', 'cancelled')),
  due_on          date not null check (due_on > date '2026-01-01'),
  -- The business name, copied from the audit so the person assigned has a label.
  title           text not null check (
                    char_length(title) between 1 and 120
                    and title !~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}'
                  ),
  note            text check (
                    note is null or (
                      char_length(note) between 1 and 1000
                      and note !~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}'
                      and note !~ '\(?[0-9]{3}\)?[ .-]?[0-9]{3}[ .-][0-9]{4}'
                    )
                  ),
  -- The ready-to-copy prompt (owner's prompt + this audit's inputs + the results template).
  brief           text not null check (char_length(brief) between 1 and 80000),
  result_url      text check (result_url is null or (char_length(result_url) <= 2000 and result_url ~ '^https://(drive|docs)\.google\.com/[^[:space:]]+$')),
  results_text    text check (results_text is null or octet_length(results_text) between 1 and 400000),
  results_used_at timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  started_at      timestamptz,
  ready_at        timestamptz,
  sent_at         timestamptz,
  closed_by       uuid references auth.users (id)
);
create index audit_requests_audit_idx on public.audit_requests (audit_id, created_at desc);
create index audit_requests_staff_idx on public.audit_requests (assigned_staff, status);
create index audit_requests_by_idx on public.audit_requests (requested_by, created_at desc);

-- The rules no policy can express: who may change what, and which status moves are allowed.
-- 42501 = not allowed (who); 23514 = not a valid change (what).
create function private.audit_request_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r text := private.my_role();
  me uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    new.status := 'requested';
    new.result_url := null;
    new.results_text := null;
    new.results_used_at := null;
    new.started_at := null;
    new.ready_at := null;
    new.sent_at := null;
    new.closed_by := null;
    new.created_at := now();
    new.updated_at := now();
    if r = 'sales' and new.assigned_staff is not null then
      raise exception 'Salespeople ask; the owner or a manager assigns.' using errcode = '42501';
    end if;
  else
    -- Never changes after the request is made.
    new.audit_id := old.audit_id;
    new.requested_by := old.requested_by;
    new.title := old.title;
    new.brief := old.brief;
    new.created_at := old.created_at;
    new.updated_at := now();
    new.started_at := old.started_at;
    new.ready_at := old.ready_at;
    new.sent_at := old.sent_at;
    new.closed_by := old.closed_by;

    if old.status in ('sent', 'cancelled') then
      raise exception 'This request is closed.' using errcode = '23514';
    end if;

    if r = 'developer' then
      if new.assigned_staff is distinct from old.assigned_staff or new.due_on is distinct from old.due_on
         or new.note is distinct from old.note or new.results_used_at is distinct from old.results_used_at then
        raise exception 'Developers change only the status, the link and the results.' using errcode = '42501';
      end if;
      if new.status <> old.status and new.status not in ('in_progress', 'ready') then
        raise exception 'Developers start a request or mark it ready.' using errcode = '42501';
      end if;
    elsif r = 'sales' then
      if new.assigned_staff is distinct from old.assigned_staff or new.due_on is distinct from old.due_on
         or new.note is distinct from old.note or new.result_url is distinct from old.result_url
         or new.results_text is distinct from old.results_text then
        raise exception 'Salespeople may only cancel, mark sent, or use the numbers.' using errcode = '42501';
      end if;
      if new.status <> old.status and new.status not in ('cancelled', 'sent') then
        raise exception 'Salespeople may only cancel or mark sent.' using errcode = '42501';
      end if;
    elsif r not in ('owner', 'manager') then
      raise exception 'Not allowed.' using errcode = '42501';
    end if;

    -- Allowed moves.
    if new.status <> old.status and not (
         (old.status = 'requested' and new.status in ('in_progress', 'cancelled'))
      or (old.status = 'in_progress' and new.status in ('requested', 'ready', 'cancelled'))
      or (old.status = 'ready' and new.status in ('in_progress', 'sent', 'cancelled'))
    ) then
      raise exception 'That status change is not allowed.' using errcode = '23514';
    end if;
    if new.status = 'ready' and new.result_url is null then
      raise exception 'Add the audit link before marking it ready.' using errcode = '23514';
    end if;
    if new.results_used_at is not null and old.results_used_at is null and new.results_text is null then
      raise exception 'There are no numbers to use.' using errcode = '23514';
    end if;

    if new.status <> old.status then
      if new.status = 'in_progress' and old.status = 'requested' then new.started_at := now(); end if;
      if new.status = 'ready' then new.ready_at := now(); end if;
      if new.status = 'sent' then new.sent_at := now(); end if;
      if new.status in ('sent', 'cancelled') then new.closed_by := me; end if;
    end if;
  end if;

  -- The person assigned must be on the team as a developer, owner or manager.
  if new.assigned_staff is not null and (tg_op = 'INSERT' or new.assigned_staff is distinct from old.assigned_staff) then
    if not exists (
      select 1 from public.team_members tm
      where tm.staff_id = new.assigned_staff and tm.role in ('developer', 'owner', 'manager')
    ) then
      raise exception 'That person can''t take audit requests.' using errcode = '23514';
    end if;
  end if;
  if new.status in ('in_progress', 'ready') and new.assigned_staff is null then
    raise exception 'Assign someone first.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.audit_request_guard() from public, anon, authenticated;
create trigger audit_request_guard before insert or update on public.audit_requests
  for each row execute function private.audit_request_guard();

revoke all on public.audit_requests from public, anon, authenticated;
grant select, insert on public.audit_requests to authenticated;
grant update (assigned_staff, status, due_on, note, result_url, results_text, results_used_at) on public.audit_requests to authenticated;
-- No delete grant: requests are cancelled, never deleted.
alter table public.audit_requests enable row level security;

create policy audit_requests_read on public.audit_requests for select to authenticated
  using (
    (select private.my_role()) in ('owner', 'manager')
    or ((select private.my_role()) = 'sales' and requested_by = (select auth.uid()))
    or ((select private.my_role()) = 'developer' and assigned_staff is not null and assigned_staff = (select private.my_staff_id()))
  );
-- Only for an audit the person can read (the audits rules decide: a salesperson, their own).
create policy audit_requests_add on public.audit_requests for insert to authenticated
  with check (
    requested_by = (select auth.uid())
    and (select private.my_role()) in ('owner', 'manager', 'sales')
    and exists (select 1 from public.audits a where a.id = audit_id and a.archived_at is null)
  );
create policy audit_requests_edit on public.audit_requests for update to authenticated
  using (
    (select private.my_role()) in ('owner', 'manager')
    or ((select private.my_role()) = 'sales' and requested_by = (select auth.uid()))
    or ((select private.my_role()) = 'developer' and assigned_staff is not null and assigned_staff = (select private.my_staff_id()))
  )
  with check (
    (select private.my_role()) in ('owner', 'manager')
    or ((select private.my_role()) = 'sales' and requested_by = (select auth.uid()))
    or ((select private.my_role()) = 'developer' and assigned_staff is not null and assigned_staff = (select private.my_staff_id()))
  );
create policy audit_requests_requires_2fa on public.audit_requests as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

-- ---------------------------------------------------------------------------
-- 3. Notices
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('assigned', 'unassigned', 'due_changed', 'comment', 'reassign_request', 'client_lost', 'needs_owner', 'va_request', 'va_decided', 'audit_request', 'audit_ready'));
alter table public.notification_settings drop constraint notification_settings_muted_check;
alter table public.notification_settings add constraint notification_settings_muted_check
  check (muted <@ array['assigned', 'unassigned', 'due_changed', 'comment', 'reassign_request', 'due_tomorrow', 'client_lost', 'needs_owner', 'va_request', 'va_decided', 'audit_request', 'audit_ready']::text[]);

create function private.notify_audit_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assigned_staff is not null and (tg_op = 'INSERT' or new.assigned_staff is distinct from old.assigned_staff) then
    perform private.notify_staff(new.assigned_staff, 'audit_request', null, 'Audit to run: ' || new.title);
  elsif tg_op = 'INSERT' and new.assigned_staff is null then
    insert into public.notifications (user_id, kind, action_id, title, actor)
    select tm.user_id, 'audit_request', null, left('Audit request needs someone: ' || new.title, 200), new.requested_by
    from public.team_members tm
    where tm.role in ('owner', 'manager')
      and tm.user_id is distinct from new.requested_by
      and not exists (select 1 from public.notification_settings ns where ns.user_id = tm.user_id and 'audit_request' = any (ns.muted));
  end if;
  if tg_op = 'UPDATE' and new.status = 'ready' and old.status <> 'ready' then
    insert into public.notifications (user_id, kind, action_id, title, actor)
    select new.requested_by, 'audit_ready', null, left('Audit ready: ' || new.title, 200), auth.uid()
    where new.requested_by is distinct from auth.uid()
      and not exists (select 1 from public.notification_settings ns where ns.user_id = new.requested_by and 'audit_ready' = any (ns.muted));
  end if;
  return new;
end;
$$;
revoke all on function private.notify_audit_request() from public, anon, authenticated;
create trigger audit_requests_notify after insert or update on public.audit_requests
  for each row execute function private.notify_audit_request();

commit;

-- ---------------------------------------------------------------------------
-- UNDO (only if something is wrong; one block in the SQL Editor).
--
-- begin;
-- drop trigger audit_requests_notify on public.audit_requests;
-- drop function private.notify_audit_request();
-- delete from public.notifications where kind in ('audit_request', 'audit_ready');
-- update public.notification_settings set muted = array_remove(array_remove(muted, 'audit_request'), 'audit_ready');
-- alter table public.notifications drop constraint notifications_kind_check;
-- alter table public.notifications add constraint notifications_kind_check
--   check (kind in ('assigned', 'unassigned', 'due_changed', 'comment', 'reassign_request', 'client_lost', 'needs_owner', 'va_request', 'va_decided'));
-- alter table public.notification_settings drop constraint notification_settings_muted_check;
-- alter table public.notification_settings add constraint notification_settings_muted_check
--   check (muted <@ array['assigned', 'unassigned', 'due_changed', 'comment', 'reassign_request', 'due_tomorrow', 'client_lost', 'needs_owner', 'va_request', 'va_decided']::text[]);
-- drop table public.audit_requests;
-- drop function private.audit_request_guard();
-- revoke update (project_prompt) on public.audit_settings from authenticated;
-- alter table public.audit_settings drop column project_prompt;
-- commit;
