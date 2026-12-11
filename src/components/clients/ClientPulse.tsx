"use client";

// Client Pulse board (0049, docs/CLIENT_PULSE_PLAN.md M2 step 1). Owner and managers only
// (the page and the database both check). Shows saved summary lines and message TIMES only,
// never message text. All text is shown as plain text. No motion.

import { CheckCircle2, Clock, MessagesSquare } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { setClientMessageAuto, setMessageAutoSettings } from "@/app/actions";
import { GlassCard } from "@/components/cards/GlassCard";
import { cn } from "@/lib/format";
import { MOOD_LABEL, type MessageMood } from "@/lib/message-insights";
import { needsAttention, waitLabel, type PulseRow } from "@/lib/message-pulse";
import type { ClientPulseView } from "@/lib/data-source";

const DOT: Record<MessageMood, string> = {
  happy: "bg-lime",
  neutral: "bg-white/35",
  worried: "bg-amber",
  upset: "bg-rose",
  unclear: "border border-white/40 bg-transparent",
};

function Dots({ dots }: { dots: MessageMood[] }) {
  if (!dots.length) return <span className="text-[11px] text-faint">No summaries yet</span>;
  return (
    <span className="flex items-center gap-1" role="img" aria-label={`Mood, oldest to newest: ${dots.map((d) => MOOD_LABEL[d]).join(", ")}`}>
      {dots.map((d, i) => (
        <span key={i} className={cn("size-2.5 shrink-0 rounded-full", DOT[d])} />
      ))}
    </span>
  );
}

function Badge({ tone, children }: { tone: "rose" | "amber" | "neutral"; children: React.ReactNode }) {
  const tones = { rose: "border-rose/30 bg-rose/10 text-rose", amber: "border-amber/30 bg-amber/10 text-amber", neutral: "border-line bg-white/5 text-muted" };
  return <span className={cn("inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold", tones[tone])}>{children}</span>;
}

function AutoSwitch({ slug, on }: { slug: string; on: boolean }) {
  const [state, action, pending] = useActionState(setClientMessageAuto, undefined);
  return (
    <form action={action} className="shrink-0">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="on" value={on ? "false" : "true"} />
      <button
        type="submit"
        disabled={pending}
        aria-pressed={on}
        className={cn("pressable min-h-9 rounded-full border px-3 text-[11px] font-semibold disabled:opacity-60", on ? "border-violet bg-violet/15 text-violet" : "border-line text-muted")}
      >
        {pending ? "Saving…" : on ? "Auto on" : "Auto off"}
      </button>
      {state?.error && (
        <span role="alert" className="block text-[11px] text-rose">
          {state.error}
        </span>
      )}
    </form>
  );
}

function Row({ r, isOwner }: { r: PulseRow; isOwner: boolean }) {
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
      <div className="min-w-0 sm:w-56 sm:shrink-0">
        <Link href={`/clients/${r.slug}#messages`} className="pressable block break-words text-sm font-semibold">
          {r.name}
        </Link>
        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted">
          {r.waitingHours !== null ? (
            <>
              <Clock aria-hidden className="size-3.5" /> Waiting on us {waitLabel(r.waitingHours)}
            </>
          ) : (
            <>
              <CheckCircle2 aria-hidden className="size-3.5" /> Nothing waiting on us
            </>
          )}
        </p>
        <div className="mt-1.5">
          <Dots dots={r.dots} />
        </div>
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        {r.headline ? <p className="break-words text-sm">{r.headline}</p> : <p className="text-xs text-faint">Not summarized yet. Open the client and tap Read recent messages, or switch Auto on.</p>}
        {r.nextMove && (
          <p className="break-words text-xs text-muted">
            <span className="font-semibold">Next move: </span>
            {r.nextMove}
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {r.dropped && <Badge tone="rose">Mood dropped</Badge>}
          {r.mood && r.mood !== "unclear" && !r.dropped && (r.mood === "upset" || r.mood === "worried") && <Badge tone={r.mood === "upset" ? "rose" : "amber"}>{MOOD_LABEL[r.mood]}</Badge>}
          {r.questions > 0 && <Badge tone="amber">{r.questions} question{r.questions === 1 ? "" : "s"} waiting</Badge>}
          {r.promises > 0 && <Badge tone="neutral">{r.promises} promise{r.promises === 1 ? "" : "s"} open</Badge>}
        </div>
      </div>
      {isOwner && <AutoSwitch slug={r.slug} on={r.autoOn} />}
    </li>
  );
}

function Settings({ s, autoToday }: { s: NonNullable<ClientPulseView["settings"]>; autoToday: number }) {
  const [state, action, pending] = useActionState(setMessageAutoSettings, undefined);
  return (
    <details className="rounded-2xl border border-line p-3">
      <summary className="pressable flex min-h-9 cursor-pointer list-none items-center text-xs font-semibold text-violet">Automatic summaries: {s.enabled ? "on" : "off"} (owner settings)</summary>
      <form action={action} className="mt-2 space-y-3 text-sm">
        <label className="flex min-h-10 items-center gap-2">
          <input type="checkbox" name="enabled" defaultChecked={s.enabled} className="size-5 accent-violet" />
          Summarize switched-on clients automatically when you or a manager opens Atlas (at most hourly per client)
        </label>
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col text-xs text-muted">
            Clients per visit (1–20)
            <input type="number" name="perVisit" min={1} max={20} defaultValue={s.perVisit} className="mt-1 min-h-10 w-24 rounded-xl border border-line bg-white/5 px-2 text-sm text-ink" />
          </label>
          <label className="flex flex-col text-xs text-muted">
            Summaries per day (1–200)
            <input type="number" name="perDay" min={1} max={200} defaultValue={s.perDay} className="mt-1 min-h-10 w-24 rounded-xl border border-line bg-white/5 px-2 text-sm text-ink" />
          </label>
        </div>
        <p className="text-[11px] text-faint">
          {autoToday} automatic summar{autoToday === 1 ? "y" : "ies"} in the last 24 hours. Each costs about $0.03 and counts against the monthly AI budget; they stop at 80% of it.
        </p>
        <button type="submit" disabled={pending} className="pressable min-h-10 rounded-xl bg-violet-deep px-3 text-xs font-semibold disabled:opacity-60">
          {pending ? "Saving…" : "Save settings"}
        </button>
        {state?.ok && (
          <p role="status" className="text-xs text-lime">
            Saved.
          </p>
        )}
        {state?.error && (
          <p role="alert" className="text-xs text-rose">
            {state.error}
          </p>
        )}
      </form>
    </details>
  );
}

export function ClientPulse({ view }: { view: ClientPulseView }) {
  const attention = view.rows.filter(needsAttention);
  const questions = view.rows.reduce((n, r) => n + r.questions, 0);
  const dropped = view.rows.filter((r) => r.dropped).length;
  return (
    <GlassCard className="space-y-3">
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <MessagesSquare aria-hidden className="size-4" />
        From saved message summaries and message times. Never the messages themselves. Owner and managers only.
      </p>
      <div className="grid grid-cols-3 gap-2">
        {[
          ["Need attention", attention.length],
          ["Questions waiting on us", questions],
          ["Mood dropped", dropped],
        ].map(([label, n]) => (
          <div key={label} className="rounded-2xl bg-white/5 p-3">
            <p className="text-[11px] text-muted">{label}</p>
            <p className="text-xl font-semibold">{n}</p>
          </div>
        ))}
      </div>
      {!view.ready ? (
        <p className="text-xs text-faint">Automatic summaries need one setup step first (0049 SQL). Summaries saved by hand still show here.</p>
      ) : view.isOwner && view.settings ? (
        <Settings s={view.settings} autoToday={view.autoToday} />
      ) : (
        !view.settings?.enabled && <p className="text-xs text-faint">Automatic summaries are off. The owner can switch them on here.</p>
      )}
      {view.rows.length ? (
        <ul className="divide-y divide-line">
          {view.rows.map((r) => (
            <Row key={r.slug} r={r} isOwner={view.isOwner && view.ready} />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted">No current client has a confirmed GoHighLevel contact yet (Clients → Match clients to GoHighLevel contacts).</p>
      )}
      <p className="text-[11px] text-faint">Summaries are AI suggestions. Check them against GoHighLevel before acting.</p>
    </GlassCard>
  );
}
