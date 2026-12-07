"use client";

// Team page (0044 + 0045, owner only): invite a person, send an invite again or cancel it,
// change someone's role, remove someone. These are just the buttons: every action re-checks
// the owner on the server, and the database's rules decide (owner + two-factor, never your
// own row or an owner row).

import { useActionState, useState } from "react";
import { cancelTeamInvite, changeTeamRole, inviteTeamMember, removeTeamMember } from "@/app/actions";
import { INVITE_ROLES, JOB_LABELS, needsStaff, ROLE_LABELS, STAFF_JOBS, TEAM_RULES, type InviteRole } from "@/lib/team";

const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-white/5 px-3 text-sm text-ink";
const btn = "pressable min-h-11 rounded-xl border border-line bg-white/5 px-4 text-sm font-semibold";
const primary = "pressable min-h-11 rounded-xl bg-violet-deep px-4 text-sm font-semibold disabled:opacity-60";

type Staff = { id: string; name: string; job: string };
const jobLabel = (job: string) => (JOB_LABELS as Record<string, string>)[job] ?? job;

function Result({ state }: { state: { error?: string; ok?: string } | undefined }) {
  if (state?.ok) return <p role="status" className="text-xs text-lime">{state.ok}</p>;
  if (state?.error) return <p role="alert" className="text-xs text-rose">{state.error}</p>;
  return null;
}

/**
 * Work profile for developers and managers (sales and VAs have none, so this isn't shown).
 * Default: automatic (an unlinked work profile with the same name as their display name,
 * or a new one). Advanced: pick a different one, or a new one with its own name and job.
 */
function WorkProfile({ staff, value, onChange, current }: { staff: Staff[]; value: string; onChange: (v: string) => void; current?: Staff | null }) {
  return (
    <div className="rounded-2xl border border-line p-3">
      <p className="text-xs text-muted">
        Work profile: {current ? <span className="font-semibold text-ink">{current.name}</span> : "automatic"}
      </p>
      <p className="mt-0.5 text-[11px] text-faint">
        {current
          ? "Their work orders and My Work follow this profile."
          : "Atlas links the work profile with the same name as their display name, or creates one. Developers see only their own work through it."}
      </p>
      <details className="mt-2" open={value !== ""}>
        <summary className="cursor-pointer text-xs font-semibold text-muted">Advanced: link to a different work profile</summary>
        <label className="mt-2 block text-xs text-muted">
          Work profile
          <select name="staff" value={value} onChange={(e) => onChange(e.target.value)} className={field}>
            <option value="">{current ? `Keep: ${current.name}` : "Automatic"}</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({jobLabel(s.job)})
              </option>
            ))}
            <option value="new">New work profile…</option>
          </select>
        </label>
        {value === "new" && (
          <div className="mt-2 space-y-2.5">
            <label className="block text-xs text-muted">
              Name on the work profile
              <input name="staffName" required maxLength={TEAM_RULES.staffNameMax} className={field} />
            </label>
            <label className="block text-xs text-muted">
              Job
              <select name="staffJob" defaultValue="seo_developer" className={field}>
                {STAFF_JOBS.map((j) => (
                  <option key={j} value={j}>
                    {JOB_LABELS[j]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </details>
    </div>
  );
}

/** Owner: invite a new team member by email. */
export function TeamInviteForm({ freeStaff }: { freeStaff: Staff[] }) {
  const [state, action, pending] = useActionState(inviteTeamMember, undefined);
  const [role, setRole] = useState<InviteRole>("sales");
  const [staff, setStaff] = useState("");
  return (
    <form action={action} className="space-y-2.5">
      <label className="block text-xs text-muted">
        Their email
        <input name="email" type="email" autoComplete="off" required maxLength={TEAM_RULES.emailMax} className={field} />
      </label>
      <label className="block text-xs text-muted">
        Display name (what Atlas calls them)
        <input name="name" required maxLength={TEAM_RULES.nameMax} className={field} />
      </label>
      <label className="block text-xs text-muted">
        Role
        <select name="role" value={role} onChange={(e) => { setRole(e.target.value as InviteRole); setStaff(""); }} className={field}>
          {INVITE_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </label>
      {needsStaff(role) && <WorkProfile staff={freeStaff} value={staff} onChange={setStaff} />}
      <button type="submit" disabled={pending} className={`${primary} w-full`}>
        {pending ? "Sending…" : "Send invite"}
      </button>
      <Result state={state} />
      <p className="text-[11px] text-faint">
        They get an email from Supabase, choose a password, then set up two-factor. They join the team when they accept. Someone you removed before gets their work profile back.
      </p>
    </form>
  );
}

/** Owner: a waiting invite. Send it again (a fresh email), or cancel it. */
export function TeamInviteControls({ email, name }: { email: string; name: string }) {
  const [sendState, send, sending] = useActionState(inviteTeamMember, undefined);
  const [cancelState, cancel, cancelling] = useActionState(cancelTeamInvite, undefined);
  const [asking, setAsking] = useState(false);
  if (cancelState?.ok) return <Result state={cancelState} />;
  return (
    <div className="mt-2 space-y-2">
      {asking ? (
        <form action={cancel} className="glass space-y-2 rounded-2xl border border-rose/30 p-3">
          <input type="hidden" name="email" value={email} />
          <p className="text-sm">
            Cancel the invite for <span className="font-semibold">{name}</span>? The link in their email stops working.
          </p>
          <div className="flex gap-2">
            <button type="submit" disabled={cancelling} className="pressable min-h-11 rounded-xl bg-rose/80 px-4 text-sm font-semibold text-[#fff] disabled:opacity-60">
              {cancelling ? "Cancelling…" : "Cancel invite"}
            </button>
            <button type="button" onClick={() => setAsking(false)} className={btn}>
              Keep it
            </button>
          </div>
          <Result state={cancelState} />
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <form action={send}>
            <input type="hidden" name="email" value={email} />
            <button type="submit" disabled={sending} className={`${btn} disabled:opacity-60`}>
              {sending ? "Sending…" : "Send again"}
            </button>
          </form>
          <button type="button" onClick={() => setAsking(true)} className="pressable min-h-11 rounded-xl px-2 text-xs font-semibold text-faint hover:text-rose">
            Cancel invite…
          </button>
        </div>
      )}
      <Result state={sendState} />
    </div>
  );
}

/** Owner: change one person's role (and work profile), or remove them. Two taps each. */
export function TeamMemberControls({ userId, name, role, current, freeStaff }: { userId: string; name: string; role: string; current: Staff | null; freeStaff: Staff[] }) {
  const [changeState, change, changing] = useActionState(changeTeamRole, undefined);
  const [removeState, remove, removing] = useActionState(removeTeamMember, undefined);
  const [nextRole, setNextRole] = useState<InviteRole>((INVITE_ROLES as readonly string[]).includes(role) ? (role as InviteRole) : "sales");
  const [staff, setStaff] = useState("");
  const [asking, setAsking] = useState<"none" | "change" | "remove">("none");
  const changed = nextRole !== role || staff !== "";
  const pickedName = staff === "new" ? "a new work profile" : freeStaff.find((s) => s.id === staff)?.name;

  if (removeState?.ok) return <Result state={removeState} />;
  return (
    <div className="mt-3 space-y-2.5">
      <form action={change} className="space-y-2.5">
        <input type="hidden" name="userId" value={userId} />
        <label className="block text-xs text-muted">
          Role
          <select name="role" value={nextRole} onChange={(e) => { setNextRole(e.target.value as InviteRole); setStaff(""); setAsking("none"); }} className={field}>
            {INVITE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </label>
        {needsStaff(nextRole) && <WorkProfile staff={freeStaff} value={staff} onChange={(v) => { setStaff(v); setAsking("none"); }} current={current} />}
        {asking === "change" ? (
          <div className="glass space-y-2 rounded-2xl border border-violet/30 p-3">
            <p className="text-sm">
              Change <span className="font-semibold">{name}</span> to {ROLE_LABELS[nextRole]}
              {pickedName ? `, work profile ${pickedName}` : ""}?
            </p>
            <div className="flex gap-2">
              <button type="submit" disabled={changing} className={primary}>
                {changing ? "Saving…" : "Yes, change"}
              </button>
              <button type="button" onClick={() => setAsking("none")} className={btn}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button type="button" disabled={!changed} onClick={() => setAsking("change")} className={`${btn} disabled:opacity-50`}>
            Change role…
          </button>
        )}
        <Result state={changeState} />
      </form>

      {asking === "remove" ? (
        <form action={remove} className="glass space-y-2 rounded-2xl border border-rose/30 p-3">
          <input type="hidden" name="userId" value={userId} />
          <p className="text-sm">
            Remove <span className="font-semibold">{name}</span>? They lose access immediately and can&apos;t sign in.
          </p>
          <p className="text-xs text-muted">
            Their sales target and spending caps are deleted. Their ideas, personal goals, check-ins and work history are kept. Invite the same email later to bring them back with their work profile.
          </p>
          <div className="flex gap-2">
            <button type="submit" disabled={removing} className="pressable min-h-11 rounded-xl bg-rose/80 px-4 text-sm font-semibold text-[#fff] disabled:opacity-60">
              {removing ? "Removing…" : "Remove"}
            </button>
            <button type="button" onClick={() => setAsking("none")} className={btn}>
              Keep them
            </button>
          </div>
          <Result state={removeState} />
        </form>
      ) : (
        <button type="button" onClick={() => setAsking("remove")} className="pressable min-h-11 rounded-xl px-2 text-xs font-semibold text-faint hover:text-rose">
          Remove…
        </button>
      )}
    </div>
  );
}
