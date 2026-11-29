// Semrush whole-site summaries (Phase B, approved 2026-11-28; Semrush v4 API): how Semrush's
// JSON answers are read (untrusted), and that nothing is sent for a bad website. Synthetic data only.

import { afterEach, describe, expect, it, vi } from "vitest";
import { domainRank, isSemrushConfigured, readDomainSummary, SEMRUSH_RULES, SemrushError, semrushErrorOf, semrushKeyStatus } from "@/lib/audit/sources/semrush";

const ok = (metrics: unknown) => JSON.stringify({ data: { month: "2026-10", database: { country: "US", device: "DESKTOP" }, metrics }, meta: { success: true, status_code: 200 } });

describe("Semrush answers", () => {
  it("reads positions, visits and value from the v4 summary", () => {
    const text = ok({ organic_positions: 84, organic_traffic: 60, organic_traffic_cost: { value: 1262.4, currency: "USD" }, adwords_positions: 0 });
    expect(readDomainSummary("roof.example.com", 200, text)).toEqual({ domain: "roof.example.com", keywords: 84, visits: 60, valueUsd: 1262 });
  });

  it("no data (404) is not a failure; odd values are null, never guessed", () => {
    const none = { domain: "x.example.com", keywords: null, visits: null, valueUsd: null };
    expect(readDomainSummary("x.example.com", 404, "")).toEqual(none);
    expect(readDomainSummary("x.example.com", 200, ok({ organic_positions: 12.5, organic_traffic: -3, organic_traffic_cost: { value: "abc", currency: "USD" } }))).toEqual(none);
    expect(readDomainSummary("x.example.com", 200, ok({ organic_traffic_cost: { value: 50, currency: "EUR" } }))).toEqual(none);
    expect(readDomainSummary("x.example.com", 200, "not json")).toEqual(none);
    expect(readDomainSummary("x.example.com", 200, "[]")).toEqual(none);
  });

  it("a refused key or missing access is a plain error with Semrush's short reason", () => {
    const err = (message: string) => JSON.stringify({ meta: { success: false, status_code: 401 }, error: { code: "X", message, retryable: false } });
    expect(() => readDomainSummary("x.example.com", 401, err("Authentication failed"))).toThrow(/refused the key \(Authentication failed\)/);
    expect(() => readDomainSummary("x.example.com", 403, err("No access"))).toThrow(/can't use that report yet/);
    expect(() => readDomainSummary("x.example.com", 500, "<html>oops</html>")).toThrow(SemrushError);
    expect(semrushErrorOf(429, "")?.retryable).toBe(true);
    expect(semrushErrorOf(200, "")).toBeNull();
    expect(semrushErrorOf(404, "")).toBeNull();
    expect(semrushErrorOf(400, err(`<script>${"A".repeat(300)}`))!.message.length).toBeLessThan(160);
    expect(semrushErrorOf(400, err("<b>x</b>"))!.message).not.toMatch(/[<>]/);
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

describe("Semrush request (fake key, fetch stubbed: nothing leaves this machine)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("one GET to the v4 summary address, key in the header only", async () => {
    vi.stubEnv("SEMRUSH_API_KEY", "fake_test_key_0123456789");
    const seen: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
      seen.push({ url: String(url), init });
      return new Response(ok({ organic_positions: 5, organic_traffic: 7, organic_traffic_cost: { value: 9, currency: "USD" } }), { status: 200 });
    });
    expect(await domainRank("Roof.Example.com")).toEqual({ domain: "roof.example.com", keywords: 5, visits: 7, valueUsd: 9 });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe("https://api.semrush.com/apis/v4/domain-analytics/v1/domain-summaries/monthly?url=roof.example.com&scope=ROOT_DOMAIN&country=US&device_type=DESKTOP");
    expect(seen[0]!.url).not.toMatch(/fake_test_key/);
    expect(seen[0]!.init.method).toBe("GET");
    expect((seen[0]!.init.headers as Record<string, string>).Authorization).toBe("Apikey fake_test_key_0123456789");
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
    vi.stubEnv("SEMRUSH_API_KEY", " sk_test_0123456789abcdef \n");
    expect(semrushKeyStatus()).toBe("ok");
    expect(isSemrushConfigured()).toBe(true);
  });
});
