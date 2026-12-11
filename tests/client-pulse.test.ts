// Client Pulse (0049, docs/CLIENT_PULSE_PLAN.md M2 step 1). All data here is fictional.
import { describe, expect, it } from "vitest";
import { buildPulse, hasNewActivity, latestActivity, moodDropped, needsAttention, pickDueClients, waitingOnUsHours, waitLabel, type PulseInput } from "@/lib/message-pulse";

const NOW = new Date("2026-12-10T18:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

describe("pickDueClients", () => {
  const rows = [
    { clientId: "a", autoOn: true, checkedAt: hoursAgo(3) },
    { clientId: "b", autoOn: true, checkedAt: hoursAgo(0.5) }, // checked 30 minutes ago
    { clientId: "c", autoOn: false, checkedAt: hoursAgo(10) }, // switched off
    { clientId: "d", autoOn: true, checkedAt: "2000-01-01T00:00:00Z" }, // never checked
    { clientId: "e", autoOn: true, checkedAt: hoursAgo(1) },
  ];

  it("picks switched-on clients not checked in the last hour, longest-waiting first", () => {
    expect(pickDueClients(rows, NOW, 10)).toEqual(["d", "a", "e"]);
  });

  it("respects the per-visit limit", () => {
    expect(pickDueClients(rows, NOW, 2)).toEqual(["d", "a"]);
    expect(pickDueClients(rows, NOW, 0)).toEqual([]);
  });
});

describe("new activity and waiting time", () => {
  it("finds the newest message either way", () => {
    expect(latestActivity({ lastInboundAt: hoursAgo(5), lastOutboundAt: hoursAgo(2) })).toBe(hoursAgo(2));
    expect(latestActivity({ lastInboundAt: null, lastOutboundAt: null })).toBeNull();
    expect(latestActivity({ lastInboundAt: "not a date", lastOutboundAt: hoursAgo(1) })).toBe(hoursAgo(1));
  });

  it("only summarizes when something is newer than the last summary", () => {
    expect(hasNewActivity({ lastInboundAt: hoursAgo(1), lastOutboundAt: null }, hoursAgo(2))).toBe(true);
    expect(hasNewActivity({ lastInboundAt: hoursAgo(3), lastOutboundAt: hoursAgo(4) }, hoursAgo(2))).toBe(false);
    expect(hasNewActivity({ lastInboundAt: hoursAgo(3), lastOutboundAt: null }, null)).toBe(true);
    expect(hasNewActivity({ lastInboundAt: null, lastOutboundAt: null }, null)).toBe(false);
  });

  it("counts hours waiting only when the client spoke last", () => {
    expect(waitingOnUsHours({ lastInboundAt: hoursAgo(6), lastOutboundAt: hoursAgo(30) }, NOW)).toBe(6);
    expect(waitingOnUsHours({ lastInboundAt: hoursAgo(6), lastOutboundAt: hoursAgo(1) }, NOW)).toBeNull();
    expect(waitingOnUsHours({ lastInboundAt: hoursAgo(6), lastOutboundAt: null }, NOW)).toBe(6);
    expect(waitingOnUsHours({ lastInboundAt: null, lastOutboundAt: hoursAgo(1) }, NOW)).toBeNull();
  });

  it("labels waits in plain words", () => {
    expect(waitLabel(0)).toBe("under 1 hr");
    expect(waitLabel(1)).toBe("1 hr");
    expect(waitLabel(6)).toBe("6 hrs");
    expect(waitLabel(30)).toBe("1 day");
    expect(waitLabel(75)).toBe("3 days");
  });
});

describe("moodDropped", () => {
  it("is true when the latest known mood is worse than the one before", () => {
    expect(moodDropped(["worried", "happy"])).toBe(true);
    expect(moodDropped(["upset", "unclear", "neutral"])).toBe(true); // "unclear" is skipped
    expect(moodDropped(["happy", "worried"])).toBe(false);
    expect(moodDropped(["neutral", "neutral"])).toBe(false);
    expect(moodDropped(["upset"])).toBe(false);
    expect(moodDropped(["furious", "happy"])).toBe(false); // unknown = unclear
  });
});

describe("buildPulse", () => {
  const s = (mood: string, h: number, extra: Partial<{ waitingQuestions: string[]; ourPromises: string[] }> = {}) => ({
    mood,
    headline: `Headline ${mood} (sample)`,
    nextMove: "Call them (sample)",
    waitingQuestions: extra.waitingQuestions ?? [],
    ourPromises: extra.ourPromises ?? [],
    createdAt: hoursAgo(h),
  });
  const inputs: PulseInput[] = [
    { slug: "calm-co", name: "Calm Co (fictional)", autoOn: true, times: { lastInboundAt: hoursAgo(50), lastOutboundAt: hoursAgo(2) }, summaries: [s("happy", 2), s("happy", 30)] },
    { slug: "drop-co", name: "Drop Co (fictional)", autoOn: true, times: { lastInboundAt: hoursAgo(6), lastOutboundAt: hoursAgo(40) }, summaries: [s("worried", 1, { waitingQuestions: ["When live? (sample)", "Invoice? (sample)"] }), s("happy", 48)] },
    { slug: "wait-co", name: "Wait Co (fictional)", autoOn: false, times: { lastInboundAt: hoursAgo(30), lastOutboundAt: null }, summaries: [s("neutral", 3, { ourPromises: ["Friday (sample)"] })] },
    { slug: "new-co", name: "New Co (fictional)", autoOn: true, times: { lastInboundAt: null, lastOutboundAt: null }, summaries: [] },
    { slug: "old-co", name: "Old Co (fictional)", autoOn: true, times: { lastInboundAt: null, lastOutboundAt: null }, summaries: [s("upset", 24 * 70)] },
  ];
  const rows = buildPulse(inputs, NOW);

  it("puts a mood drop first, then upset/worried, then the longest wait", () => {
    expect(rows.map((r) => r.slug)).toEqual(["drop-co", "old-co", "wait-co", "calm-co", "new-co"]);
  });

  it("builds the timeline oldest to newest, last 8 weeks only", () => {
    expect(rows.find((r) => r.slug === "drop-co")!.dots).toEqual(["happy", "worried"]);
    expect(rows.find((r) => r.slug === "old-co")!.dots).toEqual([]); // 70 days old
    expect(rows.find((r) => r.slug === "old-co")!.mood).toBe("upset");
  });

  it("counts badges from the latest summary and the wait from message times", () => {
    const drop = rows.find((r) => r.slug === "drop-co")!;
    expect(drop).toMatchObject({ questions: 2, promises: 0, dropped: true, waitingHours: 6 });
    expect(rows.find((r) => r.slug === "wait-co")).toMatchObject({ promises: 1, waitingHours: 30, autoOn: false });
    expect(rows.find((r) => r.slug === "new-co")).toMatchObject({ mood: null, headline: null, waitingHours: null });
  });

  it("flags who needs attention", () => {
    expect(rows.filter(needsAttention).map((r) => r.slug)).toEqual(["drop-co", "old-co", "wait-co"]);
  });
});
