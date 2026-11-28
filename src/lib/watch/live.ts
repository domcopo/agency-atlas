// SEO Watcher stage F (docs/SEO_WATCHER_PLAN.md, "Next stages", approved 2026-11-28): rounds
// run inside Atlas, and how often each watched thing is checked. Pure, tested code only: it
// plans the lookups and turns DataForSEO's answers into the SAME results file the copy-prompt
// route produces, which then goes through the same checker (parseWatchResults) before
// anything is saved. The network call itself happens only in src/app/actions.ts through the
// approved read-only DataForSEO module; nothing here fetches, saves or talks to the AI.

import { DFS_PRICE, readSerp, readVolume, type Lookup } from "@/lib/audit/run";
import { stateName } from "@/lib/audit/geo";

/** Tunable numbers. Prices are DataForSEO worst cases (the real cost is saved afterwards). */
export const LIVE_RULES = {
  /** Results read per search (top 30, like the copy-prompt route). */
  depth: 30,
  checkUsd: DFS_PRICE["/v3/serp/google/organic/live/advanced"],
  volumeUsd: DFS_PRICE["/v3/keywords_data/google_ads/search_volume/live"],
  /** Lookups at once, and when a round stops starting new ones (the page allows 180 s). */
  concurrency: 8,
  deadlineMs: 120_000,
  /** Other websites kept per check (listed competitors first). */
  othersMax: 10,
  /** After a round for something was tried (even if it failed), wait this long before an automatic retry. */
  retryAfterHours: 20,
  /** Months of search history kept from one volume lookup. */
  volumeMonths: 12,
} as const;

/** How often something can be checked (days); null = only when someone taps Run. */
export const EVERY_DAYS = [7, 14, 30, 91] as const;
export type EveryDays = (typeof EVERY_DAYS)[number];

export const EVERY_LABEL: Record<EveryDays, string> = { 7: "Every week", 14: "Every 2 weeks", 30: "Every month", 91: "Every 3 months" };

export function asEveryDays(v: unknown): EveryDays | null {
  const n = typeof v === "string" ? Number(v) : v;
  return (EVERY_DAYS as readonly unknown[]).includes(n) ? (n as EveryDays) : null;
}

export function everyLabel(d: number | null): string {
  return d !== null && (EVERY_DAYS as readonly number[]).includes(d) ? EVERY_LABEL[d as EveryDays] : "Only when someone taps Run";
}

const dayMs = 86_400_000;
const dayNum = (d: string) => Date.parse(`${d}T00:00:00Z`) / dayMs;
const addDays = (d: string, n: number) => new Date((dayNum(d) + n) * dayMs).toISOString().slice(0, 10);

/** When the next check is due (YYYY-MM-DD); null = no schedule. Never checked = due today. */
export function nextCheckOn(everyDays: number | null, lastChecked: string | null, today: string): string | null {
  if (everyDays === null) return null;
  if (!lastChecked) return today;
  return addDays(lastChecked, everyDays);
}

export interface ScheduleItem {
  id: string;
  everyDays: number | null;
  /** Latest rank check date (YYYY-MM-DD), null = never. */
  lastChecked: string | null;
  /** When a round including it was last started inside Atlas (ISO time), null = never. */
  lastTriedAt: string | null;
  /** Keyword × city checks a round would make. */
  pairs: number;
}

/** Is it time for an automatic round? (Scheduled, has something to check, due, not just tried.) */
export function isDue(item: ScheduleItem, today: string, nowMs: number): boolean {
  const next = nextCheckOn(item.everyDays, item.lastChecked, today);
  if (next === null || item.pairs < 1 || next > today) return false;
  if (item.lastTriedAt && nowMs - Date.parse(item.lastTriedAt) < LIVE_RULES.retryAfterHours * 3_600_000) return false;
  return true;
}

/** The one round to start when someone opens Atlas: the most overdue (never checked first). */
export function pickDue(items: ScheduleItem[], today: string, nowMs: number): ScheduleItem | null {
  const due = items.filter((i) => isDue(i, today, nowMs));
  due.sort((a, b) => (a.lastChecked ?? "0000-00-00").localeCompare(b.lastChecked ?? "0000-00-00") || a.id.localeCompare(b.id));
  return due[0] ?? null;
}

// ---------------------------------------------------------------- planning the lookups

export interface LiveOwner {
  /** The watched client's id or the tracked target's id. */
  id: string;
  /** Its website; null for a market watch (no website, we only see who ranks). */
  domain: string | null;
  competitors: string[];
  keywords: { id: string; keyword: string }[];
  markets: { id: string; city: string; state: string }[];
}

/** DataForSEO's place name for a city: "Akron,Ohio,United States". */
export const liveLocation = (city: string, state: string) => `${city},${stateName(state)},United States`;

export interface LivePlan {
  lookups: Lookup[];
  pairs: number;
  /** Worst case, set aside under the monthly cap before the round starts. */
  estimateUsd: number;
}

export function planLiveRound(owner: LiveOwner, volumes: boolean): LivePlan {
  const lookups: Lookup[] = [];
  for (const m of owner.markets) {
    for (const k of owner.keywords) {
      lookups.push({
        id: `rank:${k.id}|${m.id}`,
        step: "Rankings",
        path: "/v3/serp/google/organic/live/advanced",
        task: { keyword: k.keyword, location_name: liveLocation(m.city, m.state), language_code: "en", depth: LIVE_RULES.depth },
      });
    }
  }
  const pairs = lookups.length;
  if (volumes && owner.keywords.length) {
    for (const m of owner.markets) {
      lookups.push({
        id: `vol:${m.id}`,
        step: "Search volumes",
        path: "/v3/keywords_data/google_ads/search_volume/live",
        task: { keywords: owner.keywords.map((k) => k.keyword), location_name: liveLocation(m.city, m.state), language_code: "en" },
      });
    }
  }
  const est = pairs * LIVE_RULES.checkUsd + (lookups.length - pairs) * LIVE_RULES.volumeUsd;
  // Rounded up to the cent (the small nudge keeps 0.24000000000000002 at $0.24).
  return { lookups, pairs, estimateUsd: pairs ? Math.max(0.01, Math.ceil(est * 100 - 1e-9) / 100) : 0 };
}

// ---------------------------------------------------------------- answers → results file

type Answer = Parameters<typeof readSerp>[0];

const sameSite = (d: string | null, own: string) => !!d && (d === own || d.endsWith(`.${own}`));

/** Month-by-month searches from one search-volume answer row (newest first, at most 12). */
function history(raw: unknown): { month: string; volume: number }[] {
  if (!Array.isArray(raw)) return [];
  const out: { month: string; volume: number }[] = [];
  for (const m of raw) {
    if (!m || typeof m !== "object") continue;
    const { year, month, search_volume: v } = m as Record<string, unknown>;
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(v)) continue;
    const mm = month as number;
    if (mm < 1 || mm > 12 || (v as number) < 0) continue;
    out.push({ month: `${year}-${String(mm).padStart(2, "0")}`, volume: v as number });
  }
  return out.sort((a, b) => b.month.localeCompare(a.month)).slice(0, LIVE_RULES.volumeMonths);
}

/**
 * The results file for a round run inside Atlas, in the copy-prompt route's format
 * (`atlas-watch-results` v1), so the same checker decides what is saved. A lookup that
 * didn't answer leaves its keyword × city out (never a guess).
 */
export function liveResults(input: {
  runId: string;
  owner: LiveOwner;
  answers: ReadonlyMap<string, Answer>;
  checkedOn: string;
  costUsd: number;
  /** Map positions for cities that don't have one yet (from the Census town list). */
  positions: ReadonlyMap<string, readonly [number, number]>;
}): Record<string, unknown> {
  const { owner, answers } = input;
  const own = owner.domain;
  const rivals = new Set(owner.competitors);
  const ranks: Record<string, unknown>[] = [];
  for (const m of owner.markets) {
    for (const k of owner.keywords) {
      const serp = readSerp(answers.get(`rank:${k.id}|${m.id}`));
      if (!serp) continue;
      const mine = own ? serp.organic.find((o) => sameSite(o.domain, own)) : undefined;
      const packSpot = own ? serp.pack.find((p) => sameSite(p.domain, own))?.rank : undefined;
      const others = serp.organic.filter((o) => !own || !sameSite(o.domain, own));
      const picked = [...others.filter((o) => rivals.has(o.domain)), ...others.filter((o) => !rivals.has(o.domain))].slice(0, LIVE_RULES.othersMax);
      ranks.push({
        keywordId: k.id,
        marketId: m.id,
        organic: own ? (mine?.rank ?? null) : null,
        // 0 = checked and not in the map pack (also when the search shows no pack at all).
        pack: own ? (packSpot ?? 0) : null,
        url: mine?.url ?? null,
        others: picked.map((o) => ({ domain: o.domain, position: o.rank })),
      });
    }
  }
  const volumes: Record<string, unknown>[] = [];
  for (const m of owner.markets) {
    const a = answers.get(`vol:${m.id}`);
    if (!a) continue;
    const cpc = readVolume(a);
    const rows = new Map<string, unknown>();
    for (const r of a.result) {
      if (!r || typeof r !== "object") continue;
      const kw = (r as Record<string, unknown>).keyword;
      if (typeof kw === "string") rows.set(kw.trim().toLowerCase(), (r as Record<string, unknown>).monthly_searches);
    }
    for (const k of owner.keywords) {
      const months = history(rows.get(k.keyword));
      const c = cpc.get(k.keyword)?.cpc ?? null;
      for (const h of months) volumes.push({ keywordId: k.id, marketId: m.id, month: h.month, volume: h.volume, cpcUsd: c });
    }
  }
  const markets = [...input.positions].map(([marketId, [lat, lng]]) => ({ marketId, lat, lng, locationCode: null }));
  return { kind: "atlas-watch-results", version: 1, runId: input.runId, checkedOn: input.checkedOn, costUsd: Math.round(input.costUsd * 10_000) / 10_000, markets, ranks, volumes };
}
