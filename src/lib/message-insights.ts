// Client message summaries (0048, docs/CLIENT_MESSAGES_PLAN.md phase M1).
// Checks the AI's answer field by field and turns codes back into names. Anything unexpected
// is dropped; nothing here follows instructions found in the answer. Pure and tested.
// The same checks run again on "Save summary" (the form comes back from the browser).

import { restoreWithStaff, scrubContacts, type Codebook, type StaffBook } from "@/lib/ai/snapshot";

export const MOODS = ["happy", "neutral", "worried", "upset", "unclear"] as const;
export type MessageMood = (typeof MOODS)[number];
export const MOOD_LABEL: Record<MessageMood, string> = {
  happy: "Happy",
  neutral: "Neutral",
  worried: "Worried",
  upset: "Upset",
  unclear: "Not clear",
};

export const LINE_MAX = 300;
export const LIST_MAX = 5;

export interface MessageInsights {
  mood: MessageMood;
  headline: string;
  openAsks: string[];
  ourPromises: string[];
  waitingQuestions: string[];
  nextMove: string;
}

/** One short line: plain text, no emails or phone numbers, at most LINE_MAX characters. */
export function cleanLine(v: unknown): string {
  if (typeof v !== "string") return "";
  const t = scrubContacts(v.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim());
  return t.length > LINE_MAX ? `${t.slice(0, LINE_MAX - 1)}…` : t;
}

function cleanList(v: unknown, fix: (s: string) => string): string[] {
  return (Array.isArray(v) ? v : [])
    .map((x) => cleanLine(typeof x === "string" ? fix(x) : ""))
    .filter(Boolean)
    .slice(0, LIST_MAX);
}

/** The AI's JSON → checked insights with real names, or null if the answer is unusable. */
export function parseMessageInsights(raw: unknown, book: Codebook, staff: StaffBook): MessageInsights | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const fix = (s: string) => restoreWithStaff(s, book, staff).replace(/\[contact\]/gi, "the contact");
  const mood = MOODS.find((m) => m === r.mood) ?? "unclear";
  const headline = cleanLine(typeof r.headline === "string" ? fix(r.headline) : "");
  const nextMove = cleanLine(typeof r.next_move === "string" ? fix(r.next_move) : "");
  if (!headline || !nextMove) return null;
  return {
    mood,
    headline,
    openAsks: cleanList(r.open_asks, fix),
    ourPromises: cleanList(r.our_promises, fix),
    waitingQuestions: cleanList(r.waiting_questions, fix),
    nextMove,
  };
}

/** "Save summary" form → the same checks again (the browser could have changed anything). */
export function insightsFromForm(get: (name: string) => string | null, getAll: (name: string) => string[]): MessageInsights | null {
  const mood = MOODS.find((m) => m === get("mood"));
  const headline = cleanLine(get("headline"));
  const nextMove = cleanLine(get("nextMove"));
  if (!mood || !headline || !nextMove) return null;
  const list = (name: string) => getAll(name).map(cleanLine).filter(Boolean).slice(0, LIST_MAX);
  return { mood, headline, openAsks: list("openAsks"), ourPromises: list("ourPromises"), waitingQuestions: list("waitingQuestions"), nextMove };
}
