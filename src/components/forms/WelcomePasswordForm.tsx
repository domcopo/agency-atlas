"use client";

// First sign-in from a team invite: choose a password. Sent straight to Supabase over
// HTTPS; never stored or logged by this app. Next step: two-factor.

import { useActionState } from "react";
import { setFirstPassword } from "@/app/actions";
import { TEAM_RULES } from "@/lib/team";

const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-white/5 px-3 text-sm text-ink";

export function WelcomePasswordForm() {
  const [state, action, pending] = useActionState(setFirstPassword, undefined);
  return (
    <form action={action} className="mt-4 space-y-2.5">
      <label className="block text-xs text-muted">
        New password (12+ characters)
        <input name="password" type="password" autoComplete="new-password" required minLength={TEAM_RULES.passwordMin} maxLength={TEAM_RULES.passwordMax} className={field} />
      </label>
      <label className="block text-xs text-muted">
        Type it again
        <input name="confirm" type="password" autoComplete="new-password" required minLength={TEAM_RULES.passwordMin} maxLength={TEAM_RULES.passwordMax} className={field} />
      </label>
      <button type="submit" disabled={pending} className="pressable min-h-11 w-full rounded-xl bg-violet-deep text-sm font-semibold disabled:opacity-60">
        {pending ? "Saving…" : "Save password and continue"}
      </button>
      {state?.error && <p role="alert" className="text-xs text-rose">{state.error}</p>}
    </form>
  );
}
