// Team page rules (0044 + 0045). All fictional values.

import { describe, expect, it } from "vitest";
import { asInviteRole, asStaffJob, canManageMember, cleanEmail, cleanName, inviteSendProblem, needsStaff, passwordProblem, pickWorkProfile, sameName, TEAM_RULES } from "@/lib/team";

describe("team page rules (0044)", () => {
  it("never accepts the owner role, or anything unknown", () => {
    expect(asInviteRole("owner")).toBeNull();
    expect(asInviteRole("admin")).toBeNull();
    expect(asInviteRole(undefined)).toBeNull();
    for (const r of ["manager", "developer", "sales", "va"]) expect(asInviteRole(r)).toBe(r);
  });

  it("team-list jobs never include founder", () => {
    expect(asStaffJob("founder")).toBeNull();
    expect(asStaffJob("seo_developer")).toBe("seo_developer");
  });

  it("developers and managers need a team-list person; sales and VAs don't", () => {
    expect(needsStaff("developer")).toBe(true);
    expect(needsStaff("manager")).toBe(true);
    expect(needsStaff("sales")).toBe(false);
    expect(needsStaff("va")).toBe(false);
  });

  it("cleans emails the way the database checks them", () => {
    expect(cleanEmail("  Pat@Example.COM ")).toBe("pat@example.com");
    expect(cleanEmail("not-an-email")).toBeNull();
    expect(cleanEmail("two@@example.com")).toBeNull();
    expect(cleanEmail("a b@example.com")).toBeNull();
    expect(cleanEmail(`${"a".repeat(250)}@example.com`)).toBeNull();
    expect(cleanEmail(42)).toBeNull();
  });

  it("cleans names: no control characters, tidy spaces, length limits", () => {
    expect(cleanName("  Pat \u0007 (sample) ", TEAM_RULES.nameMax)).toBe("Pat (sample)");
    expect(cleanName("   ", TEAM_RULES.nameMax)).toBeNull();
    expect(cleanName("x".repeat(61), TEAM_RULES.nameMax)).toBeNull();
    expect(cleanName("x".repeat(41), TEAM_RULES.staffNameMax)).toBeNull();
  });

  it("first passwords: 12 to 72 characters, typed twice", () => {
    expect(passwordProblem("short", "short")).toMatch(/12/);
    expect(passwordProblem("x".repeat(73), "x".repeat(73))).toMatch(/72/);
    expect(passwordProblem("a long sentence here", "a long sentence hare")).toMatch(/match/);
    expect(passwordProblem(null, null)).toMatch(/twice/);
    expect(passwordProblem("a long sentence here", "a long sentence here")).toBeNull();
  });

  it("the owner never manages themselves or another owner", () => {
    expect(canManageMember({ userId: "me", role: "sales" }, "me")).toBe(false);
    expect(canManageMember({ userId: "other", role: "owner" }, "me")).toBe(false);
    expect(canManageMember({ userId: "other", role: "va" }, "me")).toBe(true);
  });
});

describe("work profile rule (0045)", () => {
  const staff = [
    { id: "s1", name: "Dev Sample (fictional)", linkedTo: null },
    { id: "s2", name: "Taken Sample (fictional)", linkedTo: "user-b" },
  ];

  it("sales and VAs get no work profile", () => {
    expect(pickWorkProfile("sales", "Dev Sample (fictional)", staff)).toEqual({ kind: "none" });
    expect(pickWorkProfile("va", "Anyone", staff)).toEqual({ kind: "none" });
  });

  it("uses an unlinked work profile with the same name, ignoring case and extra spaces", () => {
    expect(sameName("  dev   SAMPLE (fictional) ", "Dev Sample (fictional)")).toBe(true);
    expect(sameName("Dev Sample", "Dev Sampler")).toBe(false);
    expect(pickWorkProfile("developer", "dev  sample (FICTIONAL)", staff)).toEqual({ kind: "use", staffId: "s1" });
    expect(pickWorkProfile("manager", "Dev Sample (fictional)", staff)).toEqual({ kind: "use", staffId: "s1" });
  });

  it("asks when the matching work profile belongs to someone else, unless it is the same person", () => {
    expect(pickWorkProfile("developer", "Taken Sample (fictional)", staff).kind).toBe("ask");
    expect(pickWorkProfile("developer", "Taken Sample (fictional)", staff, "user-b")).toEqual({ kind: "use", staffId: "s2" });
  });

  it("creates one with the display name when nothing matches (developer → SEO developer, manager → client manager)", () => {
    expect(pickWorkProfile("developer", "  New   Person (fictional) ", staff)).toEqual({ kind: "create", name: "New Person (fictional)", job: "seo_developer" });
    expect(pickWorkProfile("manager", "New Person (fictional)", staff)).toEqual({ kind: "create", name: "New Person (fictional)", job: "client_manager" });
  });

  it("asks when the display name is too long for a work profile", () => {
    const long = "x".repeat(TEAM_RULES.staffNameMax + 1);
    expect(pickWorkProfile("developer", long, staff).kind).toBe("ask");
    expect(pickWorkProfile("developer", "x".repeat(TEAM_RULES.staffNameMax), staff).kind).toBe("create");
  });
});

describe("invite email problems in plain English (0045)", () => {
  it("explains Supabase's email limit and the built-in sender's team-only rule", () => {
    expect(inviteSendProblem("rate_limited")).toBe("Supabase's email limit was reached. Try again in an hour, or set up SMTP.");
    expect(inviteSendProblem("not_authorized")).toBe("Supabase's built-in email only reaches your Supabase team. Set up SMTP to invite others.");
    expect(inviteSendProblem("failed")).toMatch(/couldn't be sent/);
  });
});
