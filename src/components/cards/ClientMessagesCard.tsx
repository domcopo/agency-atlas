"use client";

// Client message summaries (0048, docs/CLIENT_MESSAGES_PLAN.md M1). Owner and managers only.
// "Read recent messages" asks the server for an AI summary of our recent texts, emails and
// chats with this client. The messages themselves never reach this screen: only the summary.
// Nothing is saved until someone taps "Save summary". Everything is shown as plain text.

import { MessagesSquare, Sparkles } from "lucide-react";
import { useActionState } from "react";
import { readClientMessages, saveMessageSummary, type MessageSummaryState } from "@/app/actions";
import { CopyButton } from "@/components/cards/CopyButton";
import { GlassCard } from "@/components/cards/GlassCard";
import { Pill, type Tone } from "@/components/labels/labels";
import { MOOD_LABEL, MOODS, type MessageMood } from "@/lib/message-insights";
import type { SavedMessageSummary } from "@/lib/data-source";
import { formatDate } from "@/lib/format";

const MOOD_TONE: Record<MessageMood, Tone> = { happy: "lime", neutral: "neutral", worried: "amber", upset: "rose", unclear: "neutral" };
const moodOf = (m: string): MessageMood => MOODS.find((x) => x === m) ?? "unclear";

type Summary = NonNullable<NonNullable<MessageSummaryState>["summary"]>;

function Lines({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="text-xs font-semibold text-muted">{title}</p>
      <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-sm">
        {items.map((t, i) => (
          <li key={i} className="break-words">
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SummaryBody({ s }: { s: Omit<Pick<Summary, "headline" | "openAsks" | "ourPromises" | "waitingQuestions" | "nextMove">, never> & { mood: string } }) {
  const mood = moodOf(s.mood);
  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <Pill color={MOOD_TONE[mood]}>{MOOD_LABEL[mood]}</Pill>
        <p className="min-w-0 flex-1 break-words text-sm">{s.headline}</p>
      </div>
      <Lines title="They asked for" items={s.openAsks} />
      <Lines title="We promised" items={s.ourPromises} />
      <Lines title="Waiting for our reply" items={s.waitingQuestions} />
      <p className="text-sm">
        <span className="text-xs font-semibold text-muted">Next move: </span>
        {s.nextMove}
      </p>
    </div>
  );
}

function SaveForm({ slug, s }: { slug: string; s: Summary }) {
  const [state, action, pending] = useActionState(saveMessageSummary, undefined);
  if (state?.saved) return <p role="status" className="text-xs text-lime">Summary saved. The messages themselves were not saved.</p>;
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="mood" value={s.mood} />
      <input type="hidden" name="headline" value={s.headline} />
      <input type="hidden" name="nextMove" value={s.nextMove} />
      <input type="hidden" name="periodFrom" value={s.periodFrom} />
      <input type="hidden" name="periodTo" value={s.periodTo} />
      <input type="hidden" name="messageCount" value={s.messageCount} />
      {s.channels.map((c) => (
        <input key={c} type="hidden" name="channels" value={c} />
      ))}
      {s.openAsks.map((t, i) => (
        <input key={`a${i}`} type="hidden" name="openAsks" value={t} />
      ))}
      {s.ourPromises.map((t, i) => (
        <input key={`p${i}`} type="hidden" name="ourPromises" value={t} />
      ))}
      {s.waitingQuestions.map((t, i) => (
        <input key={`q${i}`} type="hidden" name="waitingQuestions" value={t} />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pending} className="pressable min-h-10 rounded-xl bg-violet-deep px-3 text-xs font-semibold disabled:opacity-60">
          {pending ? "Saving…" : "Save summary"}
        </button>
        <CopyButton text={s.nextMove} label="Copy the next move" caption="Copy next move" />
        <a href="#new-work-order" className="pressable flex min-h-10 items-center rounded-xl border border-line bg-white/5 px-3 text-xs font-semibold">
          Make a work order
        </a>
      </div>
      {state?.error && (
        <p role="alert" className="text-xs text-rose">
          {state.error}
        </p>
      )}
    </form>
  );
}

export function ClientMessagesCard({
  slug,
  confirmed,
  ready,
  disabled,
  saved,
}: {
  slug: string;
  /** The client has a CONFIRMED GoHighLevel contact (the only way their messages can be read). */
  confirmed: boolean;
  /** 0048 has run (saving works). */
  ready: boolean;
  /** AI budget used up or AI not set up. */
  disabled: boolean;
  saved: SavedMessageSummary[];
}) {
  const [state, action, pending] = useActionState(readClientMessages, undefined);
  return (
    <GlassCard className="space-y-3">
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <MessagesSquare aria-hidden className="size-4" />
        Our texts, emails and chats with this client (last 30 days). Owner and managers only. Only the summary is kept, never the messages.
      </p>

      {state?.summary ? (
        <div className="space-y-3 rounded-2xl border border-violet/30 bg-violet/5 p-3">
          <p className="text-[11px] text-faint">
            AI summary of {state.summary.messageCount} messages, {formatDate(state.summary.periodFrom)} to {formatDate(state.summary.periodTo)}
            {state.cost ? ` · cost ${state.cost}` : ""}. Check it against GoHighLevel before acting on it.
          </p>
          <SummaryBody s={state.summary} />
          {ready ? <SaveForm key={`${state.summary.periodTo}-${state.summary.headline}`} slug={slug} s={state.summary} /> : <p className="text-[11px] text-faint">Saving summaries needs one setup step first (0048 SQL).</p>}
        </div>
      ) : null}

      {confirmed ? (
        <form action={action} className="space-y-2">
          <input type="hidden" name="slug" value={slug} />
          <button type="submit" disabled={pending || disabled} className="pressable flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-violet/40 bg-violet/10 text-sm font-semibold disabled:opacity-60">
            <Sparkles aria-hidden className="size-4" />
            {pending ? "Reading messages… (up to a minute)" : state?.summary ? "Read again" : "Read recent messages with AI"}
          </button>
          {state?.error && (
            <p role="alert" className="text-xs text-rose">
              {state.error}
            </p>
          )}
        </form>
      ) : (
        <p className="text-xs text-muted">Confirm this client&apos;s GoHighLevel contact first (Clients → Match clients to GoHighLevel contacts). Atlas only reads messages with a confirmed client contact.</p>
      )}

      {saved.length > 0 && (
        <details>
          <summary className="pressable flex min-h-10 cursor-pointer list-none items-center text-xs font-semibold text-violet">Saved summaries ({saved.length})</summary>
          <ul className="divide-y divide-line">
            {saved.map((r) => (
              <li key={r.id} className="space-y-2 py-3">
                <p className="text-[11px] text-faint">
                  Saved {formatDate(r.createdAt.slice(0, 10))} · {r.messageCount} messages, {formatDate(r.periodFrom)} to {formatDate(r.periodTo)}
                </p>
                <SummaryBody s={r} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </GlassCard>
  );
}
