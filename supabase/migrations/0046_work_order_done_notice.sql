-- 0046_work_order_done_notice.sql
-- Done notice to the person who created a work order.
--
-- When a work order is approved as done (its status moves to 'done'; only the owner or a
-- manager can do that, 0011), the person who CREATED it gets one in-app notice: "Done: <title>".
--   * In Atlas only. Nothing is emailed, texted or pushed (same as every notice since 0017).
--   * Not sent when the creator is the person who approved it.
--   * Not sent when the creator is no longer on the team, or muted "work_done".
--   * The creator is actions.created_by: filled by the database with the signed-in person when
--     the work order is added (0006: default auth.uid(), and the insert rule requires it to be
--     you), and nobody can change it afterwards (no update grant). So it can't be faked.
--
-- No new table. This reuses public.notifications (0017): RLS on, two-factor (restrictive aal2)
-- rule, each person reads and marks read only their own rows, nobody can write or delete them
-- by hand. Only this database trigger writes the new kind.
--
-- The notice changes only the notified person's "N new notices" count (it is a notifications
-- row; no other count reads that table). It is not a work order or a client, so no other
-- count moves.
--
-- Run ONCE in the SQL Editor, after 0043 (it rewrites the two notice-kind lists 0043 set; 0044
-- and 0045 don't touch them). Undo at the end.

begin;

-- ---------------------------------------------------------------------------
-- 1. The new kind (every kind so far, plus 'work_done').
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('assigned', 'unassigned', 'due_changed', 'comment', 'reassign_request', 'client_lost', 'needs_owner', 'va_request', 'va_decided', 'audit_request', 'audit_ready', 'work_done'));
alter table public.notification_settings drop constraint notification_settings_muted_check;
alter table public.notification_settings add constraint notification_settings_muted_check
  check (muted <@ array['assigned', 'unassigned', 'due_changed', 'comment', 'reassign_request', 'due_tomorrow', 'client_lost', 'needs_owner', 'va_request', 'va_decided', 'audit_request', 'audit_ready', 'work_done']::text[]);

-- ---------------------------------------------------------------------------
-- 2. The notice. Runs after the change is saved, only when a work order becomes done.
-- ---------------------------------------------------------------------------
create function private.work_order_done_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, action_id, title, actor)
  select tm.user_id, 'work_done', new.id, left('Done: ' || new.title, 200), auth.uid()
  from public.team_members tm
  where tm.user_id = new.created_by
    and tm.user_id is distinct from auth.uid()
    and not exists (select 1 from public.notification_settings ns where ns.user_id = tm.user_id and 'work_done' = any (ns.muted));
  return null;
end;
$$;
revoke all on function private.work_order_done_notify() from public, anon, authenticated;
-- Owned by postgres (the SQL Editor's role already; said explicitly so it can't end up elsewhere).
alter function private.work_order_done_notify() owner to postgres;
-- Fires only when the status really changes into done: saving a done work order again sends nothing.
create trigger work_order_done_notify after update of status on public.actions
  for each row
  when (new.kind = 'work_order' and new.status = 'done' and old.status is distinct from 'done')
  execute function private.work_order_done_notify();

commit;

-- ---------------------------------------------------------------------------
-- UNDO (only if something is wrong; one block in the SQL Editor).
--
-- begin;
-- drop trigger work_order_done_notify on public.actions;
-- drop function private.work_order_done_notify();
-- delete from public.notifications where kind = 'work_done';
-- update public.notification_settings set muted = array_remove(muted, 'work_done');
-- alter table public.notifications drop constraint notifications_kind_check;
-- alter table public.notifications add constraint notifications_kind_check
--   check (kind in ('assigned', 'unassigned', 'due_changed', 'comment', 'reassign_request', 'client_lost', 'needs_owner', 'va_request', 'va_decided', 'audit_request', 'audit_ready'));
-- alter table public.notification_settings drop constraint notification_settings_muted_check;
-- alter table public.notification_settings add constraint notification_settings_muted_check
--   check (muted <@ array['assigned', 'unassigned', 'due_changed', 'comment', 'reassign_request', 'due_tomorrow', 'client_lost', 'needs_owner', 'va_request', 'va_decided', 'audit_request', 'audit_ready']::text[]);
-- commit;
