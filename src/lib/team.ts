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
