// Client message summaries (0048, docs/CLIENT_MESSAGES_PLAN.md phase M1).
// Turns the recent messages with ONE client into the trimmed data the AI reads:
// every client name → its code, team names → codes, the contact person's name → "[contact]",
// emails and phone numbers blanked, long text cut. Pure: no network, no database.
// The messages only ever live in memory; nothing here saves or logs them.

import { redact, redactStaff, type Codebook, type StaffBook } from "./snapshot";

/** Same shape as ClientMessageLine in src/lib/ghl/client.ts (only server code may import that module). */
export interface MessageLine {
  at: string;
  from: "client" | "agency";
  channel: "text" | "email" | "chat" | "call" | "other";
  automated: boolean;
  text: string;
}

/** The most message text one summary request may carry (about 4,000 tokens). */
export const SNAPSHOT_CHAR_CAP = 12_000;

export interface MessageSnapshot {
  data: {
    client: string;
    period: { from: string; to: string };
    messages: { at: string; from: "client" | "agency"; channel: string; automated: boolean; text: string }[];
  };
  messageCount: number;
  channels: ("text" | "email" | "chat" | "call" | "other")[];
  period: { from: string; to: string };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The contact person's own name (first, last and full) → "[contact]". */
function redactPerson(text: string, contactName: string | null): string {
  if (!contactName) return text;
  const parts = [contactName.trim(), ...contactName.trim().split(/\s+/)].filter((p) => p.length >= 3);
  let out = text;
  for (const p of [...new Set(parts)].sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(`(?<![A-Za-z0-9])${escape(p)}(?![A-Za-z0-9])`, "gi"), "[contact]");
  }
  return out;
}

/**
 * Lines (oldest first) → AI data for client code `code`. Keeps the newest messages that fit in
 * SNAPSHOT_CHAR_CAP. Returns null when there is nothing to read.
 */
export function messageSnapshot(
  lines: MessageLine[],
  opts: { code: string; book: Codebook; staff: StaffBook; contactName: string | null },
): MessageSnapshot | null {
  const cleaned = lines.map((l) => ({
    at: l.at.slice(0, 16).replace("T", " "),
    from: l.from,
    channel: l.channel,
    automated: l.automated,
    text: redactStaff(redact(redactPerson(l.text, opts.contactName), opts.book), opts.staff),
  }));
  // Newest first until the cap, then back to oldest first.
  const kept: typeof cleaned = [];
  let size = 0;
  for (const m of [...cleaned].reverse()) {
    size += m.text.length + 60;
    if (size > SNAPSHOT_CHAR_CAP) break;
    kept.unshift(m);
  }
  const first = kept[0];
  const last = kept[kept.length - 1];
  if (!first || !last) return null;
  const period = { from: first.at.slice(0, 10), to: last.at.slice(0, 10) };
  const channels = [...new Set(kept.map((m) => m.channel))].sort() as MessageSnapshot["channels"];
  return { data: { client: opts.code, period, messages: kept }, messageCount: kept.length, channels, period };
}
