-- 0047_review_fixes.sql
-- Three small fixes from the 2026-12-10 code review. No new tables, no data changes.
--
--   1. Delete forever works again for a client that once had a Work suggestion dismissed.
--      0038 linked work_suggestion_dismissals to clients with "on delete restrict", and 0019's
--      cascade list (which runs before 0038) never covered it, so the owner's Delete forever
--      was refused with a foreign key error. Now those dismissals go with the client, like
--      check-ins, work and history already do.
--   2. VAs no longer read work order lines on a client's timeline. 0033 let VAs read every
--      activity line of a client, but those lines include "Work order added: <title>", renames
--      and status changes, and VAs must never see work orders (actions_read_va). A VA now sees
--      a line only when it isn't about an action, or is about one they may read (a client
--      follow-up or issue): the check runs as the VA, so actions_read_va decides.
--   3. The work order done notice (0046) goes only to a creator who is still owner or manager.
--      Since 0044 the owner can change roles, and a manager moved to sales or VA must not get
--      "Done: <title>" for a work order they can no longer see.
--
-- Run ONCE in the SQL Editor, after 0046. Undo at the end.

begin;

-- 1. Dismissals go with their client on Delete forever.
alter table public.work_suggestion_dismissals drop constraint work_suggestion_dismissals_client_id_fkey;
alter table public.work_suggestion_dismissals add constraint work_suggestion_dismissals_client_id_fkey
  foreign key (client_id) references public.clients (id) on delete cascade;

-- 2. VAs: timeline lines only for things they may see.
drop policy activity_read_va on public.activity;
create policy activity_read_va on public.activity for select to authenticated
  using (
    (select private.my_role()) = 'va'
    and client_id is not null
    and (action_id is null or exists (select 1 from public.actions a where a.id = action_id))
  );

-- 3. Done notice: only to a creator who is still owner or manager (same as 0046 otherwise).
create or replace function private.work_order_done_notify()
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
    and tm.role in ('owner', 'manager')
    and tm.user_id is distinct from auth.uid()
    and not exists (select 1 from public.notification_settings ns where ns.user_id = tm.user_id and 'work_done' = any (ns.muted));
  return null;
end;
$$;
revoke all on function private.work_order_done_notify() from public, anon, authenticated;
alter function private.work_order_done_notify() owner to postgres;

commit;

-- ---------------------------------------------------------------------------
-- UNDO (only if something is wrong; one block in the SQL Editor).
--
-- begin;
-- alter table public.work_suggestion_dismissals drop constraint work_suggestion_dismissals_client_id_fkey;
-- alter table public.work_suggestion_dismissals add constraint work_suggestion_dismissals_client_id_fkey
--   foreign key (client_id) references public.clients (id) on delete restrict;
-- drop policy activity_read_va on public.activity;
-- create policy activity_read_va on public.activity for select to authenticated
--   using ((select private.my_role()) = 'va' and client_id is not null);
-- Then re-run the "create function private.work_order_done_notify()" block from 0046 as
-- "create or replace function" (the same function without the role line).
-- commit;
