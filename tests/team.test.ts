// Team page rules (0044). All fictional values.

import { describe, expect, it } from "vitest";
import { asInviteRole, asStaffJob, canManageMember, cleanEmail, cleanName, needsStaff, passwordProblem, TEAM_RULES } from "@/lib/team";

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
