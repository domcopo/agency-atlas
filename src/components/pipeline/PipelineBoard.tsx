"use client";

// The pipeline board (docs/SALES_COMMAND_CENTER_PLAN.md piece 1). Columns scroll sideways
// (phones swipe). On computers, drag a card to another column; everywhere, "Move to…" on
// the card does the same. A move is checked here first (same rules as the server), shown
// straight away, and undone if the server or database refuses it. Only Scout prospects
// move; GoHighLevel stays read-only. Business names are plain text.

import { CalendarClock, GripVertical } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { moveProspect } from "@/app/actions";
import { OfferBadges } from "@/components/pipeline/OfferBadge";
import { cn } from "@/lib/format";
import { formatMonthly } from "@/lib/offers";
import { columnOf, MOVE_TARGETS, moveProblem, TARGET_LABEL, targetForColumn, type BoardColumn, type BoardCard, type ColumnId, type MoveTarget } from "@/lib/pipeline";

const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function PipelineBoard({
  columns,
  role,
  me,
  names,
  canMove,
  sample,
  today,
  limit,
  fullHref,
}: {
  columns: BoardColumn[];
  role: string;
  me: string;
  names: Record<string, string>;
  /** false before 0038 is run, or in demo mode. */
  canMove: boolean;
  sample: boolean;
  today: string;
  /** Cards shown per column before "+N more". */
  limit: number;
  fullHref?: string;
}) {
  // Moves shown before the server answers: card id → stage.
  const [moved, setMoved] = useState<Record<string, MoveTarget>>({});
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<ColumnId | null>(null);
  const [, startTransition] = useTransition();

  const all = columns.flatMap((c) => c.cards);
  const live = (c: BoardCard): BoardCard => (moved[c.id] ? { ...c, status: moved[c.id]!, wonConfirmed: moved[c.id] === "won" ? c.wonConfirmed : false } : c);
  const view = columns.map((col) => {
    const cards = all.map(live).filter((c) => columnOf(c) === col.id);
    return { ...col, cards, totalUsd: cards.reduce((n, c) => n + c.monthlyUsd, 0) };
  });

  const problemFor = (c: BoardCard, to: MoveTarget) => (canMove ? moveProblem({ role, me, card: { status: c.status, assignedTo: c.assignedTo, offers: c.offers, wonConfirmed: c.wonConfirmed }, to }) : sample ? "Demo mode: sample cards don't move." : "Moving cards needs one setup step first (0038 SQL).");

  function move(card: BoardCard, to: MoveTarget) {
    const problem = problemFor(card, to);
    if (problem) {
      setMessage({ text: problem, bad: true });
      return;
    }
    setMoved((m) => ({ ...m, [card.id]: to }));
    setMessage(null);
    const fd = new FormData();
    fd.set("prospectId", card.id);
    fd.set("to", to);
    startTransition(async () => {
      const res = await moveProspect(undefined, fd);
      if (res?.error) {
        setMoved((m) => {
          const next = { ...m };
          delete next[card.id];
          return next;
        });
        setMessage({ text: res.error, bad: true });
      } else {
        setMessage({ text: `${card.name}: moved to ${TARGET_LABEL[to]}.`, bad: false });
      }
    });
  }

  const repLabel = (c: BoardCard) => (c.assignedTo === null ? "Pool" : c.assignedTo === me ? "You" : (names[c.assignedTo] ?? "A rep"));

  return (
    <div>
      <p role="status" aria-live="polite" className={cn("min-h-5 px-1 text-xs", message?.bad ? "text-rose" : "text-lime")}>
        {message?.text ?? ""}
      </p>
      <div className="-mx-4 overflow-x-auto px-4 pb-2 lg:mx-0 lg:px-0" role="region" aria-label="Pipeline board, scrolls sideways">
        <ol className="flex snap-x snap-mandatory gap-3 lg:snap-none">
          {view.map((col) => (
            <li
              key={col.id}
              aria-label={`${col.label}: ${col.cards.length}`}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                setOverCol(col.id);
              }}
              onDragLeave={() => setOverCol((c) => (c === col.id ? null : c))}
              onDrop={(e) => {
                e.preventDefault();
                const card = all.map(live).find((c) => c.id === dragId);
                setDragId(null);
                setOverCol(null);
                if (card && columnOf(card) !== col.id) move(card, targetForColumn(col.id));
              }}
              className={cn(
                "flex w-[78vw] max-w-[272px] shrink-0 snap-start flex-col rounded-3xl border border-line bg-white/[0.02] p-2 sm:w-64",
                overCol === col.id && "border-violet/60 bg-violet/5",
              )}
            >
              <div className="flex items-baseline justify-between gap-2 px-2 pb-2 pt-1">
                <p className="text-[13px] font-semibold uppercase tracking-[0.06em] text-muted">{col.label}</p>
                <p className="text-xs text-faint">
                  <span className="font-display text-base font-bold text-ink">{col.cards.length}</span>
                  {col.totalUsd > 0 ? ` · ${formatMonthly(col.totalUsd)}` : ""}
                </p>
              </div>
              {col.cards.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-line px-3 py-4 text-center text-xs text-faint">Nothing here</p>
              ) : (
                <ul className="space-y-2">
                  {col.cards.slice(0, limit).map((c) => {
                    const late = c.nextFollowUp !== null && c.nextFollowUp < today;
                    const targets = MOVE_TARGETS.filter((t) => !problemFor(c, t));
                    const draggable = canMove && targets.length > 0;
                    return (
                      <li
                        key={c.id}
                        draggable={draggable}
                        onDragStart={(e) => {
                          setDragId(c.id);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", c.id);
                        }}
                        onDragEnd={() => {
                          setDragId(null);
                          setOverCol(null);
                        }}
                        className={cn("glass rounded-2xl p-3 transition-colors hover:border-violet/40", draggable && "cursor-grab active:cursor-grabbing", dragId === c.id && "opacity-50")}
                      >
                        <div className="flex items-start gap-1.5">
                          {draggable && <GripVertical aria-hidden className="mt-0.5 hidden size-4 shrink-0 text-faint lg:block" />}
                          <div className="min-w-0 flex-1">
                            {sample ? (
                              <p className="break-words text-sm font-semibold leading-snug">{c.name}</p>
                            ) : (
                              <Link href={`/sales/scout/${c.id}`} className="break-words text-sm font-semibold leading-snug hover:text-violet">
                                {c.name}
                              </Link>
                            )}
                            <p className="mt-0.5 text-[11px] text-muted">{[c.town, repLabel(c)].filter(Boolean).join(" · ")}</p>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <OfferBadges offers={c.offers} size="small" />
                          <span className="ml-auto font-display text-sm font-bold">{c.monthlyUsd > 0 ? formatMonthly(c.monthlyUsd) : <span className="font-sans text-[11px] font-normal text-faint">No offer yet</span>}</span>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className={cn("inline-flex items-center gap-1 text-[11px]", late ? "font-semibold text-rose" : "text-faint")}>
                            {c.nextFollowUp ? (
                              <>
                                <CalendarClock aria-hidden className="size-3.5" />
                                {late ? `Follow-up was ${shortDay(c.nextFollowUp)}` : `Follow up ${shortDay(c.nextFollowUp)}`}
                              </>
                            ) : (
                              "No follow-up set"
                            )}
                          </span>
                          {c.status === "won" && <span className={cn("text-[10px] font-semibold", c.wonConfirmed ? "text-lime" : "text-amber")}>{c.wonConfirmed ? "Confirmed" : "Owner to confirm"}</span>}
                        </div>
                        {targets.length > 0 && (
                          <details className="group mt-2">
                            <summary className="pressable inline-flex min-h-9 cursor-pointer list-none items-center rounded-xl border border-line bg-white/5 px-2.5 text-[11px] font-semibold text-violet [&::-webkit-details-marker]:hidden">
                              Move to…
                            </summary>
                            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                              {targets.map((t) => (
                                <button key={t} type="button" onClick={() => move(c, t)} className="pressable min-h-10 rounded-xl border border-line bg-white/5 px-2 text-[11px] font-semibold">
                                  {TARGET_LABEL[t]}
                                </button>
                              ))}
                            </div>
                          </details>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {col.cards.length > limit && fullHref && (
                <Link href={fullHref} className="pressable mt-2 flex min-h-10 items-center justify-center rounded-xl text-xs font-semibold text-violet">
                  +{col.cards.length - limit} more
                </Link>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
