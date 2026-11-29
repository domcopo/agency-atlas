"use client";

// Audit requests (docs/AUDIT_REQUESTS_PLAN.md): the small forms. Every save is checked again on
// the server and by the database; these only collect what was typed. Nothing is sent anywhere.

import Link from "next/link";
import { useActionState } from "react";
import { assignAuditRequest, requestAudit, saveAuditRequestWork, saveProjectPrompt } from "@/app/actions";
import { PROJECT_PROMPT_MAX } from "@/lib/audit/project-prompt";
import { REQUEST_LIMITS } from "@/lib/audit/request";

const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-white/5 px-3 text-sm text-ink placeholder:text-faint";
const label = "block text-xs text-muted";
const button = "pressable min-h-11 rounded-xl bg-violet-deep px-4 text-sm font-semibold disabled:opacity-60";

export interface Person {
  id: string;
  name: string;
}

function Status({ state }: { state: { error?: string; ok?: boolean } | undefined }) {
  if (state?.error) return <p role="alert" className="text-xs text-rose">{state.error}</p>;
  if (state?.ok) return <p role="status" className="text-xs text-lime">Saved.</p>;
  return null;
}

/** "Request full audit" on a saved SEO audit. people = [] for salespeople (a lead assigns). */
export function RequestAuditForm({ auditId, people, defaultDue }: { auditId: string; people: Person[]; defaultDue: string }) {
  const [state, action, pending] = useActionState(requestAudit, undefined);
  if (state?.ok && state.id)
    return (
      <p role="status" className="text-sm text-lime">
        Requested.{" "}
        <Link href={`/audits/requests/${state.id}`} className="font-semibold text-violet">
          Open the request
        </Link>
      </p>
    );
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="auditId" value={auditId} />
      <div className="grid gap-2 sm:grid-cols-2">
        {people.length > 0 && (
          <label className={label}>
            Who runs it
            <select name="assignedStaff" defaultValue="" className={field}>
              <option value="">Decide later</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={label}>
          Due
          <input type="date" name="dueOn" defaultValue={defaultDue} className={field} />
        </label>
      </div>
      <label className={label}>
        Note <span className="text-faint">(optional; no emails or phone numbers)</span>
        <textarea name="note" maxLength={REQUEST_LIMITS.note} rows={2} placeholder="e.g. They mostly buy inherited houses; meeting Thursday" className={`${field} py-2`} />
      </label>
      {people.length === 0 && <p className="text-[11px] text-faint">The owner or a manager picks who runs it. You&apos;ll get a notice when it&apos;s ready.</p>}
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Saving…" : "Request full audit"}
      </button>
      <Status state={state} />
    </form>
  );
}

/** The person running it: the Drive link, Claude's reply (optional), and "mark ready". */
export function RequestWorkForm({ id, resultUrl, resultsText, canReady }: { id: string; resultUrl: string | null; resultsText: string | null; canReady: boolean }) {
  const [state, action, pending] = useActionState(saveAuditRequestWork, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <label className={label}>
        Google Drive link to the finished audit
        <input name="resultUrl" type="url" inputMode="url" autoCapitalize="none" spellCheck={false} defaultValue={resultUrl ?? ""} placeholder="https://drive.google.com/…" className={field} />
      </label>
      <p className="text-[11px] text-faint">Share the file with the agency only, unless it&apos;s going to the prospect.</p>
      <label className={label}>
        Claude&apos;s ATLAS-RESULTS reply <span className="text-faint">(optional: lets Atlas fill its own pages)</span>
        <textarea name="results" rows={4} maxLength={REQUEST_LIMITS.results} defaultValue={resultsText ?? ""} placeholder="Paste Claude's last message (it ends with ATLAS-RESULTS v1 and a json block)" className={`${field} py-2 font-mono text-[11.5px]`} />
      </label>
      {canReady && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="ready" className="size-5 accent-violet" /> Mark it ready (the requester gets a notice)
        </label>
      )}
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Saving…" : "Save"}
      </button>
      <Status state={state} />
    </form>
  );
}

/** Owner and managers: who runs it and the due date. */
export function AssignRequestForm({ id, people, assigned, dueOn }: { id: string; people: Person[]; assigned: string | null; dueOn: string }) {
  const [state, action, pending] = useActionState(assignAuditRequest, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={label}>
          Who runs it
          <select name="assignedStaff" defaultValue={assigned ?? ""} className={field}>
            <option value="">Nobody yet</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Due
          <input type="date" name="dueOn" defaultValue={dueOn} className={field} />
        </label>
      </div>
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Saving…" : "Save"}
      </button>
      <Status state={state} />
    </form>
  );
}

/** Owner: the master prompt every brief starts with. */
export function ProjectPromptForm({ prompt, isStarter }: { prompt: string; isStarter: boolean }) {
  const [state, action, pending] = useActionState(saveProjectPrompt, undefined);
  return (
    <form action={action} className="space-y-2">
      <p className="text-sm font-semibold">Audit prompt (Claude Project)</p>
      <p className="text-[11px] text-faint">
        Every audit request&apos;s brief starts with this, then that audit&apos;s details and the plan prices above. {isStarter ? "Showing the starter copy (not saved yet)." : "Your saved version."} Clear the box and save to go back to the starter.
      </p>
      <textarea name="prompt" rows={10} maxLength={PROJECT_PROMPT_MAX} defaultValue={prompt} className={`${field} py-2 font-mono text-[11.5px]`} aria-label="Audit prompt" />
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Saving…" : "Save prompt"}
      </button>
      <Status state={state} />
    </form>
  );
}
