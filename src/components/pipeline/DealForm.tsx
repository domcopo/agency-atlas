"use client";

// The deal on a prospect: offers (Website $97 · SEO $297 · Google Ads $1,500), next
// follow-up date; the owner may also set the monthly value; owner/managers the county.
// The server and database check who may change what.

import { useActionState } from "react";
import { saveDeal } from "@/app/actions";
import { formatMonthly, SALES_OFFERS } from "@/lib/offers";

const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-white/5 px-3 text-sm text-ink";
const tone = { teal: "has-[:checked]:border-teal/60 has-[:checked]:bg-teal/10", violet: "has-[:checked]:border-violet/60 has-[:checked]:bg-violet/10", amber: "has-[:checked]:border-amber/60 has-[:checked]:bg-amber/10" } as const;

export function DealForm({
  prospectId,
  offers,
  nextFollowUp,
  monthlyOverrideUsd,
  county,
  role,
}: {
  prospectId: string;
  offers: string[];
  nextFollowUp: string | null;
  monthlyOverrideUsd: number | null;
  county: string | null;
  role: string;
}) {
  const [state, action, pending] = useActionState(saveDeal, undefined);
  const lead = role === "owner" || role === "manager";
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="prospectId" value={prospectId} />
      <fieldset>
        <legend className="text-xs text-muted">Offers</legend>
        <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {SALES_OFFERS.map((o) => (
            <label key={o.id} className={`pressable flex min-h-12 items-center gap-3 rounded-xl border border-line bg-white/5 px-3 text-sm ${tone[o.color]}`}>
              <input type="checkbox" name="offer" value={o.id} defaultChecked={offers.includes(o.id)} className="size-5 accent-violet" />
              <span className="min-w-0 flex-1 font-semibold">{o.label}</span>
              <span className="text-xs text-muted">{formatMonthly(o.monthlyUsd)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className={`grid grid-cols-1 gap-3 ${lead ? "sm:grid-cols-3" : ""}`}>
        <label className="block text-xs text-muted">
          Next follow-up
          <input type="date" name="nextFollowUp" defaultValue={nextFollowUp ?? ""} className={field} />
        </label>
        {role === "owner" && (
          <label className="block text-xs text-muted">
            Monthly value ($, blank = list prices)
            <input type="number" name="monthlyUsd" min={0} max={100000} step="1" defaultValue={monthlyOverrideUsd ?? ""} className={field} />
          </label>
        )}
        {lead && (
          <label className="block text-xs text-muted">
            County
            <input name="county" maxLength={40} defaultValue={county ?? ""} placeholder="e.g. Mahoning" className={field} />
          </label>
        )}
      </div>
      <button type="submit" disabled={pending} className="pressable min-h-12 w-full rounded-xl bg-violet-deep text-sm font-semibold disabled:opacity-60">
        {pending ? "Saving…" : "Save deal"}
      </button>
      {state?.ok && <p role="status" className="text-xs text-lime">Saved.</p>}
      {state?.error && <p role="alert" className="text-xs text-rose">{state.error}</p>}
    </form>
  );
}
