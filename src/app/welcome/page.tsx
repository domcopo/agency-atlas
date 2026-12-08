import { KeyRound } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "@/app/actions";
import { WelcomePasswordForm } from "@/components/forms/WelcomePasswordForm";
import { getTwoFactorStatus, usesDatabase } from "@/lib/data-source";
import { WELCOME_COOKIE } from "@/lib/welcome";

export const metadata: Metadata = { title: "Welcome" };

// First sign-in from a team invite (0044). Opens only with the short-lived cookie that
// /auth/confirm sets, and only before two-factor is set up; otherwise straight to /mfa.
export default async function WelcomePage() {
  if (!usesDatabase()) redirect("/");
  const hasCookie = (await cookies()).has(WELCOME_COOKIE);
  if (!hasCookie || (await getTwoFactorStatus()) === "enabled") redirect("/mfa");
  return (
    <main className="mx-auto flex min-h-[80dvh] max-w-sm flex-col justify-center px-4">
      <div className="glass rounded-3xl p-6">
        <span className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-violet/15 text-violet">
          <KeyRound aria-hidden className="size-5" />
        </span>
        <p className="text-xs font-semibold uppercase tracking-wide text-faint">Step 1 of 2</p>
        <h1 className="font-display text-2xl font-bold">Choose your password</h1>
        <p className="mt-1 text-sm text-muted">Welcome to Atlas. Next you&apos;ll set up two-factor on your phone.</p>
        <WelcomePasswordForm />
        <form action={signOut} className="mt-4 text-center">
          <button type="submit" className="min-h-11 text-xs text-faint underline">
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
