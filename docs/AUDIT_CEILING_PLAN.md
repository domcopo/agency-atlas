# Plan: audits that show the ceiling (Phase D5, "widen everything")

Status: **D5a + D5b built 2026-11-28 (owner approved; branch `audit-ceiling`).** D5c and D5d not started (each needs a yes). Builds on `docs/AUDIT_DEPTH_PLAN.md` (D1 built) and `docs/AUDIT_RUN_PLAN.md` (Phases A and B). The owner compared Atlas's Mahoning audit with two audits made in their Claude Project (real prospects; read for structure only, nothing from them goes into code, tests or docs) and asked to **show the ceiling, not the floor, and widen everything**. No Semrush API (it needs a separate ~$200/month subscription); DataForSEO only, plus the optional Claude-Project route via Attach results.

## Why Atlas's numbers are smaller today

| The Project audits | Atlas today | Effect |
|---|---|---|
| 180–310 search variants per audit (every phrasing × every town, county, region, "state" and situation terms) | A few dozen: each service × each place, plus a few "near me"/plain/situation terms | Far fewer searches counted |
| Volumes from a **US database** (Semrush): a search naming a town counts everyone in the US who types it. This is a ceiling, as the Project's own notes say | Google Ads volumes for people **located in** the area, and plain searches scaled down by population share (0.52% for Youngstown) | Atlas shows the floor |
| Market can be the **whole state** when that's where the money searches are (e.g. statewide "we buy houses <state>" terms) | Home town + radius (45 mi for Mahoning) | Statewide terms barely count |
| Competitors = the operators **winning organic searches** across the whole universe (local cash buyers, statewide players), nationals tracked separately | Mostly Maps businesses near the home town, which often have 0 organic visits | Leaderboard of zeros |
| Competitor visits modeled from each site's rankings across the universe (volume × position click share) | Same model, but on the small search list | Tiny visits and revenue |

## What changes (four steps, each shipped and checked before the next)

### D5a · Demand ceiling and market scope (the biggest visible change)
- **Wider search list:** phrase families per niche (home buyers: we buy houses, sell my house fast, cash home buyers, cash for homes, sell house for cash, companies that buy houses, sell house as is, …; services: the rep's services plus DataForSEO suggestions) × every town, county, the state name and abbreviation, plus "near me", no-place and seller-situation terms. Duplicates and near-duplicates (one volume figure per cluster) removed; informational searches dropped.
- **Ceiling volumes:** US-database volume for every phrase (DataForSEO, location = US, like Semrush's US database). Searches naming a place count in full; no population scaling for the headline.
- **Headline = the ceiling**, labeled plainly ("searches / month incl. variants, US database: a ceiling"). The located-in-area Google Ads count stays on the page as a small **cross-check** line, as the Project audits do. Both are true numbers; nothing is invented.
- **Market scope per audit:** "local radius" (today) or **"whole state"**. Statewide audits group demand by region and county, like the Project audits.
- Demand-by-town table and bars grow to match (top towns + "N more").

### D5b · Competitors that actually win searches
- Find competitors by who ranks across the wide search list (DataForSEO Labs "SERP competitors", one new read-only lookup), not just the Maps pack. Up to 5 **local operators**; nationals and directories listed separately; Maps-pack businesses kept in their own "map pack and reviews" panel.
- Rankings for each competitor (already allowed) filtered to the universe → modeled visits ("positioned for", top 3 / top 10), gross per month and per year through the niche funnel, **who-ranks-where by market** (statewide terms + the biggest towns/counties), and **"what they built"** (their ranking page addresses).
- Google Ads equivalent = the universe at its own CPCs.

### D5c · Deeper site check
- Business homepage plus its top few pages: what the title and H1 target, towns named or missing, pages that compete with each other, leftover template text. Facts only; Claude writes the "five fixes" from them (still never its own numbers).

### D5d · Links and authority (needs a vendor decision)
- DataForSEO Backlinks is a separate monthly subscription (price to confirm before asking). Adds authority, real vs scraper links, and the link-gap table. Until then those cells say "not checked".

## Cost
- Each run moves from about **$0.85 to roughly $2–3** of DataForSEO (more suggestions, one bulk volume lookup for the whole list, rankings for ~7 sites, competitor discovery). Exact figure confirmed on the first test run; the estimate is shown before every run and the database caps still stop overruns.
- At $35/week that's about 12 audits a week. The owner may want to raise the weekly cap once the cost is known.

## What stays the same (guardrails)
- DataForSEO stays read-only, one module, allowlisted paths (one new path, pinned by a guardrail test).
- Every figure keeps its source and date; "not found" is never guessed; the ceiling is always labeled as a ceiling.
- No real client or prospect data in code, tests or docs. Tests use synthetic businesses.

## How it will be tested
- Pure functions (phrase families, dedupe, ceiling totals, scope, competitor split, click model) with synthetic data.
- Guardrail tests for the new lookup.
- Live: re-run Mahoning (local and statewide), then run one prospect the owner also ran in the Project and compare side by side. Expect the same order of magnitude, not identical numbers (Semrush and Google Ads count differently).

## Done means
- Mahoning's headline demand is the labeled ceiling with the floor as a cross-check; the leaderboard shows the operators actually winning searches, with modeled visits and dollars; who-ranks-where and "what they built" are filled; all 8 pages fit; all checks pass.

## Questions for the owner
1. Headline = ceiling, with the located-in-area count kept as a small cross-check line: OK? (Recommended: it keeps the audit defensible if a prospect checks.)
2. Mahoning: keep the 45-mile local market, or audit the **whole of Ohio**?
3. Links (D5d): price DataForSEO Backlinks now, or later?
4. Start with D5a + D5b together (recommended: they're what makes the numbers bigger), then D5c?

## Owner answers (2026-11-28)
- Headline = the ceiling; the floor stays as one small line ("from people located here only").
- Radius: keep 45 miles by default; the audit builder already lets the rep pick 10–100 miles.
- Backlinks (D5d): explained; to be priced after D5a/D5b.

## Finding during the build: most of the gap is Semrush's own estimates
A side-by-side check of the same Youngstown searches (2026-11-28): Google (via DataForSEO) vs
Semrush US: "we buy houses ohio" 90 vs 320, "sell my house fast ohio" 30 vs 390, "we buy houses
youngstown ohio" 20 vs 70, "we buy houses akron" 40 vs 140. Semrush reports roughly 3–13× Google's
own count. So the DataForSEO ceiling makes Atlas's numbers bigger, but only Semrush volumes
(the ~$200/month API, or the Claude Project route via Attach results) would match the Project
audits. The code keeps one volume function so a Semrush source can be added later.

## As built (D5a + D5b)
- `depth.ts`: `HOME_BUYER_PHRASES` / `phraseFamilies` (12 seller phrasings); `buildUniverse` adds
  every phrasing × own towns (with and without the state), × the state, × "near me", then
  suggestions, then nearby towns; cap 1,000; "… town" and "… town state" both kept (Google
  counts them apart).
- `run.ts`: lookup `volume:ceiling` (US counts for the whole list). `searches()` = the larger
  of the state and US count; equal figures in one town group count once; `stateSearches`
  (searches naming only the state), `floorSearches` (located-here counts), `volumeBasis:
  "ceiling"`. Keyword tables leave out searches with no count (money searches stay).
- D5b: lookup `winners` (DataForSEO Labs SERP competitors, new allowlisted read-only path) on the
  200 most searched place-named searches; `searchWinners` (no directories, nationals in
  `RUN_RULES.nationals`, far-away towns, the business, or page 3+; most visits first, 3 at most)
  then `mergeCompetitors` fills to 5 from Google Maps rivals.
- Pages: page 1 card "Searches / month in this market" with the floor line; page 2 adds a
  statewide row and the ceiling note. AI notes get the basis and the floor.
- Cost: about +$0.15 per run (one more volume lookup, one winners lookup); confirmed on the live run.
- Same-name towns (2026-11-29, after the first live run): "we buy houses in greenville" counted
  50 US-wide, mostly Greenville SC, and picked a Greenville SC buyer as a competitor. Now a town
  whose name is also a place beyond the radius (`sharedTownNames`, places list) gets only the
  state's count unless the search names the state, and those searches don't go into the
  competitor search list. `ceilingCount` also keeps the state count when the US count is over 5x
  it. Slides: Semrush columns only when Semrush gave a figure; website names shortened in table
  headings; page 2 shows 8 demand rows and 8 money rows.
- Live Mahoning run (2026-11-28): 420 → 1,060 searches/month (floor 500), modeled revenue
  $6,900 → $13,400, run cost $1.03.
- Live Mahoning run after the same-name fix (2026-11-29): 740 searches/month (floor 500; nearby
  towns 380 → 60 once Greenville-type searches lost their US counts), ≈73 potential visits,
  $11,000/mo modeled; competitors ohiocashbuyers.com, Beth Buys Homes, asapcashoffer.com,
  realestatepromo.com, Hometown Fixer Upper; all 8 slides fit; $1.03.
