import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GlassCard } from "@/components/cards/GlassCard";
import { TeamInviteControls, TeamInviteForm, TeamMemberControls } from "@/components/forms/TeamForms";
import { PageHeader, SectionTitle } from "@/components/shell/PageHeader";
import { getTeamSetup } from "@/lib/data-source";
import { canManageMember, ROLE_LABELS } from "@/lib/team";

export const metadata: Metadata = { title: "Team" };

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }) : null;

// Owner only (0044 + 0045). Everyone else goes back to Account; the database refuses them anyway.
export default async function TeamPage() {
  const setup = await getTeamSetup();
  if (!setup) redirect("/account");
  return (
    <div className="lg:max-w-4xl">
      <PageHeader title="Team" subtitle="Add people, change roles, remove access. Owner only." backHref="/account" backLabel="Account" />
      {setup.status === "needs_0044" ? (
        <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">
          The Team page needs database update 0044 first (supabase/migrations/0044_team_invites.sql). Until then, add people the SQL way in docs/TEAM_ACCESS.md.
        </p>
      ) : setup.status === "error" ? (
        <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">Couldn&apos;t load the team. Reload the page in a minute.</p>
      ) : (
        <>
          <SectionTitle>Add a team member</SectionTitle>
          {setup.needs0045 ? (
            <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">
              Inviting needs database update 0045 first (supabase/migrations/0045_team_accept_and_return.sql). Changing roles and removing people still work.
            </p>
          ) : (
            <GlassCard>
              <TeamInviteForm freeStaff={setup.freeStaff} />
            </GlassCard>
          )}

          <SectionTitle aside={<span className="text-xs text-faint">{setup.members.length}</span>}>Team members</SectionTitle>
          <div className="space-y-2.5">
            {setup.members.map((m) => {
              const current = m.staffId ? { id: m.staffId, name: m.staffName ?? "Work profile", job: "" } : null;
              const manageable = canManageMember({ userId: m.userId, role: m.role }, setup.me);
              return (
                <GlassCard key={m.userId} padding="tight">
                  <p className="font-semibold">
                    {m.name}
                    {m.userId === setup.me && <span className="ml-1.5 text-xs font-normal text-faint">(you)</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {ROLE_LABELS[m.role]}
                    {(m.staffName || m.role === "developer" || m.role === "manager") && ` · Work profile: ${m.staffName ?? "none"}`}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    Two-factor: <span className={m.twoFactorOn ? "text-lime" : "text-amber"}>{m.twoFactorOn ? "on" : "not set up"}</span> · Last sign-in: {when(m.lastSignInAt) ?? "never"}
                  </p>
                  {manageable && <TeamMemberControls userId={m.userId} name={m.name} role={m.role} current={current} freeStaff={setup.freeStaff} />}
                </GlassCard>
              );
            })}
          </div>

          <SectionTitle>Invites</SectionTitle>
          {setup.invites.length === 0 ? (
            <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">No invites yet.</p>
          ) : (
            <GlassCard padding="tight">
              <ul className="divide-y divide-line">
                {setup.invites.map((i) => (
                  <li key={i.email} className="py-2 text-sm">
                    <p className="font-semibold">{i.name}</p>
                    <p className="break-all text-xs text-muted">{i.email}</p>
                    <p className="text-xs text-muted">
                      {ROLE_LABELS[i.role]} · Sent {when(i.sentAt)} ·{" "}
                      {i.usedAt ? <span className="text-lime">Joined {when(i.usedAt)}</span> : <span className="text-amber">Waiting</span>}
                    </p>
                    {!i.usedAt && !setup.needs0045 && <TeamInviteControls email={i.email} name={i.name} />}
                  </li>
                ))}
              </ul>
            </GlassCard>
          )}
          <p className="mt-2 px-1 text-[11px] text-faint">
            &ldquo;Waiting&rdquo; = they haven&apos;t opened the email link yet, so they have no access. &ldquo;Joined&rdquo; = they accepted and are on the team; check
            Two-factor and Last sign-in above. &ldquo;Send again&rdquo; sends a fresh email (the old link stops working).
          </p>
        </>
      )}
    </div>
  );
}
