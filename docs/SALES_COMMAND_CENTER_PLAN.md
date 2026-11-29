> Migration note (2026-11-28): the pipeline board's database change is now `0042_sales_pipeline.sql` (renamed from 0038, which is the Work hub). It was already run under its old name; don't run it again.

# Plan: Sales as the daily command center (pipeline, rep cards, visits, leaderboard, follow-ups, MRR)

Status: **approved 2026-11-25. Piece 1 (pipeline board) built** on branch `sales-command-center`, not merged; `0038` not run yet. Pieces 2–7 wait for their own go-ahead. It builds on Scout (`docs/SCOUT_PLAN.md`, `0024`), the Sales simplify work (`docs/SALES_SIMPLIFY_PLAN.md`), and the leaderboard (`0026`). It's built on branch `sales-command-center` (its own worktree) and merged into `main` one approved piece at a time.

## Owner's decisions (2026-11-25)
- **No phone numbers in Atlas** (unchanged). The CSV `phone` column is read and thrown away; the rep card says "Call from Google Maps".
- **Money view:** the owner sees everyone's commission and new MRR. Each rep sees only their own. Managers see activity (visits, talks, audits, wins), not commission.
- **"Won" comes from Atlas:** a rep or the owner marks a prospect Won with its offers. The **owner confirms** it, and only then does it count for MRR and commission. Labeled "deals marked won in Atlas, not payments".
- **Offers** (one constant list, `SALES_OFFERS` in `src/lib/offers.ts`):

  | Offer | Price | Color |
  |---|---|---|
  | Website | $97/mo | teal |
  | SEO | $297/mo | purple |
  | Google Ads | $1,500/mo | amber |

## What changes from the brief, and why (Atlas's fixed rules)
| Brief | In Atlas | Why |
|---|---|---|
| "Store locally and sync to GoHighLevel later" | Stages live in Atlas only. Reps add the business to GoHighLevel by hand when it's real, using a copy button. | GoHighLevel is read-only forever. |
| "Drag to change stage" | Drag on computers, plus a **"Move to…"** button on every card (phones). Only Scout prospects move; GoHighLevel leads keep their own read-only stages. | Same; and dragging is unreliable on phones. |
| "Draft Dom approves before it goes out" | Drafts are **copy-only**. The owner (or rep) copies the text into GoHighLevel or a phone. "Mark as followed up" logs it. | Atlas never sends anything. |
| Owner's name in screens | Screens say "the owner". "[Rep name]" is filled from whoever is signed in. | No real names in code or docs. |
| Phone in facts row and CSV | Not stored (owner's decision above). | Privacy + calling rules. |
| Demo data behind a dev flag | Fictional "(sample)" prospects only when no database is connected (the existing `showsSamples()` switch). Never next to real data. | Existing rule. |

## Pieces (built and approved one at a time, in this order)

### 1. Pipeline board (Sales page) — migration `0038`
- **Columns:**

  | Column | What it means in Scout |
  |---|---|
  | Scouted | new and not given out |
  | Given out | new and given to a rep |
  | Visited/Called | |
  | Talked to owner | **new stage** |
  | Interested | |
  | Wants audit | |
  | Proposal sent | **new stage** |
  | Won | |
  | Lost | includes "not interested", with its try-again date |

  "Do not contact" leaves the board for good.
- **Card:** business, city, offer badge(s), assigned rep (owner sees names; managers see "a rep" because they can't read the team list), monthly value (from the offers; the owner can override), next follow-up date.
- **Moving cards:** drag on computers, **Move to…** on every card.
  - **Who:** owner and managers move any card; a rep moves only their own.
  - **Won:** needs at least one offer. A rep's "Won" waits for the owner to confirm.
- **Filters:** rep, county, offer. The rep filter is the owner's; reps always see their own cards plus the unclaimed pool.
- **"Set up Sales" link:** the board uses the same sales setup (daily targets, GoHighLevel user links). GoHighLevel pipelines are unchanged and stay read-only.
- **Rules:** `src/lib/pipeline.ts` (pure, tested). It covers which moves are allowed, what each visit outcome does to the stage (never moves a card backwards by itself), and the board's columns and counts.

### 2. Rep cards + CSV import (Scout) — migration `0039`
- **The prospect page becomes a one-page rep card:**
  - **Header:** name, category, city, colored offer badges.
  - **Facts row:** address, "Call from Google Maps", website status, rating/reviews. **\*** marks anything without a dated source (CSV values without `rating_source`).
  - **The gap:** 2–3 bullets from Scout's signals, or from the CSV `gap` column.
  - **Say this:** an opener with [Rep name], **3 discovery questions**, an **"If they say…"** objection/answer table, a **one-line close**, and a small **Heads up** line. For example: "Signals are public estimates, not their account. Don't promise 'or you don't pay' unless Guarantee eligible."
  - The script is written from **templates per offer and per gap** (free, same every time, editable in code). It is not AI.
- **Buttons:**
  - **Give out:** assign to a rep and put it on *today's* route.
  - **Print/PDF:** a clean print layout; use the browser's "Save as PDF".
  - **Open in Maps.**
- **CSV import** (owner and managers):
  - **Columns:** county, name, category, address, city, phone (ignored), website, rating, reviews, rating_source, gap, offer_primary, offer_secondary, talking_point, priority, notes.
  - **Strict check:** 1 MB / 500 rows at most; unknown offers refused; emails and phones in text fields refused.
  - **Skips** clients, GoHighLevel leads and do-not-contact businesses, exactly like Scout runs (the database does it).
  - **Preview before saving:** "42 new, 3 already known, 2 refused".
  - **Cost:** $0, no data provider.
- **Database:** `rating_source`, `priority`, `notes`, `gap`, `talking_point`, `county`, `route_on` (the day it's on someone's route), `source` (scout / csv).

### 3. Visit log, one tap (mobile-first) — inside `0038`
- **Outcomes:** Not in · Talked to owner · Interested · Wants audit · Not interested · Do not contact, plus an optional note.
  - "Talked to staff" and "No soliciting" become small secondary buttons (No soliciting = do not contact).
  - Each outcome moves the stage forward (never back) and updates "How it's going" and the leaderboard automatically.
- **Wants audit** opens **New SEO audit** filled in with the business name, website (domain), town and kind of business. It reuses Scout's data where possible (audit builder prefill from a prospect).
- **Do not contact:** unchanged, permanent, skipped by every future run and CSV import.

### 4. Rep leaderboard + commission tracker — migration `0040`
- **Per rep, today and this month:** visits, talks, audits, wins, new MRR, against their daily target (the existing Sales setup target).
- **Commission owed:** confirmed wins × a **rate per offer** the owner sets. *(Question 1 below: percent of the first month, or a flat dollar amount per sale?)*
  - **Who sees it:** the owner sees everyone; a rep sees only their own (enforced by the database).
  - Labeled "estimate from deals marked won in Atlas, not payroll".
- **The existing won-$ leaderboard** (from GoHighLevel) stays as it is; this adds the activity side.

### 5. Follow-up queue — no database change
- **Which leads:** at Talked to owner / Interested / Proposal sent with **no activity in 3 days** (`FOLLOW_UP_DAYS`, changeable), sorted by due date.
- **Draft text and email:** each gets one, from templates (stage + offer + gap, signed "[Rep name]"), with a **Copy** button. **Nothing is sent by Atlas.** "Mark as followed up" logs the activity.
- *(Later, optional: AI-written drafts from the existing AI budget, still copy-only.)*

### 6. MRR strip (top of Sales) — inside `0040`
- **The numbers:** new MRR confirmed this month, split Website / SEO / Ads, the change vs last month, and a **goal progress bar** (the owner sets the monthly goal).
- **Who sees what:** the owner sees the agency total; reps see their own.
- **Header "today at a glance":** visits, talks, audits booked, MRR won today.

### 7. Guarantee qualifier — inside `0038`
- **On each deal:** three checkboxes (3+ years in business · $10k+/mo revenue · 2+ services for 9 months).
- **"Guarantee eligible"** shows only when all three are ticked. Otherwise a warning appears: "Don't promise 'or you don't pay'."
- **Database:** stored as three yes/no columns, set by the owner, managers or the assigned rep.

### Design polish (Sales and Scout only)
- **Look:** dark theme kept; the current purple is the accent; offer colors as above.
- **Spacing and type:** consistent card radius, subtle borders, an 8 px spacing grid, big numbers with small labels.
- **States:** empty states that say what to do next ("No prospects yet — import a CSV or start a run"), loading skeletons (`loading.tsx`), hover states.
- **Phones:** phone-first layouts; drag only on computers.

## Database changes (each run by you in the Supabase SQL Editor, after the piece is approved)
- **`0038` pipeline:**
  - `scout_prospects` gains:
    - stages `talked` and `proposal`;
    - `offers` (website/seo/ads), `monthly_usd` (price from the offers, owner override);
    - `next_follow_up`;
    - three guarantee checks;
    - `won_confirmed_at` / `_by` (owner only).
  - **A rep may move only their own prospect**, never to "confirmed won", and never change business facts.
  - **New add-only `scout_stage_moves` log:** who, from, to, when; used for "last activity", counts and the leaderboard.
  - Break-in tests.
- **`0039` rep cards + CSV:** the columns in piece 2, and CSV rows added through the same skip and contact-detail checks. Break-in tests.
- **`0040` money:**
  - `sales_offer_rates` (owner): commission rate per offer;
  - `sales_goals` (owner): monthly new-MRR goal;
  - a view that gives each rep **only their own** commission and MRR, and the owner everyone's.
  - Managers get activity counts only.
  - Break-in tests.

## Risks (for review)
- **Pay numbers in the app:** commission is visible only to the owner and that rep (database rule, tested). It's still an *estimate*, not payroll.
- **Two places for "won":** Atlas-confirmed wins (for MRR and commission) and GoHighLevel won deals (the existing leaderboard) can differ until GoHighLevel matching is built. Both are labeled with their source.
- **Scripts and claims:** the template text never promises results. "Guarantee eligible" gates the "or you don't pay" line. Reps are told signals are estimates.
- **CSV data is unverified:** marked with **\***, checked strictly, contact details refused.
- **Bigger Sales page:** the board needs to stay fast on phones. It shows the first 50 per column with "Show more".

## Tests ("done" means, per piece)
- **Pure rules:**
  - stage moves allowed / refused per role;
  - outcome → stage (never backwards);
  - Won needs an offer and owner confirmation;
  - commission math (rates per offer, confirmed only, this month vs last);
  - MRR split and change;
  - follow-up queue (days, sorting);
  - CSV parser (columns, refusals, size);
  - rep card builder (gap bullets, [Rep name], guarantee line).
- **Guardrails:** nothing sends (no `fetch`, no GoHighLevel import, drafts copy-only); every action starts with `notWhilePreviewing()`.
- **Database break-in tests (each migration):**
  - a rep can't move or see another rep's card, or confirm a win;
  - a rep reads only their own commission; managers read none;
  - developers see nothing.
- `npm run check` and `npm run test:rls` pass; checked on a phone and a computer.

## Cost
$0 in services. No new packages: drag uses the browser's built-in drag and drop, CSV is parsed by a small tested function, and Print/PDF is the browser's print.

## Rough timing
About 4–5 working days in all; each piece is checked by you before the next.

## Questions for the owner
1. **Commission:** a percent of the first month's fee per offer (e.g. 50% of the first month), or a flat dollar amount per sale per offer?
2. **New MRR goal** for this month (for the progress bar)?
3. **Follow-up gap:** 3 days with no activity before a lead shows in the queue?
