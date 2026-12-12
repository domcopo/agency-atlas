# Usage tracking (owner only, 0050)

Written 2026-12-12 on branch `usage-tracking`. Not yet run or tested.

## What

The owner can see who uses Atlas and which areas, over the last 30 days:

- **Per person:** last seen, days active (New York days), top 3 areas.
- **Per area:** visits and how many people.

Screen: **Account → Usage** (`/account/usage`), owner only. Everyone else gets the
owner-only note, and the database returns them nothing anyway.

## Why

To see which parts of Atlas the team actually uses, so the owner knows what to improve,
simplify or teach, and who may need help getting started.

## What is recorded (and what is not)

One row: **who** (their login), **which area** (one word) and **when**. The 12 words are
`home, clients, work, sales, audits, growth, kit, notifications, account, billing, trash, safety`.

| Page address | Recorded as |
|---|---|
| `/` | home |
| `/clients/...` | clients |
| `/work/...`, `/work-orders` | work |
| `/sales/...` | sales |
| `/audits/...` | audits |
| `/growth/...` | growth |
| `/kit/...` | kit |
| `/notifications` | notifications |
| `/account/...` | account |
| `/billing` | billing |
| `/trash` | trash |
| `/safety` | safety |
| anything else (sign-in, two-factor, audit decks…) | nothing |

**Never recorded:** the page address itself, ids, client or lead names, search terms, query
strings or anything typed. The word is worked out in the browser from the first part of the
path only, checked again on the server (`asUsageFeature`) and by the database (check rule).

**Repeats:** the same person and area count once per 10 minutes. The browser skips quick
back-and-forth, and the database quietly skips any repeat within 10 minutes.

**Preview:** while the owner or a manager previews a developer's view, nothing is recorded.

## How it works

| Piece | File |
|---|---|
| Table, rules, 10-minute repeat skip | `supabase/migrations/0050_usage_events.sql` |
| Fixed list, address → word, summary maths (pure, tested) | `src/lib/usage.ts`, `tests/usage.test.ts` |
| The only write: `logUsage` (insert only, starts with the preview lock) | `src/app/actions.ts` |
| Calls it when the page changes; draws nothing; off in a preview | `src/components/shell/UsageTracker.tsx`, in `src/app/(app)/layout.tsx` |
| The only read: `getUsage` (owner check, like billing) | `src/lib/data-source.ts` |
| Owner page; link on Account for the owner only | `src/app/(app)/account/usage/page.tsx`, `src/app/(app)/account/page.tsx` |
| Break-in tests | `supabase/tests/10_rls_break_in.sql` (section 7cr) |
| Guardrails | `tests/guardrails.test.ts`, "usage tracking (0050)" |

## Privacy and security

- **Owner only:** only the owner can read `usage_events`, with two-factor. Managers can't,
  and nobody can read even their own rows.
- **Own rows only:** each team member adds only their own rows. The database sets the
  person and the time, so the app can't record anyone else.
- **No changes or deletes from the app:** no update or delete grants.
- **Signed-out visitors:** get nothing.
- **Nowhere else:** usage never goes to the AI, GoHighLevel, the owner summary (dashboard
  feed) or any other screen. The guardrails pin this.
- **Tell the team.** It's a workplace tool, but people should know Atlas records which areas
  they open (not what they do there).

## Running it

1. Check today's daily backup exists (Supabase → Database → Backups).
2. Run `supabase/migrations/0050_usage_events.sql` once in the SQL Editor.
3. Before that, the app works as normal. It records nothing, and the Usage page says it
   needs 0050.

## Cleanup (by hand)

Atlas shows 30 days. To remove rows older than 90 days, the owner runs this in the SQL Editor
(it's also at the end of 0050):

```sql
delete from public.usage_events where created_at < now() - interval '90 days';
```

## Undo

```sql
begin;
drop table public.usage_events;
drop function private.usage_events_guard();
commit;
```

This removes all usage history. The app keeps working. To also remove the screen and the
tracker, revert the branch's app changes.
