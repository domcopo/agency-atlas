// Audit requests (docs/AUDIT_REQUESTS_PLAN.md): one list row per request. Plain text only.

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Pill, type Tone } from "@/components/labels/labels";
import type { AuditRequestView } from "@/lib/data-source";
import { STATUS_LABEL, type RequestStatus } from "@/lib/audit/request";
import { formatShortDate } from "@/lib/format";

export const STATUS_TONE: Record<RequestStatus, Tone> = {
  requested: "amber",
  in_progress: "sky",
  ready: "lime",
  sent: "neutral",
  cancelled: "neutral",
};

export function RequestList({ items, today, empty }: { items: AuditRequestView[]; today: string; empty: string }) {
  if (!items.length) return <p className="glass rounded-3xl px-4 py-3 text-sm text-muted">{empty}</p>;
  return (
    <ul className="glass divide-y divide-line overflow-hidden rounded-3xl">
      {items.map((r) => {
        const late = (r.status === "requested" || r.status === "in_progress") && r.dueOn < today;
        return (
          <li key={r.id}>
            <Link href={`/audits/requests/${r.id}`} className="pressable flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-semibold">{r.title}</span>
                  <Pill color={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Pill>
                  {late && <Pill color="rose">Late</Pill>}
                </span>
                <span className="mt-0.5 block text-[11.5px] text-muted">
                  Due {formatShortDate(r.dueOn)} · {r.assignedName ? `Runs it: ${r.assignedName}` : "Nobody assigned yet"}
                  {r.requestedByName ? ` · Asked by ${r.requestedByName}` : ""}
                </span>
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-faint" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
