// One audit request (docs/AUDIT_REQUESTS_PLAN.md, 0043): the brief to copy into the Claude
// Project, who runs it, the status buttons, the Drive link and Claude's reply, and, for the
// person who asked, "Use these numbers" (the normal Attach results check). "Not found" unless
// the database lets this person read it.

import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { moveAuditRequest } from "@/app/actions";
import { AttachResults } from "@/components/audit/AttachResults";
import { AssignRequestForm, RequestWorkForm } from "@/components/audit/requests/RequestForms";
import { STATUS_TONE } from "@/components/audit/requests/RequestList";
import { CopyButton } from "@/components/cards/CopyButton";
import { Pill } from "@/components/labels/labels";
import { PageHeader, SectionTitle } from "@/components/shell/PageHeader";
import { RoleNotice } from "@/components/shell/RoleNotice";
import { requestMoves, STATUS_LABEL, type RequestMove } from "@/lib/audit/request";
import { getAuditRequest, getMember, getSavedAudit, getTeam, usesDatabase } from "@/lib/data-source";
import { formatShortDate } from "@/lib/format";
import { isLead } from "@/lib/roles";

export const metadata: Metadata = { title: "Audit request" };

const MOVE_LABEL: Record<RequestMove, string> = {
  start: "Start",
  hand_back: "Put back to Requested",
  ready: "Mark ready",
  redo: "Reopen (needs more work)",
  sent: "Mark sent to the prospect",
  cancel: "Cancel request",
};

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) : null);

export default async function AuditRequestPage({ params }: { params: Promise<{ id: string }> }) {
  if (!usesDatabase()) notFound();
  const me = await getMember();
  if (!me || (!isLead(me.role) && me.role !== "sales" && me.role !== "developer")) return <RoleNotice title="Audit request" />;
  const r = await getAuditRequest((await params).id);
  if (!r) notFound();
  const lead = isLead(me.role);
  const isAsker = r.requestedBy === me.userId;
  const isAssignee = !!r.assignedStaff && r.assignedStaff === me.staffId;
  const moves = requestMoves({ role: me.role, isAsker, isAssignee }, { status: r.status, assigned: !!r.assignedStaff, hasLink: !!r.resultUrl });
  const open = r.status === "requested" || r.status === "in_progress" || r.status === "ready";
  const canWork = open && (lead || (me.role === "developer" && isAssignee));
  const canUseNumbers = !!r.resultsText && (r.status === "ready" || r.status === "sent") && (lead || (me.role === "sales" && isAsker));
  const [audit, team] = await Promise.all([me.role === "developer" ? Promise.resolve(null) : getSavedAudit(r.auditId), lead ? getTeam() : Promise.resolve({ members: [] })]);
  const people = team.members.map((m) => ({ id: m.id, name: m.name }));
  const dev = me.role === "developer";

  const facts: [string, string][] = [
    ["Status", STATUS_LABEL[r.status]],
    ["Due", formatShortDate(r.dueOn)],
    ["Runs it", r.assignedName ?? "Nobody assigned yet"],
    ["Asked by", r.requestedByName ?? "A teammate"],
    ["Asked", when(r.createdAt) ?? ""],
    ...(r.readyAt ? ([["Ready", when(r.readyAt)!]] as [string, string][]) : []),
    ...(r.sentAt ? ([["Sent", when(r.sentAt)!]] as [string, string][]) : []),
  ];

  return (
    <div className="@container">
      <PageHeader title={r.title} subtitle="Full audit request" backHref="/audits/requests" backLabel="Audit requests" />
      <div className="@3xl:grid @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @3xl:items-start @3xl:gap-6">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap gap-1.5">
            <Pill color={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Pill>
            {r.hasResults && <Pill color="teal">Numbers attached</Pill>}
            {r.resultsUsed && <Pill color="lime">Numbers in the audit</Pill>}
          </div>

          {r.resultUrl && (
            <a href={r.resultUrl} target="_blank" rel="noopener noreferrer" className="pressable mb-3 inline-flex min-h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-violet-deep text-sm font-semibold">
              <ExternalLink aria-hidden className="size-4" /> Open the finished audit (Google Drive)
            </a>
          )}

          <div className="glass rounded-3xl p-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {facts.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted">{k}</dt>
                  <dd className="min-w-0 break-words">{v}</dd>
                </div>
              ))}
            </dl>
            {r.note && <p className="mt-3 border-t border-line pt-2 text-xs text-muted">Note: {r.note}</p>}
            {audit && (
              <Link href={`/audits/${audit.id}`} className="mt-3 block border-t border-line pt-2 text-sm font-semibold text-violet">
                Open the saved audit in Atlas
              </Link>
            )}
          </div>

          {moves.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {moves.map((m) => (
                <form key={m} action={moveAuditRequest}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="move" value={m} />
                  <button
                    type="submit"
                    className={
                      m === "cancel" || m === "hand_back" || m === "redo"
                        ? "pressable min-h-11 rounded-xl border border-line px-4 text-sm font-semibold text-muted"
                        : "pressable min-h-11 rounded-xl bg-violet-deep px-4 text-sm font-semibold"
                    }
                  >
                    {MOVE_LABEL[m]}
                  </button>
                </form>
              ))}
            </div>
          )}
          {r.status === "in_progress" && canWork && !r.resultUrl && <p className="mt-2 text-[11px] text-faint">Add the Drive link below to mark it ready.</p>}

          {lead && open && r.status !== "ready" && (
            <>
              <SectionTitle>Assign</SectionTitle>
              <div className="glass rounded-3xl p-4">
                <AssignRequestForm id={r.id} people={people} assigned={r.assignedStaff} dueOn={r.dueOn} />
                <p className="mt-2 text-[11px] text-faint">Only people whose login is linked to their team profile can take requests. They need their own access to the Claude Project and Semrush.</p>
              </div>
            </>
          )}

          {canUseNumbers && audit && (
            <>
              <SectionTitle>Use these numbers</SectionTitle>
              <p className="mb-2 text-[11px] text-faint">Fills this audit&apos;s pages in Atlas from Claude&apos;s reply. Check first: every figure is checked before it&apos;s saved.</p>
              <AttachResults id={audit.id} attachedOn={audit.dataRetrieved} initial={r.resultsText ?? ""} requestId={r.id} />
            </>
          )}
        </div>

        <div className="mt-4 min-w-0 @3xl:mt-0">
          <SectionTitle>Brief for the Claude Project</SectionTitle>
          <div className="glass rounded-3xl p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-muted">
                {dev || lead ? "Copy this into your Claude Project (with Semrush and DataForSEO connected) and attach the reference audit PDF there. " : "This is what the person running it copies into the Claude Project. "}
                Atlas never sends it anywhere.
              </p>
              <CopyButton text={r.brief} label="Copy the brief" />
            </div>
            <details className="mt-2">
              <summary className="pressable flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-violet">Show the brief</summary>
              <pre className="mt-1 max-h-[28rem] overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-black/20 p-3 text-[11.5px] leading-relaxed text-muted">{r.brief}</pre>
            </details>
          </div>

          {canWork && (
            <>
              <SectionTitle>Finished audit</SectionTitle>
              <div className="glass rounded-3xl p-4">
                <RequestWorkForm id={r.id} resultUrl={r.resultUrl} resultsText={r.resultsText} canReady={r.status === "in_progress"} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
