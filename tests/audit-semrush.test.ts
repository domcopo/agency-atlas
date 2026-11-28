// Semrush whole-site summaries (Phase B, approved 2026-11-28): how Semrush's CSV answers are
// read (untrusted), and that nothing is sent for a bad website. Synthetic data only.

import { afterEach, describe, expect, it, vi } from "vitest";
import { domainRank, isSemrushConfigured, readDomainRank, SEMRUSH_RULES, SemrushError, semrushErrorOf, semrushKeyStatus } from "@/lib/audit/sources/semrush";

describe("Semrush answers", () => {
  it("reads keywords, visits and value from the CSV row", () => {
    const csv = "Domain;Rank;Organic Keywords;Organic Traffic;Organic Cost\r\nroof.example.com;4808809;84;60;1262\r\n";
    expect(readDomainRank("roof.example.com", csv)).toEqual({ domain: "roof.example.com", keywords: 84, visits: 60, valueUsd: 1262 });
  });

  it("'nothing found' is no data, not a failure; odd values are null, never guessed", () => {
    expect(readDomainRank("new.example.com", "ERROR 50 :: NOTHING FOUND")).toEqual({ domain: "new.example.com", keywords: null, visits: null, valueUsd: null });
    expect(readDomainRank("x.example.com", "Domain;Rank;Organic Keywords;Organic Traffic;Organic Cost\nx.example.com;1;12.5;-3;abc")).toEqual({ domain: "x.example.com", keywords: null, visits: null, valueUsd: null });
    expect(readDomainRank("x.example.com", "")).toEqual({ domain: "x.example.com", keywords: null, visits: null, valueUsd: null });
  });

  it("a refused key or an empty unit balance is a plain error", () => {
    expect(() => readDomainRank("x.example.com", "ERROR 120 :: WRONG KEY - ID PAIR")).toThrow(/refused the key/);
    expect(() => readDomainRank("x.example.com", "ERROR 132 :: API UNITS BALANCE IS ZERO")).toThrow(/no API units/);
    expect(() => readDomainRank("x.example.com", "ERROR 999 :: SOMETHING")).toThrow(SemrushError);
  });

  it("refusals (HTTP 403 bodies) say Semrush's own reason, short, never more", () => {
    expect(semrushErrorOf("ERROR 120 :: WRONG KEY - ID PAIR")?.message).toMatch(/refused the key \(wrong key - id pair\)/);
    expect(semrushErrorOf("ERROR 134 :: TOTAL LIMIT EXCEEDED")?.message).toMatch(/no API units/);
    expect(semrushErrorOf("ERROR 50 :: NOTHING FOUND")).toBeNull();
    expect(semrushErrorOf("<html>Forbidden</html>")).toBeNull();
    expect(semrushErrorOf(`ERROR 777 :: ${"A".repeat(300)}`)!.message.length).toBeLessThan(160);
  });
});

describe("Semrush module refuses before sending anything", () => {
  it("bad websites are blocked; without a key nothing is sent", async () => {
    await expect(domainRank("../projects")).rejects.toThrow(/Blocked/);
    await expect(domainRank("not a site")).rejects.toThrow(/Blocked/);
    if (!isSemrushConfigured()) await expect(domainRank("roof.example.com")).rejects.toThrow(/isn't connected/);
  });

  it("the cap allows a full audit (business + 5 competitors) and no more than 20 sites", () => {
    const sites = SEMRUSH_RULES.maxUnitsPerRun / SEMRUSH_RULES.unitsPerSite;
    expect(sites).toBeGreaterThanOrEqual(6);
    expect(sites).toBeLessThanOrEqual(20);
  });
});

describe("Semrush key status (fake values only)", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("missing, unreadable (a label or quotes pasted in) or ok; never the key itself", () => {
    vi.stubEnv("SEMRUSH_API_KEY", "");
    expect(semrushKeyStatus()).toBe("missing");
    vi.stubEnv("SEMRUSH_API_KEY", "key: 0123456789abcdef");
    expect(semrushKeyStatus()).toBe("unreadable");
    vi.stubEnv("SEMRUSH_API_KEY", '"0123456789abcdef0123456789abcdef"');
    expect(semrushKeyStatus()).toBe("unreadable");
    vi.stubEnv("SEMRUSH_API_KEY", " 0123456789abcdef0123456789abcdef \n");
    expect(semrushKeyStatus()).toBe("ok");
    expect(isSemrushConfigured()).toBe(true);
  });
});
