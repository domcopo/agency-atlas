// The ONLY place that reads the Supabase settings and creates a database client.
//
// - Server only. Settings have no NEXT_PUBLIC_ prefix, so they never reach the browser.
// - Uses the PUBLISHABLE key plus the signed-in person's session. That means every
//   query runs AS that person, and the database's row-level security decides what
//   they can see. This file refuses admin ("secret") keys. The ONE exception in the app is
//   src/lib/supabase/admin.ts (team invites and sign-in blocks only, 0044), which reads
//   its own setting and is imported only by src/app/actions.ts.
// - When the settings are missing, the app stays in local mode (private file or demo).

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";
import { asMemberRole, type MemberRole } from "@/lib/roles";

let warned = false;
/** Logs (this Mac only) why the settings were refused. Never logs the values. */
function refuse(reason: string): null {
  if (!warned) console.warn(`Database settings refused: ${reason}`);
  warned = true;
  return null;
}

function settings(): { url: string; key: string } | null {
  // Supabase pages sometimes copy the address with extras ("/" or "/rest/v1/").
  // Keep only the project's base address; anything else is refused below.
  const url = process.env.SUPABASE_URL?.trim()
    .replace(/\/+$/, "")
    .replace(/\/(rest|auth)\/v1$/, "");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url && !key) return null; // not set up: local mode, nothing to report
  if (!url) return refuse("SUPABASE_URL line is missing or empty");
  if (!key) return refuse("SUPABASE_PUBLISHABLE_KEY line is missing or empty");
  // Only accept a Supabase project address (or a local one for development).
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) && !/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) {
    const hint = /^["']/.test(url) ? "has quote marks" : url.endsWith("/") ? "ends with a slash" : !url.startsWith("https://") ? "doesn't start with https://" : "isn't in the form https://<id>.supabase.co";
    return refuse(`SUPABASE_URL ${hint}`);
  }
  // Refuse admin keys outright, even if someone pastes one by mistake.
  if (key.startsWith("sb_secret_")) return refuse("that's the SECRET key; use the publishable key");
  // Older-style keys are tokens that name their role inside; only "anon" is allowed.
  if (key.startsWith("eyJ")) {
    try {
      const role = JSON.parse(Buffer.from(key.split(".")[1] ?? "", "base64url").toString("utf8")).role;
      if (role !== "anon") return refuse("that's an admin key; use the publishable key");
    } catch {
      return refuse("the key couldn't be read");
    }
  } else if (!key.startsWith("sb_publishable_")) {
    return refuse(/^["']/.test(key) ? "SUPABASE_PUBLISHABLE_KEY has quote marks" : "SUPABASE_PUBLISHABLE_KEY doesn't start with sb_publishable_");
  }
  return { url, key };
}

export function isDatabaseConfigured(): boolean {
  return settings() !== null;
}

/** Settings for the sign-in check in src/proxy.ts (which can't use next/headers). */
export function databaseSettings() {
  return settings();
}

/** Hosted on Vercel (HTTPS). Off on this computer's plain http://127.0.0.1:3200. */
const HOSTED = process.env.VERCEL === "1";

/**
 * Sign-in cookie rules (also used by Atlas's own server cookies: preview, Home layout,
 * welcome). httpOnly: page scripts can never read the session (the browser never talks to
 * Supabase directly).
 *
 * Hosted, Atlas also opens inside HighLevel as a Custom Page (an iframe on HighLevel's
 * site, docs/GHL_EMBED_PLAN.md). A cookie only reaches Atlas inside someone else's page when
 * it is SameSite=None + Secure, and Chrome keeps it only when it is also Partitioned (a
 * separate cookie jar per parent site: signing in inside HighLevel doesn't sign you in to
 * Atlas opened on its own, and the other way round). Writes are still protected: Next.js
 * refuses server actions whose Origin isn't Atlas itself.
 *
 * On this computer (plain http) Secure cookies would be dropped, so it stays SameSite=Lax
 * and not Secure, as before.
 */
export const COOKIE_OPTIONS = { httpOnly: true, path: "/", ...(HOSTED ? { sameSite: "none" as const, secure: true, partitioned: true } : { sameSite: "lax" as const, secure: false }) };

/**
 * The sign-in cookie's name. A new name (not Supabase's default "sb-<project>-auth-token")
 * because the old cookies are unpartitioned: the browser would keep them beside the new
 * partitioned ones under the same name and could send the stale one. With a new name the
 * old cookies are simply never read, and everyone signs in once after this change.
 */
export const AUTH_COOKIE_NAME = "atlas-auth";

/** Options for the Supabase clients: the rules above plus the sign-in cookie's name. */
export const AUTH_COOKIE_OPTIONS = { ...COOKIE_OPTIONS, name: AUTH_COOKIE_NAME };

/** A database client acting as the signed-in person. Shared within one request (React cache). */
export const createDatabaseClient = cache(async function createDatabaseClient() {
  const s = settings();
  if (!s) throw new Error("Database is not configured");
  const cookieStore = await cookies();
  return createServerClient(s.url, s.key, {
    cookieOptions: AUTH_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(toSet) {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, options);
        } catch {
          // Pages can't set cookies; src/proxy.ts refreshes the session instead.
        }
      },
    },
  });
});

/**
 * Two-factor status for the signed-in person: "enabled" (an authenticator app is set
 * up), "pending" (setup started, not confirmed) or "none".
 */
export async function getTwoFactorState(): Promise<"enabled" | "pending" | "none"> {
  if (!isDatabaseConfigured()) return "none";
  const db = await createDatabaseClient();
  const { data } = await db.auth.mfa.listFactors();
  if (data?.totp.length) return "enabled";
  return data?.all.some((f) => f.factor_type === "totp") ? "pending" : "none";
}

/** The signed-in person's id and role, or null. Verified by the database, not trusted from the browser. */
export async function getCurrentMember(): Promise<{ userId: string; name: string; role: MemberRole; staffId: string | null; ghlUserId: string | null } | null> {
  if (!isDatabaseConfigured()) return null;
  const db = await createDatabaseClient();
  const { data: claims } = await db.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return null;
  // staff_id links the login to a team member (0007); ghl_user_id to a GoHighLevel user (0020).
  // Before those setup steps, read without them.
  let data: Record<string, unknown> | null = null;
  for (const cols of ["display_name, role, staff_id, ghl_user_id", "display_name, role, staff_id", "display_name, role"]) {
    const res = await db.from("team_members").select(cols).eq("user_id", userId).maybeSingle();
    if (!res.error) {
      data = res.data as Record<string, unknown> | null;
      break;
    }
  }
  const role = asMemberRole(data?.role);
  if (!data || !role) return null;
  const staffId = typeof data.staff_id === "string" ? data.staff_id : null;
  const ghlUserId = typeof data.ghl_user_id === "string" ? data.ghl_user_id : null;
  return { userId, name: data.display_name as string, role, staffId, ghlUserId };
}

/**
 * The owner's dashboard read (0012), the ONE database call made without a signed-in
 * person. It runs as the signed-out role, which can't read any table; it can only
 * call public.owner_summary_latest, which checks the key's fingerprint again,
 * rate-limits, records the call and returns the latest saved summary (totals only).
 * Returns null when the database refuses the key, "error" when it can't be reached.
 */
export async function readOwnerSummary(
  token: string,
): Promise<{ status: "ok"; publishedAt: string; content: unknown } | { status: "limited" | "no_snapshot" } | null | "error"> {
  const s = settings();
  if (!s) return "error";
  // No cookies in, none out: this client never has a session.
  const db = createServerClient(s.url, s.key, { cookies: { getAll: () => [], setAll: () => {} } });
  const { data, error } = await db.rpc("owner_summary_latest", { p_token: token });
  if (error) {
    console.warn(`Owner summary read refused: ${error.code}`);
    return "error";
  }
  const r = data as { status?: string; published_at?: string; content?: unknown } | null;
  if (!r) return null;
  if (r.status === "ok" && typeof r.published_at === "string") return { status: "ok", publishedAt: r.published_at, content: r.content };
  if (r.status === "limited" || r.status === "no_snapshot") return { status: r.status };
  return "error";
}
