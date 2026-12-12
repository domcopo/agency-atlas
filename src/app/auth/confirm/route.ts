// GET /auth/confirm: the link in a team invite email (0044, docs/TEAM_ACCESS.md).
// The second (and last) route in Atlas. It accepts ONLY type=invite with a token_hash,
// asks Supabase to check it (that signs the person in, password only = aal1), then opens
// the "choose your password" step. It saves nothing and triggers nothing else.
//   bad input -> /login?link=bad · expired or used link -> /login?link=expired

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { notAPageVisit } from "@/lib/same-origin";
import { COOKIE_OPTIONS, createDatabaseClient, isDatabaseConfigured } from "@/lib/supabase/server";
import { WELCOME_COOKIE, WELCOME_MINUTES } from "@/lib/welcome";

export const dynamic = "force-dynamic";

const TOKEN_HASH = /^[A-Za-z0-9_-]{1,200}$/;

export async function GET(request: Request): Promise<Response> {
  if (!isDatabaseConfigured()) redirect("/");
  // Opened from an email, so there is no Origin to check (docs/GHL_EMBED_PLAN.md). Only a
  // person opening the link in a tab counts; another site's image, fetch or frame is turned
  // away before the one-time token is used.
  if (notAPageVisit(request)) redirect("/login?link=bad");
  const params = new URL(request.url).searchParams;
  const tokenHash = params.get("token_hash") ?? "";
  if (params.get("type") !== "invite" || !TOKEN_HASH.test(tokenHash)) redirect("/login?link=bad");

  const db = await createDatabaseClient();
  const { error } = await db.auth.verifyOtp({ type: "invite", token_hash: tokenHash });
  if (error) {
    console.warn(`Invite link refused: ${error.code ?? error.status}`); // never the token
    redirect("/login?link=expired");
  }
  (await cookies()).set(WELCOME_COOKIE, "1", { ...COOKIE_OPTIONS, maxAge: WELCOME_MINUTES * 60 });
  redirect("/welcome");
}
