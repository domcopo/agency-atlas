// Team page rules (0044, docs/TEAM_ACCESS.md). Pure and tested. These only decide what
// the app accepts and shows; the database (team_invites, team_change_role, team_remove,
// team_members_change_guard) is the real lock.

import type { MemberRole } from "@/lib/roles";

/** Roles the owner can give. Never "owner". */
export const INVITE_ROLES = ["manager", "developer", "sales", "va"] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];

/** Team-list jobs for a "New person…" (staff.role, minus founder). */
export const STAFF_JOBS = ["seo_developer", "client_manager", "client_comms"] as const;
export type StaffJob = (typeof STAFF_JOBS)[number];

export const TEAM_RULES = {
  emailMax: 254,
  nameMax: 60, // team_members.display_name / team_invites.display_name
  staffNameMax: 40, // staff.name
  passwordMin: 12,
  passwordMax: 72,
} as const;

export const ROLE_LABELS: Record<MemberRole, string> = {
  owner: "Owner",
  manager: "Manager",
  developer: "Developer",
  sales: "Sales",
  va: "VA (client care)",
};

export const JOB_LABELS: Record<StaffJob, string> = {
  seo_developer: "SEO developer",
  client_manager: "Client manager",
  client_comms: "Client communication",
};

export function asInviteRole(v: unknown): InviteRole | null {
  return INVITE_ROLES.includes(v as InviteRole) ? (v as InviteRole) : null;
}

export function asStaffJob(v: unknown): StaffJob | null {
  return STAFF_JOBS.includes(v as StaffJob) ? (v as StaffJob) : null;
}

/** Developers and managers must be linked to a team-list person (their own work, My Work). */
export function needsStaff(role: string): boolean {
  return role === "developer" || role === "manager";
}

/** Lowercased, trimmed email, or null if it isn't a plausible address (same shape the database checks). */
export function cleanEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  if (v.length === 0 || v.length > TEAM_RULES.emailMax) return null;
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? v : null;
}

/** A name with control characters removed and spaces tidied, or null if empty or too long. */
export function cleanName(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const printable = [...raw].filter((ch) => { const c = ch.charCodeAt(0); return c >= 32 && c !== 127; }).join("");
  const v = printable.replace(/\s+/g, " ").trim();
  return v.length >= 1 && v.length <= max ? v : null;
}

/** The first-password check: a plain-English problem, or null when it's fine. */
export function passwordProblem(next: unknown, confirm: unknown): string | null {
  if (typeof next !== "string" || typeof confirm !== "string") return "Type the password twice.";
  if (next.length < TEAM_RULES.passwordMin) return "Use at least 12 characters (a short sentence works well).";
  if (next.length > TEAM_RULES.passwordMax) return "Use 72 characters or fewer.";
  if (next !== confirm) return "The two passwords don't match.";
  return null;
}

/** Who the owner may change or remove: never themselves, never an owner. */
export function canManageMember(target: { userId: string; role: string }, meUserId: string): boolean {
  return target.userId !== meUserId && target.role !== "owner";
}

// ---------------------------------------------------------------------------
// Work profile (0045): developers and managers need one (staff_id); sales and VAs don't.
// ---------------------------------------------------------------------------

/** The job a new work profile gets for each role that needs one. */
export const PROFILE_JOB: Record<"developer" | "manager", StaffJob> = {
  developer: "seo_developer",
  manager: "client_manager",
};

/** Compares names the way people mean them: case and extra spaces ignored. */
export function sameName(a: string, b: string): boolean {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  return norm(a) === norm(b);
}

export type ProfileChoice =
  | { kind: "none" } // sales / VA: no work profile
  | { kind: "use"; staffId: string } // an unlinked work profile with the same name
  | { kind: "create"; name: string; job: StaffJob } // no match: a new one with their display name
  | { kind: "ask"; reason: string }; // the owner picks under Advanced

/**
 * The automatic work-profile rule for a developer or manager: an exact (case/space-insensitive)
 * name match that no other login has → use it; no match → create one with the display name;
 * a match linked to someone else, or a name longer than the team list allows → ask.
 * `staff[].linkedTo` = the login that has it now (null = free); `self` = the person being changed.
 */
export function pickWorkProfile(
  role: string,
  displayName: string,
  staff: { id: string; name: string; linkedTo: string | null }[],
  self: string | null = null,
): ProfileChoice {
  if (role !== "developer" && role !== "manager") return { kind: "none" };
  const match = staff.find((s) => sameName(s.name, displayName));
  if (match) {
    if (match.linkedTo === null || match.linkedTo === self) return { kind: "use", staffId: match.id };
    return { kind: "ask", reason: `The work profile "${match.name}" is already linked to another login. Pick one under "Advanced: link to a different work profile".` };
  }
  const name = displayName.replace(/\s+/g, " ").trim();
  if (name.length < 1 || name.length > TEAM_RULES.staffNameMax) {
    return { kind: "ask", reason: `The display name is too long for a work profile (${TEAM_RULES.staffNameMax} characters at most). Pick or create one under "Advanced: link to a different work profile".` };
  }
  return { kind: "create", name, job: PROFILE_JOB[role] };
}

/** Plain-English message for an invite email that Supabase couldn't send (0045, D). */
export function inviteSendProblem(result: "rate_limited" | "not_authorized" | "failed" | "not_set_up"): string {
  switch (result) {
    case "rate_limited":
      return "Supabase's email limit was reached. Try again in an hour, or set up SMTP.";
    case "not_authorized":
      return "Supabase's built-in email only reaches your Supabase team. Set up SMTP to invite others.";
    case "not_set_up":
      return "Sending emails isn't set up yet on the host (docs/TEAM_ACCESS.md, one-time setup). Try again once it is.";
    default:
      return "The email couldn't be sent. Try again in a few minutes.";
  }
}
