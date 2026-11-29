> Status note (2026-11-28): this is a plan only, not built or approved. The migration number in it (0036) is out of date: 0036 is role guides. Next free number: 0043 (confirm before claiming).

# Plan: Email & Lead Generator (a small section in Sales)

Status: **PLAN ONLY, 2026-11-25. Nothing built. Waiting for the owner's answers and approval (CLAUDE.md rule 8).**

**Migration number:** this plan was requested with "`0028` is the next free one", but that number is taken. `0028` is client journey, and `0029`–`0035` already exist. `0035` (audit runs) is written but not run yet. **The next free number today is `0036`.** This plan uses `0036_lead_generator.sql`, to be confirmed when building starts, because other sessions may take numbers first.

Not legal advice. Every "flagged for review" item below needs a human decision, ideally with someone who knows marketing law.

---

## What the owner asked for (long-term, slow on purpose)
A small **"Email & Lead Generator"** section on the Sales page. Reps open it when they want the bigger view; it never takes over the page. Over time it should:
1. **Find good potential clients.**
2. **Use AI to help "skip trace" them**, meaning find who to contact.
3. **Test sending emails and audits** to some of them.
4. **Track response rates.**

## The short version
- **Steps 1 and 4 fit Atlas well.** Scout already does step 1. Step 4 is new: a simple log of "we reached out" and "they replied", plus response-rate math.
- **Step 3 fits if a person sends.** Atlas writes **drafts to copy**. A person sends them from a tool the agency already uses (Gmail/Outlook, GoHighLevel, or a cold-email tool). Atlas then records that it happened. **Atlas never sends** (rule 5).
- **Step 2 is where the risk is.** "Skip tracing" normally means buying personal data about individuals: home addresses, cell phones, personal emails. This plan recommends **not** doing that. It proposes **business-level contact routes** instead: the business's own contact page, general inbox, booking form, the front desk on a walk-in. If a person's contact details are ever needed, they live in **GoHighLevel**, added by the rep by hand, as today. They never live in Atlas.

---

## How it builds on what exists (no duplicates)

| Already built | What the Lead Generator reuses |
|---|---|
| **Scout** (`docs/SCOUT_PLAN.md`, `src/lib/scout.ts`, `scout-intake.ts`, `scout-prompt.ts`, `0024`) | The prospect list *is* the lead list. There's no second list of businesses. Scores, reasons, own-list + shared pool, claim rules, `scout_visits` outcomes, and **`scout_do_not_contact` (permanent)** all stay as they are. |
| **Scout's privacy guard** (`private.scout_clean`, `parseScoutResults`) | Same guard on every new text column: no emails, no phone numbers. New tables point at `scout_prospects` by id, so nothing about people is copied. |
| **Audit builder + Run audit** (`docs/AUDIT_BUILDER_PLAN.md`, `docs/AUDIT_RUN_PLAN.md`, `0023`, `0035`) | "Send an audit" means building one with the existing builder (the **Quick look** preset is a natural teaser), then saving the PDF. The existing spending caps (per audit / per week / per month) still apply. The Lead Generator only records that the audit went out with a message. |
| **Leaderboard** (`0026`) and **Sales follow-ups** | A reply that books a meeting becomes an ordinary follow-up. The leaderboard isn't changed in early phases. |
| **AI helper** (`src/lib/ai/client.ts`, budget, name codes) | Copy-only email drafts later (phase L2). No tools, business name swapped for a code, logged to `ai_usage`, inside the existing monthly budget. |
| **GoHighLevel copy** (read-only) | Already used by Scout to leave out existing leads. Nothing new is read from GoHighLevel, and **nothing is ever written to it.** |

---

## The rule conflicts, faced head-on

### 1. "Test sending emails" vs. rule 5 (the app never sends)
**Atlas will not send email, ever.** Rule 5 stays. Atlas also won't connect to a mailbox or cold-email tool in a way that could send. The options for *who* sends:

| Option | How it works | Tracking | Cost | Recommendation |
|---|---|---|---|---|
| **A. Rep's own work mailbox, by hand** | Copy the draft from Atlas, paste into Gmail/Outlook, send. Tap "Logged" in Atlas. | Rep taps the reply outcome in Atlas when an answer comes in. | $0 | **Start here.** Slow and personal, which suits the owner's "slow, long-term" plan and is the least risky way to start. |
| **B. GoHighLevel's email** | Rep adds the business in GoHighLevel as usual (by hand) and sends from there. | GoHighLevel shows opens/replies. **Atlas does not read message bodies or conversations** (existing rule), so reply outcomes are still tapped in Atlas. | Already paid for (GoHighLevel plan; email sending may have per-message fees there) | Good if the team already lives in GoHighLevel. |
| **C. A cold-email tool** (Instantly, Smartlead, Lemlist and similar) | Separate tool with its own sending domain and warm-up. | Opens/replies tracked there. Atlas gets **summary numbers only**, typed in or uploaded as a counts-only file (phase L3). | Roughly **$30–$100/month** plus a separate domain and mailbox (see Costs). Prices change, so **check before buying.** | Only if volume grows past what reps can send by hand. Needs its own approval. |

"Atlas never sends" also means: no "send" button, no mail-merge, no scheduled sends, no auto-follow-ups. Drafts have **no recipient field**.

### 2. Skip tracing vs. Scout refusing phones, emails and people's names
Scout refuses contact details on purpose: in the database (`private.scout_clean`), in the results checker (`parseScoutResults`), and in the plan (no owner names). **This plan keeps that.** Instead of skip tracing people, it uses **business-level contact routes**:

| Route | Stored in Atlas? | Why |
|---|---|---|
| The business's **website contact page** (a link on their own site) | Yes: the link, plus when it was checked | It's the front door the business published for this purpose. |
| "Has a general inbox" (info@, office@, hello@ on their own site) | **Only yes/no, not the address.** The rep reads the address off the site when sending. | Keeps Atlas free of email addresses, so `scout_clean` stays unchanged. |
| Online booking / quote form | Yes: link | Same as the contact page. |
| Business Facebook page / Google Business Profile | Yes: link | Public business pages. |
| **Walk-in / front desk** | Already in Scout | The best "skip trace" for local businesses is still asking at the counter who decides on marketing. |
| The owner's **name**, **personal or direct email**, **cell phone** | **No, never in Atlas** | Personal data about an individual. If a rep learns it (for example the owner hands over a card), it goes into **GoHighLevel**, where contacts already live. |

**What "AI helps skip trace" can safely mean here:**
- AI suggests **which role to ask for** ("the owner or office manager", based on business type and size), and **which route to try first**, using the Scout facts. No names.
- A **copy-only Claude Code prompt** (like Scout's) that, for a list of prospect *websites*, finds the contact page link and answers "general inbox: yes/no". Results pass a strict checker that **refuses any email address, phone number or person's name**, like `parseScoutResults`.
- **Not** guessing emails (firstname@domain), and **not** buying or looking up people in data-broker databases. Guessed addresses bounce, hurt the sending domain's reputation, and are personal data.

If the owner still wants person-level skip tracing later, that's **phase L4, a separate plan with its own legal review**. See "Paid data services" for why this plan advises against it.

### 3. Privacy and compliance, flagged for human review
- **CAN-SPAM (US federal law) applies to business-to-business cold email too.** Every commercial email must:
  - have honest "From" and subject lines;
  - say it's an ad or offer (it can be worded naturally);
  - include the agency's **physical mailing address**;
  - include a **clear way to opt out**;
  - have opt-outs **honored within 10 business days, and never re-mailed**.

  Fines run **over $50,000 per email**. The agency is also responsible for anything a vendor sends for it.

  *How the plan supports this:* every draft template gets a required footer (address + "reply STOP / 'no thanks' and we won't email again"). An "Unsubscribed" reply outcome puts the business on **`scout_do_not_contact` automatically and permanently**.
- **Gmail and Yahoo sender rules** (not law, but they decide whether mail arrives): a properly set-up sending domain (SPF, DKIM, DMARC), a low spam-complaint rate (under 0.3%), and one-click unsubscribe for bulk senders. Sending a few personal emails a day from a normal mailbox is fine. A cold-email tool at volume needs all of it.
- **State privacy laws:** Ohio has no broad consumer privacy law today (proposals exist). Some states do, and **California's covers business contact data too**. If prospects outside Ohio are ever added, or a data vendor is used, **review needed**. **Sole proprietors:** a one-person business's "business" email is often effectively personal data, so treat it carefully even when it's public.
- **Data-broker terms of service:** most contact-data and skip-trace vendors limit what their data may be used for. Some forbid cold email, and many forbid putting their data into another system. Consumer skip-trace data (built for debt collection and real estate) can fall under stricter laws such as FCRA, GLBA and DPPA. **Not used in this plan. Review needed before any purchase.**
- **Do-not-contact:** one permanent list for everything: walk-ins, calls, emails. That's the existing `scout_do_not_contact`, which nobody can delete from. A business that opts out in a sending tool must also be marked in Atlas. The rep taps "Unsubscribed", and the weekly checklist reminds them to compare.
- **Calls and texts:** the Scout plan's notes stand (hand-dial only, never text first, mobile numbers have stricter rules). The Lead Generator adds no calling or texting.
- **Retention:** outreach logs on prospects that go nowhere are archived with the prospect (Scout: 12 months untouched). Do-not-contact entries are kept forever, which is the point.

---

## Phases

### L0: The collapsible section (no new data, no contact details, no migration)
**What reps see:** on the Sales page, under the Scout card, a closed fold (the existing `Fold` component, plain HTML, closed by default):

> **EMAIL & LEAD GENERATOR** · *5 good fits to try next · 2 audits ready* ⌄

Opened, it shows:
1. **"Best to try next"**: up to 5 of *my* Scout prospects (salesperson: own list; owner/managers: everyone's), highest score first. Leaves out do-not-contact, skipped, already in GoHighLevel, and anything touched in the last 14 days. Each row links to the prospect page. Read from existing Scout data only.
2. **A small funnel from data we already have:** scouted → visited/called → interested → audit made → in GoHighLevel → won. Same numbers as Scout's results, shown compactly, with source labels.
3. **"Starter emails" (copy-only):** 3 fixed, hand-written templates in code, with blanks like `[Business]`, `[the one thing Scout found]`, and the required CAN-SPAM footer. No recipient field, no send button. A "Copy" button and a reminder line: *"Send from your own mailbox. Atlas never sends."*
4. **"How we reach out" checklist:** business routes only, honor opt-outs, our address in every email, log it so we can measure.
5. **"Open the bigger view →"** goes to `/sales/lead-gen`: the same pieces at full width (two columns from 1024 px), for reps who want more room.

**Who sees it:** owner, managers, sales (the people who already see Sales). Developers and VAs don't see Sales, so nothing changes for them. The page itself returns `RoleNotice` for other roles.
**Files:** new `src/components/sales/LeadGenSection.tsx`; new `src/lib/lead-gen.ts` (pure: `bestToTry`, `leadFunnel`, `fillTemplate`, `LEADGEN_RULES`, tested); new `src/app/(app)/sales/lead-gen/page.tsx`; reads through existing `data-source.ts` Scout getters; `sales/page.tsx` adds one line in each of the three places `ScoutCard` appears.
**Not touched:** database, `actions.ts`, AI, GoHighLevel, network code.
**Done means:** the fold is closed by default and doesn't push the leads list down; it works on phone and desktop; salespeople see only their own prospects (the database already enforces this); `npm run check` passes.

### L1: Outreach log, experiments, response rates (migration `0036`)
- **Log a touch** on a prospect: channel (*email from own mailbox · GoHighLevel email · contact form · walk-in · call · mailed letter*), which template/variant, and whether an audit PDF went with it.
  - **No addresses are stored**, only "sent by email via own mailbox". The database stamps who and when.
- **Log a reply** on a touch: *positive · not now · no thanks · bounced · unsubscribed · meeting booked · audit requested*.
  - **Unsubscribed** and **no thanks + don't contact** go to do-not-contact automatically.
  - **Meeting booked** offers the existing "+ Add a follow-up".
- **Experiments** (owner/managers): "Test: Ads angle vs SEO angle, Nov–Dec", up to 3 variants (each a template), and which reps take part.
- **Response rates:** per variant, per rep, per channel, per kind of business, per Scout signal. The math is pure and tested.
  - With fewer than ~30 touches per variant it says **"too early to tell"** instead of a misleading percent.
- **Slow-on-purpose cap:** at most N email touches per rep per week (start at 20; owner can change). Enforced by the database, like Scout's spending caps.
- **Saved templates:** owner/managers write the shared ones; reps can save personal variants (to confirm). The footer is required (a database check: the body must contain the opt-out line placeholder).

### L2: Business contact routes + AI drafts + "send an audit"
- **Contact routes** per prospect (contact page link, booking link, Facebook/GBP link, "has general inbox: yes/no"), filled by:
  - the rep by hand; or
  - an extended **copy-only Claude Code prompt** run like Scout's. Results are checked strictly: links must be on the prospect's own website domain or known business-page hosts, and **any email, phone or person's name rejects the row**.
- **AI drafts (copy-only):** "Write a first email" from the prospect's Scout reasons and a chosen template, through `src/lib/ai/client.ts`.
  - Business name coded as `BUSINESS`, no tools, no addresses.
  - The output fills the template; a person edits and copies it.
  - New `ai_usage` feature `outreach_draft`. **The migration that rewrites `ai_usage_feature_check` must list every existing feature** (as of `0035`: `briefing`, `client_profile`, `work_orders`, `work_prompt`, `quick_add`, `ask_toad`, `care_suggestions`, `care_draft`, `audit_words`; re-check when building).
- **"Send an audit"** flow on a prospect: *Build audit (Quick look)* → existing builder/run, existing caps → *Save PDF* → *Draft email* → rep sends from their mailbox → *Log touch (with audit)*. Atlas never attaches or sends anything itself.

### L3 (optional, needs its own approval): numbers from a sending tool
- If the owner picks option C (cold-email tool), reps or the owner **upload a counts-only file** per experiment (sent / replied / bounced / unsubscribed per variant). A strict checker refuses any file containing email addresses or names.
- **Unsubscribes from the tool must be matched to prospects by hand** (or by website domain only) and put on do-not-contact.
- No connection to the tool's API. If ever wanted, that's a new plan: read-only, allowlisted, like GoHighLevel, and the tool's API keys can usually *send*, which conflicts with rule 5. **Not recommended.**

### L4 (decision gate, possibly never): person-level contacts / real skip tracing
Only if the owner decides business routes aren't enough. It would need, *before any code*:
- a written legal review (CAN-SPAM, state laws, vendor terms);
- a change to CLAUDE.md rules 3 and 5 and to the Scout privacy design, approved by the owner;
- a vendor chosen and its terms read.

**Recommended alternative:** keep people's contact details in **GoHighLevel**, where they already live, entered by hand. Atlas stays business-only.

---

## Data model ideas (`0036_lead_generator.sql`, L1–L2; number to confirm)
All tables: RLS on, minimum grants, a **restrictive `aal2` policy** (two-factor), `private.scout_clean` on every free-text column, and **break-in tests** in `supabase/tests/10_rls_break_in.sql`. App code keeps working before `0036` is run (the section shows L0 only, plus "Outreach log needs 0036").

| Table | Columns (sketch) | Who can do what |
|---|---|---|
| `outreach_templates` | id, name, channel, subject, body (with `{{footer}}` required), variant label, `shared` bool, created_by, archived_at | Read: owner/managers all; sales shared + their own. Write: owner/managers shared; sales own personal ones (if the owner agrees). No deletes (archive). |
| `outreach_experiments` | id, name, goal, starts_on, ends_on, variant template ids (≤ 3), rep ids, status | Owner/managers write; sales read the ones they're in. |
| `outreach_touches` (**add-only**) | id, prospect_id → `scout_prospects`, experiment_id, template_id, channel, sent_via, with_audit_id → `audits`, note (short, cleaned), by (DB-stamped), at (DB-stamped) | Insert: on prospects the user can see (sales: own only). No updates, no deletes. Weekly cap trigger. |
| `outreach_replies` (**add-only**) | id, touch_id, outcome, note, by, at | Insert on own touches. After-insert trigger: *unsubscribed* → `scout_do_not_contact` + prospect status `do_not_contact`. |
| `outreach_settings` | weekly email cap (team / per rep), "too early" threshold, footer address line | Owner only writes; leads read. |
| `prospect_routes` (L2) | prospect_id, kind (contact_page / booking / facebook / gbp / general_inbox_exists), url (nullable for the yes/no kind), checked_at, source | Same visibility as the prospect. No email or phone ever (check + `scout_clean`). |

**Break-in tests to add:**
- a salesperson can't log a touch or reply on another rep's prospect;
- a salesperson can't read another rep's touches, replies or personal templates;
- nobody can update or delete touches or replies;
- an unsubscribe puts the business on do-not-contact, and a later Scout run skips it;
- emails and phone numbers are refused in every text column, and a template without the footer is refused;
- the weekly cap refuses touch number N+1;
- developers and VAs see nothing;
- the "salesperson sees nothing else" whole-database test is extended, not weakened.

---

## Costs

| Item | Cost | Notes |
|---|---|---|
| L0, L1 | **$0** in services | Code and database only (already on Supabase Pro). |
| AI drafts (L2) | about **1–3 cents each** | Inside the existing AI monthly budget and caps. |
| Audits sent with emails | about **$0.50–$2 each** (DataForSEO) | Existing audit caps apply ($5/audit, $10/week/rep, $50/month team). A Quick look teaser is at the low end. |
| Contact-route prompt (L2) | ~$0 to a few dollars per batch | Runs in Claude Code like Scout; any paid lookups count against Scout's $25/month cap. |
| **Option A** sending (own mailbox) | **$0** | |
| Separate sending domain (recommended for B/C) | ~**$10–15/year** for the domain + ~**$7–14/month per mailbox** (Google Workspace / Microsoft 365) | Protects the agency's main domain if cold email causes spam complaints. |
| **Option C** cold-email tool | ~**$30–$100/month** | Check current prices; not needed to start. |
| Contact-data vendors (Hunter, Apollo, etc.) | free tiers to ~**$50–$100+/month** | **Not recommended** (terms and privacy, see above). |
| Consumer skip-trace services | typically **cents per record** | **Advised against.** Built for consumer/real-estate use, with legal risk. |

Prices are approximate as of late 2026 and change. Confirm on the vendor's site before buying anything.

---

## Risks, in plain English
1. **Legal risk from cold email.** CAN-SPAM fines are per email. Safeguards: required footer with our address and opt-out, automatic and permanent do-not-contact on unsubscribe, small volumes, a human sends every email. **Still worth a one-time check with someone who knows marketing law before the first batch.**
2. **Hurting the agency's email reputation.** If cold emails get marked as spam, the agency's *normal* emails to clients can start landing in spam. Safeguards: low weekly cap, personal emails, and a separate sending domain if volume grows.
3. **Collecting personal data by accident.** Reps may paste an owner's cell number or email into a note. Safeguard: the database refuses phone numbers and emails in every text field (as Scout does). It can't catch every name, so the screen reminds people.
4. **"AI skip tracing" sounds like more than it is.** The AI in Atlas can't browse or look anyone up (no tools, by design). It suggests roles and routes, and drafts words. Finding contact pages happens through a copy-only prompt with a strict checker, or by a person.
5. **Misleading response rates.** Ten emails with two replies looks like "20%" but means little. Safeguard: "too early to tell" under ~30 per variant, and raw counts always shown next to percentages.
6. **Scope creep toward a sending robot.** Any future "just let Atlas send it" request conflicts with rule 5 and should come back as its own decision, not a small change.
7. **Data vendors' terms.** Buying lists and putting them in Atlas could break the vendor's contract or state law. This plan avoids vendors.
8. **Do-not-contact drift between tools.** If opt-outs happen in Gmail or a cold-email tool, Atlas only knows when a rep logs it. Safeguard: an "Unsubscribed" button on every touch, and a weekly reminder to check.
9. **Salesperson data isolation.** New tables salespeople can write are a new attack surface. Safeguard: own-rows-only RLS and break-in tests, as with Scout.

---

## How it will be tested (when built)
- **L0:** pure tests for `bestToTry`, `leadFunnel` and `fillTemplate` (fictional prospects only); a guardrail test that the section has no send/mailto/network code; checked on phone and desktop width.
- **L1:** pure tests for response-rate math and "too early"; break-in tests listed above; `npm run check` and `npm run test:rls`.
- **L2:** checker tests with fictional websites (rows with emails, phones or names are refused); AI draft tests with recorded fictional answers (no real calls).

---

## Questions for the owner (plain English)
1. **How will the emails actually go out?** Atlas will never send them itself. Options:
   - (a) each rep from their normal work email, by hand: free, slow, personal *(recommended to start)*;
   - (b) from GoHighLevel;
   - (c) a separate cold-email tool, about $30–100/month;
   - (d) not sure yet.
2. **Is "business contact routes only" OK?** That means contact page, general inbox, booking form, walk-in, front desk. Atlas would never store people's names, personal emails or cell numbers. Those would go in GoHighLevel, by hand, as today. Or do you need person-level skip tracing? That would be a separate, later decision with a legal check.
3. **How many businesses should each rep email per week?** A starting cap of **20 per rep per week** is suggested. Slow, personal, and safe for the email reputation.
4. **"Sending audits": a short teaser or the full audit?** A short teaser is the "Quick look" preset, cheaper at about $0.50–1. The full audit costs about $1–2. Both count against the existing audit caps.
5. **Who writes the email templates?** Only owner/managers (shared), or can reps also save their own versions?
6. **Has anyone checked the cold-email rules for us?** That means our mailing address in every email, an opt-out line, and a separate sending domain if volume grows. It isn't needed for L0, but it is before the first real batch goes out under L1.

**Next step after your answers:** approve **L0** (the collapsible section, no database change, $0). L1 and `0036` get their own go-ahead.
