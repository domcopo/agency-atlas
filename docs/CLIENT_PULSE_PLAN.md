# Plan: Client Pulse, automatic message summaries (phase M2)

Status: **Step 1 approved by the owner 2026-12-10 and built on branch `docs/client-pulse-plan` (not merged, not deployed). Migration `0049` run on live 2026-12-11.** Step 2 (true hourly timer) and M3 (call transcripts) still need approval.

Built as planned, with these choices (owner can change them):
- Automatic summaries are **off** until the owner switches them on (Clients → Client Pulse → owner settings) and switches on each client ("Auto on"). Suggested start: 2–3 pilot clients.
- Caps as drafted: 1 per client per hour (database refuses a 2nd within 50 minutes), 10 clients per visit, 60 per day (database-enforced). Stops at 80% of the AI budget and after 120 seconds per visit (pages allow 180 s).
- Mood does **not** change health scores (decision 5 still open).
- Auto runs show under the same "Message Summaries" bot in the cost log (the log has no manual/auto field); the summaries themselves are marked `source = 'auto'`.
- Raising the monthly AI budget is the owner's step (the default $10 covers roughly 300 summaries).
Builds on M1 (`docs/CLIENT_MESSAGES_PLAN.md`, live 2026-12-10). Call transcripts stay in M3 (separate approval).

## What the owner asked for

> "Atlas should automatically read texts and transcripts as they come in, live or every hour, whatever is better, and maybe track this with a cool visual."

Scope stays the same as M1: **our own clients only**, through a contact confirmed as that client. Never a client's leads or prospects, never our sales prospects.

## The short version

- **When:** about hourly, not live. Atlas refreshes a client's summary when that client has new messages and the last summary is over an hour old.
- **How it starts (step 1, recommended): catch-up on open.** When the owner or a manager opens Home or Clients, Atlas checks which clients have new messages and refreshes them in the background, as that person. Same pattern as the daily GoHighLevel sync and SEO Watcher (owner chose catch-up on open for Watcher on 2026-11-28).
- **Saved automatically:** the summary only (as in M1). The messages themselves are still never saved, logged or shown.
- **The visual:** a "Client Pulse" board on the Clients tab (below).
- **Calls:** still length only. Transcripts are M3.

## Why not live, and why not a true hourly timer (yet)

| Option | How | Why / why not |
|---|---|---|
| **Live** | GoHighLevel pushes each message to Atlas (a "webhook") | Needs setup inside GoHighLevel and a new public door into Atlas that accepts incoming data. Rule 1 keeps Atlas read-only toward GoHighLevel; a public incoming door is the riskiest kind of addition. Minutes of delay don't matter for client care. **Not recommended.** |
| **Catch-up on open (step 1)** | Runs when an owner/manager opens Atlas, at most once an hour per client | Every read and save runs as the signed-in person, under the database's normal rules. No new keys. Trade-off: nothing refreshes while nobody has Atlas open; the first person to open it gets fresh summaries. **Recommended first.** |
| **True hourly timer (step 2, later)** | Vercel Cron runs every hour, even at night | Runs with nobody signed in, so it needs its own locked-down door (a token-checked route + one narrow SECURITY DEFINER database function, like the owner summary). More to build and more to protect. Only if step 1 proves too slow. |

## How it works (step 1)

1. Owner or manager opens Home or Clients. The page shows instantly; the check runs afterwards in `after()`.
2. Atlas lists clients that have **a confirmed GoHighLevel contact**, have **auto-summaries on** (owner switch, per client and overall), and **have new activity** since their last summary. "New activity" comes from the message *times* Atlas already keeps (`ghl_contact_stats`, `0008`), refreshed with the same read-only times call.
3. For each, oldest first, up to the caps: read messages exactly as M1 does (`readClientMessageText`, same limits), summarize, save. Then stop.
4. The Pulse board and client pages show the new summaries next time they load.

**Caps (DRAFT numbers, owner decision):**
- At most **1 auto-summary per client per hour**.
- At most **10 clients per catch-up**, and **60 auto-summaries per day** across the agency.
- The existing monthly AI budget and its hard stop still apply. Auto-summaries stop first, at 80% of the budget, so manual reads and other AI features keep working.

## The Client Pulse board (Clients tab, owner + managers)

One row per client with a confirmed contact, sorted by who needs attention first:

| Part | Shows |
|---|---|
| Mood timeline | One dot per summary over the last 8 weeks, coloured happy (green) → neutral (grey) → worried (amber) → upset (red); "unclear" is hollow |
| Waiting on us | How long since the client's last message with no reply from us (from message times, no AI needed) |
| Badges | "2 questions waiting", "1 promise open", "Mood dropped" (worse than the summary before) |
| Headline + next move | From the latest summary |
| Tap | Opens the client page's "Recent messages" card (M1) with the full summary and saved history |

Sort order (DRAFT): upset or worried first → longest wait on us → most open questions → everyone else. "Mood dropped" can also appear as an action card on the Clients page (max 5 cards, existing rule).

VAs, developers and sales never see the board (database rule, not hidden buttons).

## Database (proposed `0049`; number to be confirmed with the owner)

- `client_message_summaries` (from `0048`): add `source` (`manual` or `auto`). Nothing else changes; still summary lines only.
- `message_auto_settings`: one row (`enabled`, daily cap, per-catch-up cap) plus per-client `auto_on` (owner only edits; owner + managers read).
- Tracking for "last refreshed" per client lives in the summaries themselves (newest `created_at`), so no second copy of message data.
- RLS + restrictive aal2 + break-in tests for the new table, as always.

## Code changes (step 1)

- `src/lib/message-pulse.ts` (pure, tested): who is due (new activity, hourly limit, caps), sort order, "mood dropped", "waiting on us".
- `src/app/actions.ts`: `autoMessageSummaries()` (catch-up, in `after()`, owner/manager only, stops at caps and budget), `setMessageAuto` (owner).
- `src/lib/data-source.ts`: `getClientPulse()` (rows for the board).
- `src/components/clients/ClientPulse.tsx`: the board (plain text only, respects reduced motion).
- `src/lib/bot-runs.ts`: auto runs show as "Message Summaries: summarized a client's messages (auto)".
- Guardrails: auto summaries go through the same confirmed-contact door; the catch-up never logs, returns or stores message text; only owner/manager pages start it.

## How to test

- Unit tests with fictional clients: due/not due, hourly limit, caps, budget stop, sort order, mood dropped.
- Break-in tests (`npm run test:rls`) for `0049`.
- Live: turn auto on for 2–3 clients for a week, check the summaries against GoHighLevel, then widen.

## What "done" means (step 1)

Opening Atlas refreshes summaries for clients with new messages within the caps; the Pulse board shows mood history, waiting time and badges; all tests and checks pass; the owner has watched it for a week on a few clients before turning it on for everyone.

## Cost

- AI: about **$0.03 per summary** (estimate at current model prices: ~4,000 tokens in, ~400 out). With the hourly limit and only clients with new messages: roughly **$15–40/month** typical for 33 clients, **~$90/month** worst case under the 60/day cap. The default AI budget ($10/month) would need raising.
- GoHighLevel: $0 (same read-only access as M1).
- Developer time (estimate): step 1 ~10–16 hours; step 2 (true timer) another ~6–10.

## Open decisions for the owner

1. Approve **step 1 (catch-up on open)** now, and step 2 (true hourly timer) only later if needed?
2. **Auto-saving** summaries without a person tapping Save: OK? (Messages still never saved.)
3. **Caps:** 1 per client per hour, 10 per catch-up, 60 per day; and the new **monthly AI budget**.
4. **Which clients first:** a pilot of 2–3 for a week?
5. Should "upset" / "worried" **lower the health score**? (Rule change in `ops.ts`, tested.)
6. Migration number **0049**: OK to claim?
7. **Calls (M3):** do we record client calls today, and in which states are our clients? Some states need everyone's consent to record. Needed before transcripts.

## Things to verify before building

- How fresh GoHighLevel's conversation times are when read hourly (they're synced daily today).
- That the M1 field names (`body`, `meta.email.subject`) hold on the first live runs.
- M3 only: whether GoHighLevel's API offers call transcripts for our account, and which permission it needs.
