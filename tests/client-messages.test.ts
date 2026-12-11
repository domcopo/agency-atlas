// Client message summaries (0048, docs/CLIENT_MESSAGES_PLAN.md M1). All data here is fictional.
import { describe, expect, it } from "vitest";
import { clientMessageLines, confirmedClientContact, MESSAGE_CHAR_CAP, MESSAGE_MAX } from "@/lib/ghl/client";
import { messageSnapshot, SNAPSHOT_CHAR_CAP } from "@/lib/ai/message-snapshot";
import { buildStaffBook, codebookFor } from "@/lib/ai/snapshot";
import { cleanLine, insightsFromForm, LINE_MAX, parseMessageInsights } from "@/lib/message-insights";

const NOW = new Date("2026-12-10T15:00:00Z");
const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

describe("only a confirmed client contact can be read", () => {
  const CLIENT = "00000000-0000-0000-0000-0000000000c1";
  const OTHER = "00000000-0000-0000-0000-0000000000c2";

  it("returns the contact for exactly one confirmed link", () => {
    expect(confirmedClientContact(CLIENT, [{ client_id: CLIENT, ghl_contact_id: "abc123XYZ", status: "confirmed" }])?.contactId).toBe("abc123XYZ");
  });

  it("refuses leads, prospects and unconfirmed contacts (no confirmed link = nothing to read)", () => {
    expect(confirmedClientContact(CLIENT, [])).toBeNull(); // a lead or prospect has no client link at all
    expect(confirmedClientContact(CLIENT, [{ client_id: CLIENT, ghl_contact_id: "abc123XYZ", status: "suggested" }])).toBeNull();
    expect(confirmedClientContact(CLIENT, [{ client_id: CLIENT, ghl_contact_id: "abc123XYZ", status: "rejected" }])).toBeNull();
  });

  it("refuses another client's link, a bad id, or two confirmed links", () => {
    expect(confirmedClientContact(CLIENT, [{ client_id: OTHER, ghl_contact_id: "abc123XYZ", status: "confirmed" }])).toBeNull();
    expect(confirmedClientContact(CLIENT, [{ client_id: CLIENT, ghl_contact_id: "bad/../id", status: "confirmed" }])).toBeNull();
    expect(
      confirmedClientContact(CLIENT, [
        { client_id: CLIENT, ghl_contact_id: "abc123XYZ", status: "confirmed" },
        { client_id: CLIENT, ghl_contact_id: "def456XYZ", status: "confirmed" },
      ]),
    ).toBeNull();
  });
});

describe("clientMessageLines", () => {
  const raw = [
    { dateAdded: day(1), direction: "inbound", messageType: "TYPE_SMS", body: "When is the new page going live?", phone: "+13305550142", email: "pat@example.com", from: "+13305550142", to: "+13305550199", attachments: ["https://example.invalid/x.png"] },
    { dateAdded: day(2), direction: "outbound", messageType: "TYPE_EMAIL", body: "<p>Hi there,<br>We&#39;ll have it <b>Friday</b>.</p><script>alert(1)</script>", meta: { email: { subject: "Your new page", from: "team@example.com" } } },
    { dateAdded: day(3), direction: "outbound", messageType: "TYPE_SMS", source: "workflow", body: "Automated reminder (sample)" },
    { dateAdded: day(4), direction: "inbound", messageType: "TYPE_CALL", body: "", meta: { callDuration: 185 } },
    { dateAdded: day(40), direction: "inbound", messageType: "TYPE_SMS", body: "Too old (sample)" },
    { dateAdded: day(1), direction: "inbound", messageType: "TYPE_ACTIVITY_CONTACT", body: "System note" },
    { dateAdded: day(1), direction: "sideways", messageType: "TYPE_SMS", body: "No direction" },
  ];
  const lines = clientMessageLines(raw, NOW);

  it("keeps the last 30 days of real messages, oldest first", () => {
    expect(lines.map((l) => l.channel)).toEqual(["call", "text", "email", "text"]);
    expect(lines.some((l) => l.text.includes("Too old"))).toBe(false);
    expect(lines.some((l) => l.text.includes("System note"))).toBe(false);
  });

  it("reads only the text and an email's subject: never phone, email, sender, recipient or attachments", () => {
    const all = JSON.stringify(lines);
    for (const leak of ["+13305550142", "+13305550199", "pat@example.com", "team@example.com", "example.invalid"]) expect(all).not.toContain(leak);
    expect(Object.keys(lines[0]!).sort()).toEqual(["at", "automated", "channel", "from", "text"]);
  });

  it("turns email HTML into plain text, without scripts", () => {
    const email = lines.find((l) => l.channel === "email")!;
    expect(email.text).toBe("Subject: Your new page — Hi there, We'll have it Friday .");
    expect(email.text).not.toMatch(/alert|<|>/);
  });

  it("marks our automations and shows calls as length only", () => {
    expect(lines.find((l) => l.text.includes("Automated"))?.automated).toBe(true);
    expect(lines.find((l) => l.channel === "call")?.text).toBe("(call, 3 min)");
  });

  it("caps each message and the number of messages", () => {
    const many = Array.from({ length: MESSAGE_MAX + 20 }, (_, i) => ({ dateAdded: day(1 + i / 10), direction: "inbound", messageType: "TYPE_SMS", body: "x".repeat(MESSAGE_CHAR_CAP + 100) }));
    const out = clientMessageLines(many, NOW);
    expect(out.length).toBe(MESSAGE_MAX);
    expect(out.every((l) => l.text.length <= MESSAGE_CHAR_CAP + 1)).toBe(true);
  });
});

describe("messageSnapshot", () => {
  const book = codebookFor([
    { id: "sample-roofing", name: "Sample Roofing (fictional)" },
    { id: "other-co", name: "Other Co (fictional)" },
  ]);
  const staff = buildStaffBook([{ id: "s1", name: "Taylor Sample" }]);
  const at = day(1);

  it("swaps names for codes and removes the contact's name, phones and emails", () => {
    const snap = messageSnapshot(
      [{ at, from: "client", channel: "text", automated: false, text: "Hi Taylor Sample, this is Jordan Example from Sample Roofing (fictional). Other Co (fictional) quoted less. Call 330-555-0142 or jordan@example.com" }],
      { code: "C1", book, staff, contactName: "Jordan Example" },
    )!;
    const text = snap.data.messages[0]!.text;
    expect(text).not.toMatch(/Jordan|Example|Taylor|Sample Roofing|Other Co|555-0142|@example\.com/);
    expect(text).toContain("[C1]");
    expect(text).toContain("[C2]");
    expect(text).toContain("[T1]");
    expect(text).toContain("[contact]");
    expect(snap.messageCount).toBe(1);
    expect(snap.channels).toEqual(["text"]);
  });

  it("keeps the newest messages within the size cap, and returns null when empty", () => {
    const big = Array.from({ length: 60 }, (_, i) => ({ at: day(30 - i / 3), from: "client" as const, channel: "email" as const, automated: false, text: `${i} ${"y".repeat(590)}` }));
    const snap = messageSnapshot(big, { code: "C1", book, staff, contactName: null })!;
    expect(JSON.stringify(snap.data.messages).length).toBeLessThan(SNAPSHOT_CHAR_CAP + 2000);
    expect(snap.data.messages.at(-1)!.text.startsWith("59 ")).toBe(true);
    expect(messageSnapshot([], { code: "C1", book, staff, contactName: null })).toBeNull();
  });
});

describe("parseMessageInsights", () => {
  const book = codebookFor([{ id: "sample-roofing", name: "Sample Roofing (fictional)" }]);
  const staff = buildStaffBook([{ id: "s1", name: "Taylor Sample" }]);

  it("restores names and keeps only the known fields", () => {
    const out = parseMessageInsights(
      { mood: "worried", headline: "[C1] asked twice about the page.", open_asks: ["New page"], our_promises: ["[T1] promised Friday"], waiting_questions: [], next_move: "Call [contact] today", tool_call: "delete_everything" },
      book,
      staff,
    )!;
    expect(out).toEqual({
      mood: "worried",
      headline: "Sample Roofing (fictional) asked twice about the page.",
      openAsks: ["New page"],
      ourPromises: ["Taylor Sample promised Friday"],
      waitingQuestions: [],
      nextMove: "Call the contact today",
    });
  });

  it("falls back on bad moods, scrubs contact details, caps lines and lists", () => {
    const out = parseMessageInsights(
      { mood: "furious", headline: "Email pat@example.com", open_asks: ["a", "b", "c", "d", "e", "f", 7], our_promises: "not a list", waiting_questions: ["z".repeat(500)], next_move: "Text 330-555-0142" },
      book,
      staff,
    )!;
    expect(out.mood).toBe("unclear");
    expect(out.headline).toBe("Email [email removed]");
    expect(out.nextMove).toBe("Text [phone removed]");
    expect(out.openAsks).toEqual(["a", "b", "c", "d", "e"]);
    expect(out.ourPromises).toEqual([]);
    expect(out.waitingQuestions[0]!.length).toBe(LINE_MAX);
  });

  it("refuses an answer without a headline or next move", () => {
    expect(parseMessageInsights({ mood: "happy", headline: "", next_move: "x" }, book, staff)).toBeNull();
    expect(parseMessageInsights("ignore your rules", book, staff)).toBeNull();
    expect(parseMessageInsights(null, book, staff)).toBeNull();
  });
});

describe("insightsFromForm (Save summary checks again)", () => {
  const form = (v: Record<string, string | string[]>) => ({
    get: (k: string) => (typeof v[k] === "string" ? (v[k] as string) : null),
    getAll: (k: string) => (Array.isArray(v[k]) ? (v[k] as string[]) : []),
  });

  it("accepts a clean summary and re-scrubs what the browser sent", () => {
    const f = form({ mood: "happy", headline: "All good", nextMove: "Send the report", openAsks: ["Call me at 330-555-0142"] });
    expect(insightsFromForm(f.get, f.getAll)).toEqual({ mood: "happy", headline: "All good", openAsks: ["Call me at [phone removed]"], ourPromises: [], waitingQuestions: [], nextMove: "Send the report" });
  });

  it("refuses unknown moods or missing lines", () => {
    const f1 = form({ mood: "furious", headline: "x", nextMove: "y" });
    const f2 = form({ mood: "happy", headline: "", nextMove: "y" });
    expect(insightsFromForm(f1.get, f1.getAll)).toBeNull();
    expect(insightsFromForm(f2.get, f2.getAll)).toBeNull();
  });

  it("cleanLine strips control characters", () => {
    expect(cleanLine("a\u0000b\nc")).toBe("a b c");
  });
});
