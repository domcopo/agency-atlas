import { Lock } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/cards/SignInForm";
import { BrandLogo } from "@/components/shell/BrandLogo";
import { FrameSignInHelp } from "@/components/shell/FrameSignInHelp";
import { usesDatabase } from "@/lib/data-source";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ link?: string | string[] }> }) {
  // Without a database there is nothing to sign in to.
  if (!usesDatabase()) redirect("/");
  // From /auth/confirm (0044): a team invite link that was bad, expired or already used.
  const link = (await searchParams).link;
  const badLink = link === "expired" || link === "bad";
  return (
    <main className="mx-auto flex min-h-[80dvh] max-w-sm flex-col justify-center px-4">
      <div className="glass rounded-3xl p-6">
        <BrandLogo variant="full" className="mx-auto mb-5 w-52" priority />
        <h1 className="flex items-center gap-2 font-display text-xl font-bold">
          <Lock aria-hidden className="size-4 text-violet" /> Sign in
        </h1>
        <p className="mt-1 text-sm text-muted">Team members only. Accounts are added by the owner.</p>
        {badLink && (
          <p role="alert" className="mt-3 rounded-xl border border-amber/30 bg-amber/10 px-3 py-2 text-sm text-amber">
            That invite link has expired or was already used. Ask the owner for a new one.
          </p>
        )}
        <SignInForm />
        <FrameSignInHelp />
      </div>
    </main>
  );
}
