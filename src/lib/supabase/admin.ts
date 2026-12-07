// The ONE place Atlas uses the Supabase secret (admin) key. Two jobs only:
//   1. send a team invite email (sendTeamInvite), and
//   2. block or unblock a login's sign-in (blockSignIn), when the owner removes someone
//      or adds them back.
// Imported only by src/app/actions.ts, and only AFTER the owner's database step
// (team_invites insert/read, team_members delete) has passed the database's owner +
// two-factor rules. Pinned by tests/guardrails.test.ts.
// Key: Vercel env (marked Sensitive), never a browser-visible (NEXT_PUBLIC) variable, never logged.

import { createServerClient } from "@supabase/ssr";
import { databaseSettings } from "@/lib/supabase/server";

export type InviteResult = "sent" | "already_has_login" | "failed" | "not_set_up";

function adminClient() {
  const url = databaseSettings()?.url;
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key?.startsWith("sb_secret_")) return null;
  // No cookies in or out: this client never acts as a signed-in person.
  return createServerClient(url, key, { cookies: { getAll: () => [], setAll: () => {} } });
}

/** Supabase creates the user (the 0044 trigger links them) and sends the invite email. */
export async function sendTeamInvite(email: string): Promise<InviteResult> {
  const db = adminClient();
  const site = process.env.SITE_URL?.trim().replace(/\/+$/, "");
  if (!db || !site) return "not_set_up";
  const { error } = await db.auth.admin.inviteUserByEmail(email, { redirectTo: `${site}/auth/confirm` });
  if (!error) return "sent";
  if (error.code === "email_exists") return "already_has_login";
  console.warn(`Team invite failed: ${error.code ?? error.status}`); // never the email address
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
