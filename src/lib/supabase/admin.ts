// The ONE place Atlas uses the Supabase secret (admin) key. Three jobs only:
//   1. send a team invite email (sendTeamInvite),
//   2. block or unblock a login's sign-in (blockSignIn), when the owner removes someone
//      or adds them back, and
//   3. delete a login that never accepted its invite (deleteUnacceptedInvitee), to send the
//      invite again or cancel it (0045). Never a confirmed or signed-in login: the caller
//      checks the database's team_invite_status.unaccepted_login, as the owner, first.
// Imported only by src/app/actions.ts, and only AFTER the owner's database step
// (team_invites insert/read, team_invite_status read, team_members delete) has passed the
// database's owner + two-factor rules. Pinned by tests/guardrails.test.ts.
// Key: Vercel env (marked Sensitive), never a browser-visible (NEXT_PUBLIC) variable, never logged.

import { createServerClient } from "@supabase/ssr";
import { databaseSettings } from "@/lib/supabase/server";

export type InviteResult = "sent" | "already_has_login" | "rate_limited" | "not_authorized" | "failed" | "not_set_up";

function adminClient() {
  const url = databaseSettings()?.url;
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key?.startsWith("sb_secret_")) return null;
  // No cookies in or out: this client never acts as a signed-in person.
  return createServerClient(url, key, { cookies: { getAll: () => [], setAll: () => {} } });
}

/** Supabase creates the (unconfirmed) user and sends the invite email; 0045 links it when they accept. */
export async function sendTeamInvite(email: string): Promise<InviteResult> {
  const db = adminClient();
  const site = process.env.SITE_URL?.trim().replace(/\/+$/, "");
  if (!db || !site) return "not_set_up";
  const { error } = await db.auth.admin.inviteUserByEmail(email, { redirectTo: `${site}/auth/confirm` });
  if (!error) return "sent";
  console.warn(`Team invite failed: ${error.code ?? error.status}`); // the code only, never the email address
  if (error.code === "email_exists") return "already_has_login";
  if (error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit") return "rate_limited";
  if (error.code === "email_address_not_authorized") return "not_authorized";
  return "failed";
}

/**
 * Blocks (or unblocks) one login from signing in. Removing someone from team_members
 * already blocks all data; this also stops them signing in at all. ~100 years = "until unblocked".
 */
export async function blockSignIn(userId: string, blocked: boolean): Promise<"done" | "failed" | "not_set_up"> {
  const db = adminClient();
  if (!db) return "not_set_up";
  const { error } = await db.auth.admin.updateUserById(userId, { ban_duration: blocked ? "876000h" : "none" });
  if (!error) return "done";
  console.warn(`Sign-in block change failed: ${error.code ?? error.status}`); // never the id
  return "failed";
}

/**
 * Deletes a login that never accepted its invite (not confirmed, never signed in, not on
 * the team), so the invite can be sent fresh or cancelled. The caller must have just read
 * team_invite_status.unaccepted_login = true for this login, as the owner.
 */
export async function deleteUnacceptedInvitee(userId: string): Promise<"done" | "failed" | "not_set_up"> {
  const db = adminClient();
  if (!db) return "not_set_up";
  const { error } = await db.auth.admin.deleteUser(userId);
  if (!error) return "done";
  console.warn(`Unaccepted login delete failed: ${error.code ?? error.status}`); // never the id
  return "failed";
}
