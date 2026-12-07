import { UserX } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/app/actions";
import { getMember, usesDatabase } from "@/lib/data-source";

export const metadata: Metadata = { title: "No access" };

// Signed in (with two-factor) but not on the team list. Outside the app frame on purpose,
// so it can't loop back through it. Team members are sent Home.
export default async function NoAccessPage() {
  if (!usesDatabase()) redirect("/");
  if (await getMember()) redirect("/");
  return (
    <main className="mx-auto flex min-h-[80dvh] max-w-sm flex-col justify-center px-4">
      <div className="glass rounded-3xl p-6">
        <span className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-amber/15 text-amber">
          <UserX aria-hidden className="size-5" />
        </span>
        <h1 className="font-display text-2xl font-bold">Signed in, but not on the team list</h1>
        <p className="mt-1 text-sm text-muted">
          Your login works, but it isn&apos;t linked to the team, so Atlas shows nothing. Ask the owner to add you (or to check your invite).
        </p>
        <form action={signOut} className="mt-5">
          <button type="submit" className="pressable glass min-h-11 w-full rounded-2xl text-sm font-semibold">
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
