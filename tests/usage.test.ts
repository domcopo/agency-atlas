// Owner-only usage tracking (0050, docs/USAGE_TRACKING_PLAN.md): the address → area word,
// and the owner page's per-person / per-area summary. Pure functions; fictional people only.

import { describe, expect, it } from "vitest";
import { asUsageFeature, summarizeUsage, USAGE_FEATURES, USAGE_LABEL, usageFeature, type UsageRow } from "@/lib/usage";

describe("address → area", () => {
  it("maps each area's pages to its word, looking only at the first part of the path", () => {
    expect(usageFeature("/")).toBe("home");
    expect(usageFeature("/clients")).toBe("clients");
    expect(usageFeature("/clients/sample-plumbing-co")).toBe("clients");
    expect(usageFeature("/work/orders")).toBe("work");
    expect(usageFeature("/work-orders")).toBe("work");
    expect(usageFeature("/sales/scout/123")).toBe("sales");
    expect(usageFeature("/audits/seo/new")).toBe("audits");
    expect(usageFeature("/growth/watcher")).toBe("growth");
    expect(usageFeature("/kit/abc")).toBe("kit");
    expect(usageFeature("/notifications")).toBe("notifications");
    expect(usageFeature("/account/usage")).toBe("account");
    expect(usageFeature("/billing")).toBe("billing");
    expect(usageFeature("/trash")).toBe("trash");
    expect(usageFeature("/safety")).toBe("safety");
  });

  it("records nothing for other pages or odd input", () => {
    for (const p of ["/login", "/mfa", "/welcome", "/no-access", "/audit/abc", "/api/owner-summary", "/constructor", "/__proto__", "clients", "", null, undefined]) {
      expect(usageFeature(p as string), String(p)).toBeNull();
    }
  });

  it("accepts only the fixed words", () => {
    for (const f of USAGE_FEATURES) expect(asUsageFeature(f)).toBe(f);
    for (const bad of ["Clients", "/clients", "clients/x", "toString", "", 3, null, undefined, {}]) expect(asUsageFeature(bad)).toBeNull();
    expect(Object.keys(USAGE_LABEL).sort()).toEqual([...USAGE_FEATURES].sort());
  });
});

describe("owner summary of usage", () => {
  const team = [
    { userId: "u-owner", name: "Owner (sample)", role: "owner" },
    { userId: "u-dev", name: "Developer (sample)", role: "developer" },
    { userId: "u-quiet", name: "Quiet (sample)", role: "va" },
  ];
  // 15:00 UTC is 10:00 or 11:00 in New York, so each row's day is the same in both.
  const row = (userId: string, feature: UsageRow["feature"], day: string): UsageRow => ({ userId, feature, createdAt: `${day}T15:00:00.000Z` });
  const rows: UsageRow[] = [
    row("u-dev", "work", "2026-12-01"),
    row("u-dev", "work", "2026-12-01"),
    row("u-dev", "kit", "2026-12-02"),
    row("u-dev", "home", "2026-12-03"),
    row("u-dev", "work", "2026-12-03"),
    row("u-dev", "notifications", "2026-12-03"),
    row("u-owner", "billing", "2026-12-04"),
    row("u-gone", "clients", "2026-11-20"),
  ];
  const s = summarizeUsage(rows, team);

  it("per person: last seen, days active, top 3 areas; everyone on the team listed", () => {
    expect(s.people.map((p) => p.name)).toEqual(["Owner (sample)", "Developer (sample)", "Former team member", "Quiet (sample)"]);
    const dev = s.people.find((p) => p.userId === "u-dev")!;
    expect(dev.lastSeen).toBe("2026-12-03T15:00:00.000Z");
    expect(dev.daysActive).toBe(3);
    expect(dev.visits).toBe(6);
    // Ties keep the fixed list's order (home before kit before notifications).
    expect(dev.top).toEqual([
      { feature: "work", visits: 3 },
      { feature: "home", visits: 1 },
      { feature: "kit", visits: 1 },
    ]);
    const quiet = s.people.find((p) => p.userId === "u-quiet")!;
    expect(quiet).toMatchObject({ lastSeen: null, daysActive: 0, visits: 0, top: [] });
  });

  it("per area: visits and number of people, busiest first", () => {
    expect(s.features).toEqual([
      { feature: "work", visits: 3, people: 1 },
      { feature: "home", visits: 1, people: 1 },
      { feature: "clients", visits: 1, people: 1 },
      { feature: "kit", visits: 1, people: 1 },
      { feature: "notifications", visits: 1, people: 1 },
      { feature: "billing", visits: 1, people: 1 },
    ]);
    expect(s.totalVisits).toBe(8);
  });

  it("counts days in New York time", () => {
    const late = summarizeUsage(
      [
        { userId: "u-dev", feature: "work", createdAt: "2026-12-02T03:30:00.000Z" }, // Dec 1, 10:30 pm in New York
        { userId: "u-dev", feature: "work", createdAt: "2026-12-01T20:00:00.000Z" }, // Dec 1, 3 pm
      ],
      team,
    );
    expect(late.people.find((p) => p.userId === "u-dev")!.daysActive).toBe(1);
  });

  it("ignores anything that isn't one of the fixed words", () => {
    const odd = summarizeUsage([{ userId: "u-dev", feature: "secret-page" as UsageRow["feature"], createdAt: "2026-12-01T15:00:00.000Z" }], team);
    expect(odd.totalVisits).toBe(0);
    expect(odd.features).toEqual([]);
  });
});
