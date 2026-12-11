# Plan: Atlas reads our own messages and calls with our clients

Status: **M1 approved 2026-12-10 and built on branch `docs/client-messages-plan` (not merged, not deployed). Migration `0048` run on live 2026-12-10. M2 and M3 still need approval (CLAUDE.md rule 8).** Not yet checked against a live GoHighLevel account: confirm on the first real run that texts arrive in `body` and email subjects in `meta.email.subject` (some email bodies may need a separate endpoint and will show as subject only).
Migration number: proposed `0048` (next free today). Confirm with the owner before claiming it.

Not legal advice. Items marked "flagged for review" need a human decision.

---

## What the owner asked for

> Read text messages and calls with **my own clients**. Not their clients, prospects or leads.

Today Atlas reads only the **times** of calls and messages (Phase 6: `docs/PHASE6_SETUP.md`). It never reads what was said. The owner wants Atlas to understand the conversations, so the team can spot unhappy clients, catch promises made on calls, and stop logging check-ins by hand.

## The short version

- **Who:** only conversations between the agency and **contacts already confirmed as one of our clients** (`ghl_contact_links.status = 'confirmed'`). Everyone else is skipped before any text is read: our clients' customers, their leads, and the agency's own sales prospects.
- **Where:** only the agency's own GoHighLevel sub-account (the token Atlas already uses). Client sub-accounts are never read for this.
- **What is kept:** **a short AI summary, not the messages.** The raw text is held in server memory only while one summary is written, then dropped. It is never saved to the database, logs, notices or the browser.
- **Who sees it:** owner and managers only (two-factor, database-enforced). Not developers, sales or VAs (open decision 3).
- **What the AI may do:** write suggestions. A person taps to add anything to client memory or a work order. Nothing is ever sent, and **GoHighLevel stays read-only** (rule 1 doesn't change).
- **Calls:** call *transcripts* come last (phase M3), only after recording consent is checked and we've confirmed what GoHighLevel's API actually provides. Recordings (audio) are never downloaded.

## Why it didn't read messages before

It was a "start small" choice, written down from day one. `docs/PRIVACY_CHECKLIST.md`: *"Start with counts, references, and metadata. Message bodies only when justified and approved."* The threat model planned message text and transcripts for later, with these risks:

| Risk | Plain English | How this plan handles it |
|---|---|---|
| Over-collection (threat 8) | Texts hold things nobody meant for a database: addresses, health or money problems, family news | Summary only; raw text never saved; phones and emails scrubbed before the AI; short retention |
| Prompt injection (threat 4) | Anyone can text "ignore your instructions and…" | AI has no tools (unchanged); text is wrapped and marked as data; output is a fixed JSON shape, checked field by field; the existing injection test set grows |
| Private data in logs or notices (threat 9) | Text leaking into error logs or phone notifications | Tests pin that message fields never reach logs, notices or the browser |
| Recording laws | Some states require everyone on a call to agree to recording | Transcripts wait for phase M3 and the consent check |
| Wrong person | Reading a client's customer by mistake | Only confirmed client contact IDs can be read; the code refuses anything else; tested |

## How it works (M1)

```
Owner/manager taps "Read recent messages" on a client
        │
        ▼
Server checks: signed in, two-factor, owner/manager, client has a CONFIRMED GHL contact
        │  (anything else → stop, nothing fetched)
        ▼
GET (read-only, allowlisted) the last messages with THAT contact only
   – capped: last 30 days, at most 60 messages, at most ~12,000 characters
        │  text kept in memory only
        ▼
Clean: scrubContacts + redact (names → codes), cut long emails, label automated messages
        │
        ▼
AI (no tools, budget-checked, logged to ai_usage as "message_insights")
        │  returns fixed JSON: mood, open asks, our promises, waiting questions, next move
        ▼
Checked field by field → shown on screen → raw text dropped
        │
        ▼
A person taps "Save summary", "Add to client memory" or "Make work order". Nothing is saved before that.
```

## Phases

| Phase | What | Saves anything? |
|---|---|---|
| **M0** | Owner decisions below, privacy checklist items, client contract wording | No code |
| **M1** | Texts, emails and chat only. On-demand button per client (owner/manager). Summary on screen; "Save summary" keeps the summary only | Summaries only, after a tap |
| **M2** | Optional weekly summaries for clients the owner picks; a "mood" trend on the client page; mood can feed health scores (rule change in `ops.ts`, tested) | Summaries only |
| **M3** | Call transcripts, **only if** GoHighLevel's API provides them for our account and the recording-consent check is done | Summaries only |

Each phase gets its own OK. M2 and M3 are not approved by approving M1.

## Database (proposed `0048`)

- `client_message_summaries`: `id`, `client_id`, `period_start`, `period_end`, `message_count`, `channels`, `mood` (`happy` / `neutral` / `worried` / `upset` / `unclear`), `open_asks` (short text list), `our_promises`, `waiting_questions`, `next_move`, `created_by`, `created_at`.
  - **No message text column.** A check rule caps each text field (for example 300 characters) and a database clean-up step like Scout's `private.scout_clean` blocks emails and phone numbers.
  - RLS: owner + managers read and insert; restrictive `aal2` policy; no updates; deletes only through Trash / Delete forever. Break-in tests in `supabase/tests/10_rls_break_in.sql` for developer, sales, VA and signed-out users.
  - Retention: summaries older than 12 months are flagged for Delete forever (open decision 5).
- `ai_usage_feature_check` rewrite adds `message_insights`. **It must list every feature already in the constraint** (CLAUDE.md database rule).
- App code keeps working before `0048` is run ("needs 0048" message; on-screen summary still works, Save is disabled).

## Code changes (M1)

| File | Change |
|---|---|
| `src/lib/ghl/client.ts` | One new function, `readClientMessageText(contactId)`. Accepts only an ID the caller proved is a confirmed client link. Reads `body` (and email subject) **only inside this function**. No new GHL addresses: it uses the already-allowlisted `/conversations/search` and `/conversations/{id}/messages` |
| `src/lib/ai/message-snapshot.ts` (new) | Pure: clean, cap, scrub, redact, wrap as data. Tested |
| `src/lib/message-insights.ts` (new) | Pure: parse and check the AI's JSON (unknown fields dropped, lengths capped, mood must be one of the allowed values). Tested |
| `src/lib/ai/client.ts` | No change to how requests are sent; new prompt goes through `askAi` like every other feature |
| `src/app/actions.ts` | `readClientMessages(clientId)` (owner/manager, `notWhilePreviewing`, returns the summary, saves nothing) and `saveMessageSummary(...)` |
| Client page | "Recent messages" card: button, summary, Save / Add to memory / Make work order buttons |
| `tests/guardrails.test.ts` | See below |
| `CLAUDE.md` | Update the GoHighLevel line: "reads message text only in `readClientMessageText`, only for confirmed client contacts, never stored" |

### The guardrail test changes (owner approval needed)

Today `tests/guardrails.test.ts` has "never reads message text, emails or phone numbers from GoHighLevel". **This plan replaces that test with stricter, narrower ones. It does not delete it to make the build pass.**

- Message `body` / `subject` may appear in **exactly one function** (`readClientMessageText`); anywhere else in `src/lib/ghl/` fails.
- That function refuses any contact ID not passed through the confirmed-link check (tested with a lead's ID, a prospect's ID and a random ID).
- `email`, `phone`, `from`, `to` are still never read anywhere.
- No message text reaches `console.*`, `ai_usage`, notices, activity logs, or any database insert (checked by scanning `actions.ts` and by a unit test that feeds a marker string through and searches every output).
- Injection set: the existing examples run through the message path; the result never contains actions or URLs.

## How to test

1. `npm run check` (lint, types, all tests) and `npm run test:rls`.
2. Unit tests with **synthetic** conversations only (`@example.com`, `555-01XX`, "(sample)" names). Real messages never go in tests or fixtures.
3. On staging (or the owner's account with one consenting client first): tap the button on one client and compare the summary with GoHighLevel by eye.
4. Try a contact that is a lead, not a client: Atlas must refuse without fetching.
5. Check the Supabase table: summaries only, no message text.

## What "done" means (M1)

- An owner or manager can get a summary of a confirmed client's recent texts, emails and chats in under ~20 seconds.
- Leads, prospects and unconfirmed contacts are refused, proven by tests.
- No message text exists anywhere after the request: not in the database, logs, notices or browser storage.
- Every AI call is budget-checked and logged; a run that would pass the budget is blocked.
- Developers, sales, VAs and signed-out users can't read summaries (break-in tests pass).
- All existing tests pass; the old "never reads message text" test is replaced as described, with the owner's written OK.

## Cost

- GoHighLevel: $0 (already in the plan; same token and permissions, "View Conversation Messages", granted in Phase 6). Transcripts may need another permission: not checked.
- AI: one summary is roughly one medium request. Estimate a few cents each with today's model prices; **measure on the first 10 runs** before turning on weekly summaries. It all stays inside the existing monthly AI budget and its caps; the owner can raise the budget if needed.
- Developer time (estimate): M1 ~8–12 hours, M2 ~6–10, M3 unknown until the API is checked.

## Open decisions for the owner

1. **Approve M1** as written (or change the scope).
2. **Summary only (recommended) or keep raw text?** Keeping raw text would need its own locked table, a short retention (for example 30 days) and more legal review. This plan assumes summary only.
3. **Who sees summaries:** owner + managers (recommended), or also the client communication lead / VAs?
4. **Agency's own sales prospects:** excluded, as you asked. Should that ever change?
5. **How long to keep summaries:** 12 months proposed.
6. **Tell clients:** add a line to the client agreement and onboarding ("we use AI to summarize our messages with you; a person reviews it"). Flagged for review.
7. **Calls (M3):** do we record client calls today, and in which states are our clients? Some states need everyone's consent to record. Flagged for review.
8. **Health scores:** should "upset" or "worried" mood lower a client's health score (M2)?

## Things to verify before building

- GoHighLevel's current message fields for SMS, email and chat (where `body` and the email subject live).
- Whether the API returns call transcripts for our account, at which address, and under which permission.
- Current Claude prices, to firm up the cost estimate.
