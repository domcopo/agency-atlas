import { Lock } from "lucide-react";
import type { Metadata } from "next";
import { GlassCard } from "@/components/cards/GlassCard";
import { PageHeader, SectionTitle } from "@/components/shell/PageHeader";
import { getUsage } from "@/lib/data-source";
import { ROLE_LABELS } from "@/lib/team";
import { USAGE_LABEL } from "@/lib/usage";

export const metadata: Metadata = { title: "Usage" };

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

const roleLabel = (role: string | null) => (role && role in ROLE_LABELS ? ROLE_LABELS[role as keyof typeof ROLE_LABELS] : null);

// Owner only (0050, docs/USAGE_TRACKING_PLAN.md). Everyone else gets the owner-only note; the
// database returns them nothing anyway. Shows areas opened, never addresses or anything typed.
export default async function UsagePage() {
  const usage = await getUsage();
  if (!usage) {
    return (
      <>
        <PageHeader title="Usage" backHref="/account" backLabel="Account" />
        <div className="glass flex gap-3 rounded-3xl p-4 text-sm">
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-faint" />
          <p className="text-muted">Usage is visible to the owner only.</p>
        </div>
      </>
    );
  }
  return (
    <div className="lg:max-w-4xl">
      <PageHeader title="Usage" subtitle="Who uses Atlas and which areas, last 30 days. Owner only." backHref="/account" backLabel="Account" />
      {usage.status === "needs_0050" ? (
        <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">
          Usage needs database update 0050 first (supabase/migrations/0050_usage_events.sql). Nothing is recorded until then.
        </p>
      ) : usage.status === "error" ? (
        <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">Couldn&apos;t load usage. Reload the page in a minute.</p>
      ) : (
        <>
          <SectionTitle aside={<span className="text-xs text-faint">{usage.summary.people.length}</span>}>By person</SectionTitle>
          <div className="space-y-2.5">
            {usage.summary.people.map((p) => (
              <GlassCard key={p.userId} padding="tight">
                <p className="font-semibold">
                  {p.name}
                  {roleLabel(p.role) && <span className="ml-1.5 text-xs font-normal text-faint">{roleLabel(p.role)}</span>}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Last seen: {p.lastSeen ? when(p.lastSeen) : "not in the last 30 days"} · Days active: {p.daysActive} of {usage.days}
                </p>
                {p.top.length > 0 && (
                  <p className="mt-0.5 text-xs text-muted">
                    Most used: {p.top.map((t) => `${USAGE_LABEL[t.feature]} (${t.visits})`).join(", ")}
                  </p>
                )}
              </GlassCard>
            ))}
          </div>

          <SectionTitle aside={<span className="text-xs text-faint">{usage.summary.totalVisits} visits</span>}>By area</SectionTitle>
          {usage.summary.features.length === 0 ? (
            <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">No visits recorded in the last 30 days yet.</p>
          ) : (
            <GlassCard padding="tight">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-faint">
                    <th scope="col" className="py-1.5 font-medium">Area</th>
                    <th scope="col" className="py-1.5 text-right font-medium">Visits</th>
                    <th scope="col" className="py-1.5 text-right font-medium">People</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.summary.features.map((f) => (
                    <tr key={f.feature} className="border-t border-line">
                      <td className="py-1.5">{USAGE_LABEL[f.feature]}</td>
                      <td className="py-1.5 text-right tabular-nums">{f.visits}</td>
                      <td className="py-1.5 text-right tabular-nums">{f.people}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </GlassCard>
          )}

          <p className="mt-3 px-1 text-[11px] text-faint">
            A visit is one area opened; the same person and area count once per 10 minutes. Atlas records only the area&apos;s name,
            who and when: never page addresses, client names or anything typed. Source: Atlas usage log (0050), real data.
            {usage.capped && " Showing the first 50,000 visits only."}
          </p>
        </>
      )}
    </div>
  );
}
