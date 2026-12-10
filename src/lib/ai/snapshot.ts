// Builds the trimmed data the AI reads, with client NAMES SWAPPED FOR CODES
// ("C1", "C2"...) so names never leave this Mac. The app swaps them back on screen.
// Pure functions: no network, no database. Tested in tests/fixtures.test.ts.

import { AGENCY_AI_CODE, AGENCY_LABEL, AGENCY_SLUG } from "@/lib/agency";
import type { Briefing, CheckIn, CheckInEntry, ClientAction, ClientHealth, ClientProfile, GhlSummary, HealthSummary, OpsBriefing, RosterClient, WorkOrderDraft, WorkOrderDrafts } from "@/lib/types";

export interface Codebook {
  codeOf: Map<string, string>; // client slug -> "C3"
  clientOf: Map<string, { slug: string; name: string }>; // "C3" -> client
  names: { name: string; code: string }[]; // longest first, for redacting notes
}

export function buildCodebook(clients: RosterClient[]): Codebook {
  return codebookFor(clients);
}

/** Same codes from just an id (slug) and a name, e.g. the clients on a developer's own list. */
export function codebookFor(clients: { id: string; name: string }[]): Codebook {
  const codeOf = new Map<string, string>();
  const clientOf = new Map<string, { slug: string; name: string }>();
  clients.forEach((c, i) => {
    const code = `C${i + 1}`;
    codeOf.set(c.id, code);
    clientOf.set(code, { slug: c.id, name: c.name });
  });
  const names = clients.map((c) => ({ name: c.name, code: codeOf.get(c.id)! })).sort((a, b) => b.name.length - a.name.length);
  return { codeOf, clientOf, names };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;

/** Emails and phone numbers in free text are blanked before anything is sent to the AI. */
export function scrubContacts(text: string): string {
  return text.replace(EMAIL, "[email removed]").replace(PHONE, "[phone removed]");
}

/**
 * Free text (notes, titles) on its way to the AI: every full client name becomes its code, and
 * emails and phone numbers are blanked. Every AI feature sends free text through this.
 */
export function redact(text: string, book: Codebook): string {
  let out = text;
  for (const { name, code } of book.names) {
    if (name.trim().length < 3) continue;
    // Not inside a longer word on either side (works even when a name ends in ")" or ".").
    out = out.replace(new RegExp(`(?<![A-Za-z0-9])${escape(name)}(?![A-Za-z0-9])`, "gi"), `[${code}]`);
  }
  return scrubContacts(out);
}

/** Turns "[C3]" back into the client's name for display. Unknown codes become a neutral label. */
export function restore(text: string, book: Codebook): string {
  return text.replace(/\[?\b(C\d{1,4})\b\]?/g, (whole, code: string) => book.clientOf.get(code)?.name ?? "[unknown client]");
}

/** Codes from the AI → client links. Unknown codes are dropped. */
export function restoreClients(codes: unknown, book: Codebook): { slug: string; name: string }[] {
  if (!Array.isArray(codes)) return [];
  const out: { slug: string; name: string }[] = [];
  for (const c of codes) {
    const code = typeof c === "string" ? c.replace(/[[\]\s]/g, "") : "";
    const hit = book.clientOf.get(code);
    if (hit && !out.some((o) => o.slug === hit.slug)) out.push(hit);
  }
  return out;
}

const clip = (s: string | null | undefined, max: number) => (s ? s.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max) : null);

/** One client's facts, coded. */
export function clientFacts(
  c: RosterClient,
  health: ClientHealth | null,
  notes: CheckInEntry[],
  book: Codebook,
  today: string,
) {
  return {
    code: book.codeOf.get(c.id),
    status: c.status,
    services: c.services.length ? c.services : ["not recorded"],
    monthly_usd: c.monthlyUsd,
    started: c.startDate,
    ended: c.endDate ?? null,
    health: health ? { score: health.score, level: health.level, reasons: health.factors.filter((f) => f.impact !== 0).map((f) => redact(f.label, book)) } : null,
    check_in: health ? { state: health.checkIn.state, every_days: health.checkIn.cadenceDays, last: health.checkIn.last ?? null, due: health.checkIn.due ?? null } : null,
    last_mood: c.lastMood ?? null,
    owner_follow_up: c.followUp ? redact(c.followUp, book) : null,
    record_to_check: c.check ? redact(c.check, book) : null,
    recent_check_in_notes: notes
      .filter((n) => n.note)
      .map((n) => ({ date: n.date, mood: n.mood, note: redact(clip(n.note, 300) ?? "", book) })),
    today,
  };
}

export function pipelineFacts(ghl: GhlSummary) {
  if (!ghl.lastSync) return null;
  return {
    synced_at: ghl.lastSync.ranAt,
    open_deals: ghl.open,
    by_stage: ghl.byStage,
    new_this_month: ghl.newThisMonth,
    won_this_month: ghl.wonThisMonth,
    lost_this_month: ghl.lostThisMonth,
    appointments_next_7_days: ghl.upcoming7,
    showed_last_30_days: ghl.showed30,
    no_shows_last_30_days: ghl.noShows30,
  };
}

// ---------------------------------------------------------------------------
// Checking and restoring the AI's answers (they're untrusted too)
// ---------------------------------------------------------------------------

type O = Record<string, unknown>;
const asObj = (v: unknown): O => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as O) : {});
const asArr = (v: unknown, max: number): O[] => (Array.isArray(v) ? v.slice(0, max).map(asObj) : []);
const txt = (v: unknown, max: number, book: Codebook) => restore(typeof v === "string" ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, max) : "", book);
const txtList = (v: unknown, maxItems: number, maxLen: number, book: Codebook) =>
  (Array.isArray(v) ? v.slice(0, maxItems) : []).map((s) => txt(s, maxLen, book)).filter(Boolean);

export function restoreBriefing(raw: unknown, book: Codebook): Briefing {
  const r = asObj(raw);
  const item = (o: O) => ({ title: txt(o.title, 160, book), why: txt(o.why, 400, book), clients: restoreClients(o.clients, book) });
  return {
    headline: txt(r.headline, 240, book),
    priorities: asArr(r.priorities, 6).map((o) => ({ ...item(o), when: o.when === "today" ? "today" : "this_week" })),
    risks: asArr(r.risks, 5).map(item),
    upsells: asArr(r.upsells, 4).map(item),
    questions: asArr(r.questions, 4).map((o) => ({ question: txt(o.question, 240, book), why: txt(o.why, 300, book), clients: restoreClients(o.clients, book) })),
    drafts: asArr(r.drafts, 3).map((o) => ({
      client: restoreClients([o.client], book)[0] ?? null,
      purpose: txt(o.purpose, 160, book),
      message: txt(o.message, 900, book),
    })),
  };
}

export function restoreProfile(raw: unknown, book: Codebook): ClientProfile {
  const r = asObj(raw);
  return {
    summary: txt(r.summary, 600, book),
    buys: txt(r.buys, 300, book),
    howTheyAreDoing: txt(r.how_they_are_doing, 500, book),
    caresAbout: txtList(r.cares_about, 4, 200, book),
    risks: txtList(r.risks, 4, 240, book),
    nextStep: txt(r.next_step, 300, book),
    questionsToAsk: txtList(r.questions_to_ask, 4, 240, book),
    draftCheckIn: txt(r.draft_check_in, 900, book),
  };
}

// ---------------------------------------------------------------------------
// Operations briefing (version 2). Team members are coded too ("T1", "T2"...),
// so neither client nor staff names leave this Mac.
// ---------------------------------------------------------------------------

export interface StaffBook {
  codeOf: Map<string, string>; // staff id -> "T2"
  nameOf: Map<string, string>; // "T2" -> name
}

export function buildStaffBook(staff: { id: string; name: string }[]): StaffBook {
  const codeOf = new Map<string, string>();
  const nameOf = new Map<string, string>();
  staff.forEach((m, i) => {
    codeOf.set(m.id, `T${i + 1}`);
    nameOf.set(`T${i + 1}`, m.name);
  });
  return { codeOf, nameOf };
}

/** Client codes back to names, then team codes back to names (unknown team codes become "a teammate"). */
export function restoreWithStaff(text: string, book: Codebook, staff: StaffBook): string {
  return restore(text, book).replace(/\[?\b(T\d{1,3})\b\]?/g, (_w, code: string) => staff.nameOf.get(code) ?? "a teammate");
}

/** One client's operational facts, coded. */
export function opsClientFacts(input: {
  c: RosterClient;
  health: HealthSummary | null;
  checkIn: CheckIn;
  open: ClientAction[];
  notes: CheckInEntry[];
  book: Codebook;
  staff: StaffBook;
  today: string;
  /** 0–100 score and its change over about a week (null = no history yet). */
  score?: { value: number; change: number | null } | null;
}) {
  const { c, health, checkIn, open, notes, book, staff, today, score } = input;
  const days = c.lastContact ? Math.round((Date.parse(today) - Date.parse(c.lastContact)) / 86_400_000) : null;
  return {
    code: book.codeOf.get(c.id),
    status: c.status,
    services: c.services.length ? c.services : ["not recorded"],
    monthly_usd: c.monthlyUsd,
    started: c.startDate,
    owner: c.ownerId ? (staff.codeOf.get(c.ownerId) ?? "unknown") : "none",
    health: health ? { word: health.state, reasons: health.reasons.map((r) => redact(r, book)) } : null,
    health_score: score ? { value: score.value, change_about_7_days: score.change } : null,
    days_since_contact: days,
    check_in_every_days: checkIn.cadenceDays,
    last_mood: c.lastMood ?? null,
    open_items: open.map((a) => ({
      type: a.kind,
      title: redact(clip(a.title, 120) ?? "", book),
      owner: a.ownerId ? (staff.codeOf.get(a.ownerId) ?? "unknown") : "none",
      priority: a.priority,
      status: a.status,
      due: a.dueOn,
      promised_to_client_by: a.promisedOn ?? null,
      blocked_by: a.status === "blocked" ? redact(clip(a.blockedReason ?? "", 200) ?? "", book) || "not given" : null,
    })),
    owner_note: c.followUp ? redact(c.followUp, book) : null,
    // GoHighLevel call/message TIMES only (no text).
    ghl_contact: c.ghl
      ? {
          client_last_reached_out: c.ghl.lastInboundAt?.slice(0, 10) ?? null,
          we_last_reached_out: c.ghl.lastOutboundAt?.slice(0, 10) ?? null,
          last_call: c.ghl.lastCallAt?.slice(0, 10) ?? null,
          our_messages_in_a_row_without_reply: c.ghl.unansweredOutbound,
        }
      : null,
    recent_contact_notes: notes.filter((n) => n.note).map((n) => ({ date: n.date, type: n.kind ?? "check_in", mood: n.mood, note: redact(clip(n.note, 300) ?? "", book) })),
  };
}

export function restoreOpsBriefing(raw: unknown, book: Codebook, staff: StaffBook): OpsBriefing {
  const r = asObj(raw);
  const t = (v: unknown, max: number) => restoreWithStaff(typeof v === "string" ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, max) : "", book, staff);
  const one = (v: unknown) => restoreClients([v], book)[0] ?? null;
  return {
    version: 2,
    headline: t(r.headline, 200),
    priorities: asArr(r.priorities, 7).map((o) => ({
      client: one(o.client),
      reason: t(o.reason, 300),
      action: t(o.action, 120),
      when: o.when === "this_week" ? "this_week" : "today",
      priority: o.priority === "critical" ? "critical" : o.priority === "high" ? "high" : "normal",
    })),
    opportunities: asArr(r.opportunities, 3).map((o) => ({ client: one(o.client), idea: t(o.idea, 160), why: t(o.why, 300) })),
    team: (Array.isArray(r.team) ? r.team.slice(0, 3) : []).map((x) => t(x, 200)).filter(Boolean),
  };
}

/**
 * AI work order drafts → names and real team members. Unknown client codes become
 * "no client"; unknown team codes become "no suggestion". Everything is length-limited.
 * These are suggestions only: nothing is saved as a work order until a person adds it.
 */
export function restoreWorkOrderDrafts(raw: unknown, book: Codebook, staff: StaffBook): WorkOrderDrafts {
  const r = asObj(raw);
  const t = (v: unknown, max: number) => restoreWithStaff(typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "", book, staff);
  const idOf = new Map([...staff.codeOf.entries()].map(([id, code]) => [code, id]));
  const orders: WorkOrderDraft[] = asArr(r.orders, 8)
    .map((o) => {
      const client = restoreClients([o.client], book)[0] ?? null;
      const code = typeof o.assignee === "string" ? (o.assignee.match(/T\d{1,3}/)?.[0] ?? "") : "";
      const assigneeId = idOf.get(code) ?? null;
      const est = Math.round(Number(o.est_minutes));
      const priority = o.priority === "critical" || o.priority === "high" || o.priority === "low" ? o.priority : "normal";
      return {
        clientSlug: client?.slug ?? null,
        clientName: client?.name ?? null,
        title: t(o.title, 120),
        why: t(o.why, 300),
        steps: (Array.isArray(o.steps) ? o.steps.slice(0, 10) : []).map((x) => t(x, 200)).filter(Boolean),
        priority,
        estMinutes: Number.isFinite(est) && est >= 5 && est <= 2400 ? est : null,
        assigneeId,
        assigneeName: assigneeId ? (staff.nameOf.get(code) ?? null) : null,
        assigneeWhy: assigneeId ? t(o.assignee_why, 200) : "",
      } satisfies WorkOrderDraft;
    })
    .filter((o) => o.title);
  return { version: 1, headline: t(r.headline, 200), orders };
}

/** AI prompt helper answer → plain text to copy (codes back to names). */
export function restoreWorkPrompt(raw: unknown, book: Codebook): { summary: string; steps: string[]; prompt: string; checks: string[] } {
  const r = asObj(raw);
  const t = (v: unknown, max: number) => restore(typeof v === "string" ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, max) : "", book);
  const list = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n) : []).map((x) => t(x, 300)).filter(Boolean);
  return { summary: t(r.summary, 400), steps: list(r.steps, 12), prompt: t(r.prompt, 4000), checks: list(r.checks, 8) };
}

/** Team member names in free text (the owner's quick-add note) → their codes, like client names. */
export function redactStaff(text: string, staff: StaffBook): string {
  let out = text;
  const names = [...staff.nameOf.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [code, name] of names) {
    if (name.trim().length < 3) continue;
    out = out.replace(new RegExp(`(?<![A-Za-z0-9])${escape(name)}(?![A-Za-z0-9])`, "gi"), `[${code}]`);
  }
  return out;
}

/** A business name read from a picture → one of our clients, only on a clear match (else null). */
export function matchClientName(seen: string, book: Codebook): { slug: string; name: string } | null {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const n = norm(seen);
  if (n.length < 4) return null;
  const hits = [...book.clientOf.values()].filter((c) => {
    const m = norm(c.name);
    return m.length >= 4 && (m === n || m.includes(n) || n.includes(m));
  });
  return hits.length === 1 ? hits[0]! : null;
}

/** Quick add answer → drafts with real names (clients from codes, or a clear match on a name seen in the picture). */
export function restoreQuickAdd(raw: unknown, book: Codebook, staff: StaffBook): WorkOrderDrafts {
  const drafts = restoreWorkOrderDrafts(raw, book, staff);
  let i = 0;
  for (const o of asArr(asObj(raw).orders, 8)) {
    const title = typeof o.title === "string" ? o.title.trim() : "";
    if (!title) continue; // restoreWorkOrderDrafts dropped it too
    const d = drafts.orders[i++];
    if (d) d.aiDueDays = Number.isInteger(o.due_in_days) && (o.due_in_days as number) >= 0 && (o.due_in_days as number) <= 90 ? (o.due_in_days as number) : null;
    // "Our agency" (0022): internal work, no client.
    if (d && !d.clientSlug && typeof o.client === "string" && o.client.trim().toUpperCase() === AGENCY_AI_CODE) {
      d.clientSlug = AGENCY_SLUG;
      d.clientName = AGENCY_LABEL;
    }
    if (d && !d.clientSlug && typeof o.client_name_seen === "string") {
      const hit = matchClientName(o.client_name_seen.slice(0, 120), book);
      if (hit) {
        d.clientSlug = hit.slug;
        d.clientName = hit.name;
      }
    }
  }
  drafts.orders = drafts.orders.slice(0, 6);
  return drafts;
}
