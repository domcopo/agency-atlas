-- 0048: Client message summaries (docs/CLIENT_MESSAGES_PLAN.md, phase M1, approved 2026-12-10).
-- An owner or manager asks the AI to read the agency's recent texts, emails and chats with ONE
-- client (only a contact confirmed as that client; never leads, prospects or anyone else) and
-- gets a short summary on screen. Tapping "Save summary" keeps the summary here.
--
-- * client_message_summaries – the saved summaries. THERE IS NO COLUMN FOR MESSAGE TEXT: the
--   app holds the messages in memory only while the AI writes the summary, then drops them.
--   Every line is short (300 characters max, 5 lines per list) and may not contain an email
--   address or a phone number. Owner + managers read and add; nobody edits; they go when the
--   client is deleted forever (Trash). Two-factor required.
-- * ai_usage: new feature "message_insights" (the list keeps every earlier feature).
--
-- Run once in the Supabase SQL Editor. Safe before the app update (the app says "needs 0048").

begin;

-- ---------------------------------------------------------------------------
-- 1. A check for every short line: 1–300 characters, no emails, no phone numbers.
-- ---------------------------------------------------------------------------
create function private.summary_line_ok(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is not null
    and char_length(btrim(p)) between 1 and 300
    and p !~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}'
    and p !~ '\(?[0-9]{3}\)?[ .-]?[0-9]{3}[ .-][0-9]{4}'
$$;
revoke all on function private.summary_line_ok(text) from public, anon;
grant execute on function private.summary_line_ok(text) to authenticated; -- the table's checks run as the signed-in person

create function private.summary_lines_ok(p text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is not null
    and coalesce(array_length(p, 1), 0) <= 5
    and not exists (select 1 from unnest(p) as l(line) where not private.summary_line_ok(l.line))
$$;
revoke all on function private.summary_lines_ok(text[]) from public, anon;
grant execute on function private.summary_lines_ok(text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Saved summaries
-- ---------------------------------------------------------------------------
create table public.client_message_summaries (
  id                uuid primary key default gen_random_uuid(),
  client_id         uuid not null references public.clients (id) on delete cascade,
  period_start      date not null,
  period_end        date not null check (period_end >= period_start and period_end - period_start <= 92),
  message_count     integer not null check (message_count between 1 and 500),
  channels          text[] not null check (
                      coalesce(array_length(channels, 1), 0) between 1 and 5
                      and channels <@ array['text', 'email', 'chat', 'call', 'other']::text[]
                    ),
  mood              text not null check (mood in ('happy', 'neutral', 'worried', 'upset', 'unclear')),
  headline          text not null check (private.summary_line_ok(headline)),
  open_asks         text[] not null default '{}' check (private.summary_lines_ok(open_asks)),
  our_promises      text[] not null default '{}' check (private.summary_lines_ok(our_promises)),
  waiting_questions text[] not null default '{}' check (private.summary_lines_ok(waiting_questions)),
  next_move         text not null check (private.summary_line_ok(next_move)),
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now()
);
create index client_message_summaries_client_idx on public.client_message_summaries (client_id, created_at desc);

-- The database sets who saved it and when.
create function private.message_summary_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := now();
  new.created_by := (select auth.uid());
  return new;
end;
$$;
revoke all on function private.message_summary_stamp() from public, anon;
create trigger client_message_summaries_stamp before insert on public.client_message_summaries
  for each row execute function private.message_summary_stamp();

revoke all on public.client_message_summaries from public, anon, authenticated;
grant select, insert on public.client_message_summaries to authenticated;
alter table public.client_message_summaries enable row level security;
create policy client_message_summaries_read on public.client_message_summaries for select to authenticated
  using ((select private.my_role()) in ('owner', 'manager'));
create policy client_message_summaries_add on public.client_message_summaries for insert to authenticated
  with check ((select private.my_role()) in ('owner', 'manager') and created_by = (select auth.uid()));
create policy client_message_summaries_requires_2fa on public.client_message_summaries as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2')
  with check ((select auth.jwt() ->> 'aal') = 'aal2');

-- ---------------------------------------------------------------------------
-- 3. AI cost log: one more feature (every earlier one kept).
-- ---------------------------------------------------------------------------
alter table public.ai_usage drop constraint ai_usage_feature_check;
alter table public.ai_usage add constraint ai_usage_feature_check
  check (feature in ('briefing', 'client_profile', 'work_orders', 'work_prompt', 'quick_add', 'ask_toad', 'care_suggestions', 'care_draft', 'audit_words', 'message_insights'));

commit;

-- ---------------------------------------------------------------------------
-- UNDO (only if something is wrong; one block in the SQL Editor). Removes every saved summary.
--
-- begin;
-- delete from public.ai_usage where feature = 'message_insights';
-- alter table public.ai_usage drop constraint ai_usage_feature_check;
-- alter table public.ai_usage add constraint ai_usage_feature_check
--   check (feature in ('briefing', 'client_profile', 'work_orders', 'work_prompt', 'quick_add', 'ask_toad', 'care_suggestions', 'care_draft', 'audit_words'));
-- drop table public.client_message_summaries;
-- drop function private.message_summary_stamp();
-- drop function private.summary_lines_ok(text[]);
-- drop function private.summary_line_ok(text);
-- commit;
