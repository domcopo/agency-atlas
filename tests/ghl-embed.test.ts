// HighLevel Custom Page (docs/GHL_EMBED_PLAN.md): who may frame Atlas, page-saved
// preference cookies, and the "open in a new tab" sign-in help. Pure functions only.

import { describe, expect, it } from "vitest";
import { frameAncestorProblem, frameAncestorsDirective, MAX_EXTRA_FRAME_ANCESTORS, parseExtraFrameAncestors } from "@/lib/frame-ancestors";
import { frameSignInState } from "@/lib/frame-sign-in";
import { prefCookieLines } from "@/lib/pref-cookie";

const BASE = "frame-ancestors 'self' https://app.gohighlevel.com https://app.leadconnectorhq.com";

describe("frame-ancestors", () => {
  it("is Atlas + HighLevel's two app pages when nothing extra is set", () => {
    expect(frameAncestorsDirective(undefined)).toBe(BASE);
    expect(frameAncestorsDirective("")).toBe(BASE);
    expect(frameAncestorsDirective("   \n ")).toBe(BASE);
  });

  it("adds exact white-label addresses, space-separated, without repeats", () => {
    expect(frameAncestorsDirective("https://app.ouragency.example https://crm.ouragency.example:8443")).toBe(`${BASE} https://app.ouragency.example https://crm.ouragency.example:8443`);
    expect(parseExtraFrameAncestors("https://app.a.example  https://app.a.example\thttps://app.gohighlevel.com")).toEqual(["https://app.a.example"]);
  });

  it("refuses wildcards, other schemes, quotes, semicolons, paths and junk", () => {
    const cases: [string, RegExp][] = [
      ["*", /wildcards/],
      ["https://*.ouragency.example", /wildcards/],
      ["https://app.*.example", /wildcards/],
      ["http://app.ouragency.example", /https:\/\//],
      ["app.ouragency.example", /https:\/\//],
      ["'self'", /quote/],
      ['"https://app.ouragency.example"', /quote/],
      ["https://app.ouragency.example;", /semicolons/],
      ["https://a.example,https://b.example", /commas/],
      ["https://app.ouragency.example/", /slash at the end/],
      ["https://app.ouragency.example/path", /just https/],
      ["https://user@app.ouragency.example", /just https/],
      ["https://localhost", /just https/],
      ["https://App.OurAgency.example", /lowercase/],
      ["data:", /https:\/\//],
    ];
    for (const [entry, why] of cases) {
      expect(frameAncestorProblem(entry), entry).toMatch(why);
      expect(() => parseExtraFrameAncestors(entry), entry).toThrow(/^GHL_FRAME_ANCESTORS: /);
    }
    expect(frameAncestorProblem("https://app.ouragency.example")).toBeNull();
  });

  it("one bad entry stops everything (no half-applied list)", () => {
    expect(() => parseExtraFrameAncestors("https://good.example https://*.bad.example")).toThrow(/wildcards/);
  });

  it("caps the number of extras", () => {
    const many = Array.from({ length: MAX_EXTRA_FRAME_ANCESTORS + 1 }, (_, i) => `https://a${i}.example`).join(" ");
    expect(() => parseExtraFrameAncestors(many)).toThrow(/at most/);
  });
});

describe("page-saved preference cookies", () => {
  it("hosted: removes the old unpartitioned copy, then saves SameSite=None; Secure; Partitioned", () => {
    expect(prefCookieLines("theme", "light", true)).toEqual([
      "theme=; path=/; max-age=0; samesite=lax; secure",
      "theme=light; path=/; max-age=31536000; samesite=none; secure; partitioned",
    ]);
  });

  it("this computer (plain http): Lax, not Secure, as before", () => {
    expect(prefCookieLines("toad", "calm", false)).toEqual(["toad=calm; path=/; max-age=31536000; samesite=lax"]);
  });

  it("writes nothing for odd names or values", () => {
    expect(prefCookieLines("theme", "light; domain=evil.example", true)).toEqual([]);
    expect(prefCookieLines("the me", "light", true)).toEqual([]);
  });
});

describe("sign-in help inside a frame", () => {
  it("shows nothing when opened normally, a small link in a frame, and a clear note when cookies are blocked", () => {
    expect(frameSignInState(false, false)).toBe("top");
    expect(frameSignInState(false, true)).toBe("top");
    expect(frameSignInState(true, true)).toBe("framed");
    expect(frameSignInState(true, false)).toBe("blocked");
  });
});
