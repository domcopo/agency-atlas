// Client Pulse (0049, docs/CLIENT_PULSE_PLAN.md, M2 step 1). Pure rules: who is due for an
// automatic summary, whether there is anything new, and how the Pulse board is built and
// sorted. No network, no database, no message text (only times, moods and summary lines).

import { MOODS, type MessageMood } from "@/lib/message-insights";

export const PULSE_RULES = {
  /** A client is checked at most once an hour (the database also refuses a 2nd auto summary within 50 minutes). */
  checkEveryMinutes: 60,
  /** Stop starting new summaries after this long; Atlas pages allow 180 s in total. */
  visitSeconds: 120,
  /** The Pulse board's mood timeline. */
  timelineDays: 56,
  timelineMax: 12,
  /** Below this share of the monthly AI budget used, automatic summaries may run. */
  budgetStopPct: 80,
} as const;

export interface AutoClientRow {
  clientId: string;
  autoOn: boolean;
  checkedAt: string;
}

/** Switched-on clients not checked in the last hour, longest-waiting first, at most `limit`. */
export function pickDueClients(rows: AutoClientRow[], now: Date, limit: number): string[] {
  const cutoff = now.getTime() - PULSE_RULES.checkEveryMinutes * 60_000;
  return rows
    .filter((r) => r.autoOn && Date.parse(r.checkedAt) <= cutoff)
    .sort((a, b) => Date.parse(a.checkedAt) - Date.parse(b.checkedAt))
    .slice(0, Math.max(0, limit))
    .map((r) => r.clientId);
}

export interface MessageTimes {
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
}

/** The newest message time either way, or null. */
export function latestActivity(t: MessageTimes): string | null {
  const all = [t.lastInboundAt, t.lastOutboundAt].filter((x): x is string => Boolean(x) && !Number.isNaN(Date.parse(x!)));
  return all.length ? all.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b)) : null;
}

/** True when there is a message newer than the last automatic summary. */
export function hasNewActivity(t: MessageTimes, summarizedThrough: string | null): boolean {
  const latest = latestActivity(t);
  if (!latest) return false;
  return !summarizedThrough || Date.parse(latest) > Date.parse(summarizedThrough);
}

/** Hours the client has been waiting for our reply (their message is the latest), else null. */
export function waitingOnUsHours(t: MessageTimes, now: Date): number | null {
  if (!t.lastInboundAt || Number.isNaN(Date.parse(t.lastInboundAt))) return null;
  const inbound = Date.parse(t.lastInboundAt);
  const outbound = t.lastOutboundAt ? Date.parse(t.lastOutboundAt) : NaN;
  if (!Number.isNaN(outbound) && outbound >= inbound) return null;
  return Math.max(0, Math.floor((now.getTime() - inbound) / 3_600_000));
}

/** "6 hrs", "1 day", "3 days". */
export function waitLabel(hours: number): string {
  if (hours < 1) return "under 1 hr";
  if (hours < 24) return `${hours} hr${hours === 1 ? "" : "s"}`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

const MOOD_SCORE: Record<MessageMood, number | null> = { happy: 3, neutral: 2, worried: 1, upset: 0, unclear: null };
export const asMood = (m: string): MessageMood => MOODS.find((x) => x === m) ?? "unclear";

/** The latest known mood is worse than the one before it ("unclear" is skipped). */
export function moodDropped(newestFirst: string[]): boolean {
  const scores = newestFirst.map((m) => MOOD_SCORE[asMood(m)]).filter((s): s is number => s !== null);
  return scores.length >= 2 && scores[0]! < scores[1]!;
}

export interface PulseSummary {
  mood: string;
  headline: string;
  nextMove: string;
  waitingQuestions: string[];
  ourPromises: string[];
  createdAt: string;
}

export interface PulseInput {
  slug: string;
  name: string;
  autoOn: boolean;
  times: MessageTimes;
  /** Newest first. */
  summaries: PulseSummary[];
}

export interface PulseRow {
  slug: string;
  name: string;
  autoOn: boolean;
  /** Oldest to newest, last 8 weeks, at most 12. */
  dots: MessageMood[];
  mood: MessageMood | null;
  waitingHours: number | null;
  questions: number;
  promises: number;
  dropped: boolean;
  headline: string | null;
  nextMove: string | null;
  lastSummaryAt: string | null;
}

const ATTENTION: Record<MessageMood, number> = { upset: 0, worried: 1, unclear: 2, neutral: 3, happy: 4 };

/** Board rows, sorted: upset/worried first, then longest wait on us, then most open questions. */
export function buildPulse(inputs: PulseInput[], now: Date): PulseRow[] {
  const since = now.getTime() - PULSE_RULES.timelineDays * 86_400_000;
  const rows = inputs.map((c): PulseRow => {
    const latest = c.summaries[0];
    const recent = c.summaries.filter((s) => Date.parse(s.createdAt) >= since).slice(0, PULSE_RULES.timelineMax);
    return {
      slug: c.slug,
      name: c.name,
      autoOn: c.autoOn,
      dots: recent.map((s) => asMood(s.mood)).reverse(),
      mood: latest ? asMood(latest.mood) : null,
      waitingHours: waitingOnUsHours(c.times, now),
      questions: latest?.waitingQuestions.length ?? 0,
      promises: latest?.ourPromises.length ?? 0,
      dropped: moodDropped(c.summaries.map((s) => s.mood)),
      headline: latest?.headline ?? null,
      nextMove: latest?.nextMove ?? null,
      lastSummaryAt: latest?.createdAt ?? null,
    };
  });
  const moodRank = (r: PulseRow) => (r.mood ? ATTENTION[r.mood] : 5);
  return rows.sort(
    (a, b) =>
      Number(b.dropped) - Number(a.dropped) ||
      moodRank(a) - moodRank(b) ||
      (b.waitingHours ?? -1) - (a.waitingHours ?? -1) ||
      b.questions - a.questions ||
      a.name.localeCompare(b.name),
  );
}

/** Rows that need attention: mood dropped, upset/worried, waiting on us 24h+, or questions waiting. */
export function needsAttention(r: PulseRow): boolean {
  return r.dropped || r.mood === "upset" || r.mood === "worried" || (r.waitingHours ?? 0) >= 24 || r.questions > 0;
}
