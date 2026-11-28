// SEO Watcher stage F (0041): rounds inside Atlas and how often things are checked.
// Fictional websites only; no network (answers are recorded shapes, not real calls).

import { describe, expect, it } from "vitest";
import { EVERY_DAYS, everyLabel, isDue, LIVE_RULES, liveLocation, liveResults, nextCheckOn, pickDue, planLiveRound, type LiveOwner, type ScheduleItem } from "@/lib/watch/live";
import { buildRoundScope, parseWatchResults } from "@/lib/watch/rounds";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const RUN = ID(900);

const owner: LiveOwner = {
  id: ID(1),
  domain: "ours.example.com",
  competitors: ["rival.example.com"],
  keywords: [
    { id: ID(11), keyword: "plumber near me" },
    { id: ID(12), keyword: "drain cleaning" },
  ],
  markets: [
    { id: ID(21), city: "Akron", state: "OH" },
    { id: ID(22), city: "Canton", state: "OH" },
  ],
};

const serp = (organic: [string, number, string?][], pack: [string | null, number][] = [], cost = 0.002) => ({
  costUsd: cost,
  result: [
    {
      items: [
        ...(pack.length ? pack.map(([domain, rank]) => ({ type: "local_pack", rank_group: rank, domain, title: domain ? `${domain} (fictional)` : "A shop (fictional)" })) : []),
        ...organic.map(([domain, rank, url]) => ({ type: "organic", rank_group: rank, domain, url: url ?? `https://${domain}/` })),
      ],
    },
  ],
});

const scopeFor = (o: LiveOwner) =>
  buildRoundScope(
    RUN,
    [o.id],
    o.keywords.map((k) => ({ ...k, clientId: o.id, active: true })),
    o.markets.map((m) => ({ id: m.id, clientId: o.id, active: true })),
    "2026-11-28",
  );

describe("planning a round inside Atlas", () => {
  it("one Google lookup per keyword × city, plus one search-volume lookup per city when due", () => {
    const plan = planLiveRound(owner, true);
    expect(plan.pairs).toBe(4);
    expect(plan.lookups).toHaveLength(6);
    expect(plan.lookups.filter((l) => l.path === "/v3/serp/google/organic/live/advanced")).toHaveLength(4);
    expect(plan.lookups.find((l) => l.id === `rank:${ID(11)}|${ID(21)}`)?.task).toEqual({ keyword: "plumber near me", location_name: "Akron,Ohio,United States", language_code: "en", depth: 30 });
    expect(plan.lookups.find((l) => l.id === `vol:${ID(22)}`)?.task).toMatchObject({ keywords: ["plumber near me", "drain cleaning"], location_name: "Canton,Ohio,United States" });
    expect(plan.estimateUsd).toBeCloseTo(4 * LIVE_RULES.checkUsd + 2 * LIVE_RULES.volumeUsd, 2);
  });

  it("no volumes when they aren't due; nothing to run without keywords or cities", () => {
    expect(planLiveRound(owner, false).lookups).toHaveLength(4);
    expect(planLiveRound({ ...owner, keywords: [] }, true)).toMatchObject({ pairs: 0, estimateUsd: 0, lookups: [] });
    expect(planLiveRound({ ...owner, markets: [] }, true).pairs).toBe(0);
  });

  it("only sends websites, keywords and cities (never a name)", () => {
    const tasks = planLiveRound(owner, true).lookups.map((l) => l.task);
    for (const t of tasks) expect(Object.keys(t).every((k) => ["keyword", "keywords", "location_name", "language_code", "depth"].includes(k))).toBe(true);
    expect(JSON.stringify(tasks)).not.toMatch(/fictional|client/i);
    expect(liveLocation("Sharon", "PA")).toBe("Sharon,Pennsylvania,United States");
  });
});

describe("answers → the same results file the copy-prompt route uses", () => {
  const answers = new Map<string, { costUsd: number | null; result: unknown[] }>([
    [`rank:${ID(11)}|${ID(21)}`, serp([["rival.example.com", 1], ["big-directory.example.com", 2], ["www.ours.example.com", 4, "https://ours.example.com/plumbing"]], [["ours.example.com", 2], ["rival.example.com", 1]])],
    [`rank:${ID(12)}|${ID(21)}`, serp([["rival.example.com", 3]])],
    // Canton × plumber didn't answer: left out, never guessed.
    [`rank:${ID(12)}|${ID(22)}`, serp([["other.example.com", 1]], [[null, 1]])],
    [
      `vol:${ID(21)}`,
      {
        costUsd: 0.075,
        result: [
          { keyword: "Plumber Near Me", search_volume: 1300, cpc: 18.5, monthly_searches: [{ year: 2026, month: 10, search_volume: 1300 }, { year: 2026, month: 9, search_volume: 1000 }] },
          { keyword: "drain cleaning", search_volume: 90, cpc: null, monthly_searches: [{ year: 2026, month: 10, search_volume: 90 }, { year: 2030, month: 1, search_volume: 5 }] },
        ],
      },
    ],
  ]);

  it("finds our spot in the results and the map pack, keeps rivals first in 'others', and passes the checker", () => {
    const file = liveResults({ runId: RUN, owner, answers, checkedOn: "2026-11-28", costUsd: 0.081, positions: new Map([[ID(22), [40.79, -81.38] as const]]) });
    const parsed = parseWatchResults(JSON.stringify(file), scopeFor(owner));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const r = parsed.results;
    expect(r.costUsd).toBe(0.081);
    expect(r.ranks).toHaveLength(3);
    const akronPlumber = r.ranks.find((x) => x.keywordId === ID(11) && x.marketId === ID(21))!;
    expect(akronPlumber).toMatchObject({ organic: 4, pack: 2, url: "https://ours.example.com/plumbing", clientId: ID(1) });
    expect(akronPlumber.others.map((o) => o.domain)).toEqual(["rival.example.com", "big-directory.example.com"]);
    // Not in the top 30 and no map pack shown = organic null, pack 0 (checked, not there).
    expect(r.ranks.find((x) => x.keywordId === ID(12) && x.marketId === ID(21))).toMatchObject({ organic: null, pack: 0, url: null });
    expect(r.ranks.find((x) => x.marketId === ID(22))).toMatchObject({ organic: null, pack: 0 });
    // Volumes: per month, lower-case keywords matched, future months refused by the checker.
    expect(r.volumes.map((v) => `${v.keyword} ${v.month} ${v.volume} ${v.cpcUsd}`).sort()).toEqual([
      "drain cleaning 2026-10-01 90 null",
      "plumber near me 2026-09-01 1000 18.5",
      "plumber near me 2026-10-01 1300 18.5",
    ]);
    expect(r.markets).toEqual([{ marketId: ID(22), lat: 40.79, lng: -81.38, locationCode: null }]);
  });

  it("a market watch (no website) records who ranks, with no position of its own", () => {
    const market = { ...owner, id: ID(2), domain: null, competitors: [] };
    const file = liveResults({ runId: RUN, owner: market, answers, checkedOn: "2026-11-28", costUsd: 0, positions: new Map() });
    const parsed = parseWatchResults(JSON.stringify(file), scopeFor(market));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const row = parsed.results.ranks.find((x) => x.keywordId === ID(11) && x.marketId === ID(21))!;
    expect(row).toMatchObject({ organic: null, pack: null, url: null, clientId: ID(2) });
    expect(row.others.map((o) => o.position)).toEqual([1, 2, 4]);
  });

  it("nothing answered = nothing to save", () => {
    const file = liveResults({ runId: RUN, owner, answers: new Map(), checkedOn: "2026-11-28", costUsd: 0, positions: new Map() });
    expect(parseWatchResults(JSON.stringify(file), scopeFor(owner)).ok).toBe(false);
  });

  it("answers can't smuggle in links or HTML", () => {
    const bad = new Map([[`rank:${ID(11)}|${ID(21)}`, serp([["ours.example.com", 1, "javascript:alert(1)"], ["<b>x</b>", 2]])]]);
    const file = liveResults({ runId: RUN, owner, answers: bad, checkedOn: "2026-11-28", costUsd: 0, positions: new Map() });
    const parsed = parseWatchResults(JSON.stringify(file), scopeFor(owner));
    // A bad link refuses the row rather than saving it.
    expect(parsed.ok).toBe(false);
  });
});

describe("how often things are checked", () => {
  const today = "2026-11-28";
  const now = Date.parse("2026-11-28T15:00:00Z");
  const item = (over: Partial<ScheduleItem>): ScheduleItem => ({ id: ID(1), everyDays: 14, lastChecked: "2026-11-10", lastTriedAt: null, pairs: 10, ...over });

  it("labels and choices", () => {
    expect([...EVERY_DAYS]).toEqual([7, 14, 30, 91]);
    expect(everyLabel(14)).toBe("Every 2 weeks");
    expect(everyLabel(null)).toBe("Only when someone taps Run");
  });

  it("next check = last check + the gap; never checked = today; no schedule = none", () => {
    expect(nextCheckOn(14, "2026-11-10", today)).toBe("2026-11-24");
    expect(nextCheckOn(91, "2026-11-10", today)).toBe("2027-02-09");
    expect(nextCheckOn(30, null, today)).toBe(today);
    expect(nextCheckOn(null, "2026-01-01", today)).toBeNull();
  });

  it("due only when scheduled, overdue, has checks to make, and not just tried", () => {
    expect(isDue(item({}), today, now)).toBe(true);
    expect(isDue(item({ everyDays: 30 }), today, now)).toBe(false);
    expect(isDue(item({ everyDays: null }), today, now)).toBe(false);
    expect(isDue(item({ pairs: 0 }), today, now)).toBe(false);
    expect(isDue(item({ lastTriedAt: "2026-11-28T09:00:00Z" }), today, now)).toBe(false);
    expect(isDue(item({ lastTriedAt: "2026-11-27T09:00:00Z" }), today, now)).toBe(true);
  });

  it("one round at a time: never checked first, then the longest wait", () => {
    const items = [item({ id: "b", lastChecked: "2026-11-01" }), item({ id: "c", lastChecked: null, everyDays: 91 }), item({ id: "a", lastChecked: "2026-11-05" }), item({ id: "d", everyDays: null, lastChecked: null })];
    expect(pickDue(items, today, now)?.id).toBe("c");
    expect(pickDue(items.filter((i) => i.id !== "c"), today, now)?.id).toBe("b");
    expect(pickDue([item({ everyDays: null })], today, now)).toBeNull();
  });
});
