// Pipeline board rules (src/lib/pipeline.ts) and offers (src/lib/offers.ts). Fictional data only.

import { describe, expect, it } from "vitest";
import { cleanOffers, dealMonthlyUsd, formatMonthly, SALES_OFFERS } from "@/lib/offers";
import { buildBoard, columnOf, moveProblem, stageAfterOutcome, targetForColumn, type BoardCard } from "@/lib/pipeline";

const card = (id: string, over: Partial<BoardCard> = {}): BoardCard => ({
  id,
  name: `Sample ${id} (fictional)`,
  town: "Austintown",
  county: "Mahoning",
  offers: [],
  monthlyUsd: 0,
  assignedTo: null,
  nextFollowUp: null,
  status: "new",
  wonConfirmed: false,
  score: 50,
  ...over,
});

describe("offers", () => {
  it("prices: Website $97, SEO $297, Google Ads $1,500", () => {
    expect(SALES_OFFERS.map((o) => [o.id, o.monthlyUsd])).toEqual([["website", 97], ["seo", 297], ["ads", 1500]]);
  });
  it("monthly value = sum of offers unless the owner overrides it", () => {
    expect(dealMonthlyUsd(["website", "seo"])).toBe(394);
    expect(dealMonthlyUsd(["website", "seo", "ads"])).toBe(1894);
    expect(dealMonthlyUsd(["seo"], 250)).toBe(250);
    expect(dealMonthlyUsd([], null)).toBe(0);
    expect(formatMonthly(1894)).toBe("$1,894/mo");
  });
  it("cleans offers: known ones only, no repeats, standard order", () => {
    expect(cleanOffers(["ads", "seo", "seo", "billboards", "website"])).toEqual(["website", "seo", "ads"]);
  });
});

describe("columns", () => {
  it("new splits into Scouted / Given out by assignment; not interested sits in Lost; off-board statuses have no column", () => {
    expect(columnOf({ status: "new", assignedTo: null })).toBe("scouted");
    expect(columnOf({ status: "new", assignedTo: "rep1" })).toBe("given_out");
    expect(columnOf({ status: "talked", assignedTo: "rep1" })).toBe("talked");
    expect(columnOf({ status: "not_interested", assignedTo: "rep1" })).toBe("lost");
    expect(columnOf({ status: "do_not_contact", assignedTo: "rep1" })).toBeNull();
    expect(columnOf({ status: "skipped", assignedTo: null })).toBeNull();
    expect(targetForColumn("given_out")).toBe("new");
    expect(targetForColumn("proposal")).toBe("proposal");
  });

  it("builds the board with filters, totals and ordering", () => {
    const cards = [
      card("a", { status: "won", offers: ["seo"], monthlyUsd: 297, assignedTo: "rep1" }),
      card("b", { status: "won", offers: ["ads"], monthlyUsd: 1500, assignedTo: "rep2", county: "Trumbull" }),
      card("c", { status: "interested", assignedTo: "rep1", nextFollowUp: "2026-11-30" }),
      card("d", { status: "interested", assignedTo: "rep1", nextFollowUp: "2026-11-26" }),
      card("e"),
      card("f", { status: "do_not_contact" }),
    ];
    const board = buildBoard(cards);
    expect(board.map((c) => c.id)).toEqual(["scouted", "given_out", "visited", "talked", "interested", "audit", "proposal", "won", "lost"]);
    const won = board.find((c) => c.id === "won")!;
    expect(won.cards.map((c) => c.id)).toEqual(["b", "a"]);
    expect(won.totalUsd).toBe(1797);
    expect(board.find((c) => c.id === "interested")!.cards.map((c) => c.id)).toEqual(["d", "c"]);
    expect(board.flatMap((c) => c.cards).map((c) => c.id)).not.toContain("f");
    expect(buildBoard(cards, { rep: "rep2" }).flatMap((c) => c.cards).map((c) => c.id)).toEqual(["b"]);
    expect(buildBoard(cards, { rep: "pool" }).flatMap((c) => c.cards).map((c) => c.id)).toEqual(["e"]);
    expect(buildBoard(cards, { county: "trumbull" }).flatMap((c) => c.cards).map((c) => c.id)).toEqual(["b"]);
    expect(buildBoard(cards, { offer: "seo" }).flatMap((c) => c.cards).map((c) => c.id)).toEqual(["a"]);
  });
});

describe("stage moves", () => {
  const mine = { status: "visited" as const, assignedTo: "rep1", offers: [] as string[], wonConfirmed: false };
  it("reps move only their own cards; owner and managers move any", () => {
    expect(moveProblem({ role: "sales", me: "rep1", card: mine, to: "talked" })).toBeNull();
    expect(moveProblem({ role: "sales", me: "rep2", card: mine, to: "talked" })).toMatch(/own cards/);
    expect(moveProblem({ role: "sales", me: "rep1", card: { ...mine, assignedTo: null }, to: "talked" })).toMatch(/Claim/);
    expect(moveProblem({ role: "manager", me: "m1", card: mine, to: "proposal" })).toBeNull();
    expect(moveProblem({ role: "developer", me: "d1", card: mine, to: "talked" })).toMatch(/Only the owner/);
  });
  it("Won needs an offer; a confirmed win only moves for the owner; off-board cards don't move", () => {
    expect(moveProblem({ role: "sales", me: "rep1", card: mine, to: "won" })).toMatch(/offer/);
    expect(moveProblem({ role: "sales", me: "rep1", card: { ...mine, offers: ["seo"] }, to: "won" })).toBeNull();
    const confirmed = { ...mine, status: "won" as const, offers: ["seo"], wonConfirmed: true };
    expect(moveProblem({ role: "sales", me: "rep1", card: confirmed, to: "lost" })).toMatch(/owner confirmed/);
    expect(moveProblem({ role: "manager", me: "m1", card: confirmed, to: "lost" })).toMatch(/owner confirmed/);
    expect(moveProblem({ role: "owner", me: "o1", card: confirmed, to: "lost" })).toBeNull();
    expect(moveProblem({ role: "owner", me: "o1", card: { ...mine, status: "do_not_contact" }, to: "new" })).toMatch(/off the board/);
    expect(moveProblem({ role: "owner", me: "o1", card: { ...mine, status: "not_interested" }, to: "lost" })).toMatch(/already/);
  });
});

describe("visit outcomes move the stage forward only", () => {
  it("maps outcomes to stages", () => {
    expect(stageAfterOutcome("new", "not_in")).toBe("visited");
    expect(stageAfterOutcome("new", "owner")).toBe("talked");
    expect(stageAfterOutcome("visited", "interested")).toBe("interested");
    expect(stageAfterOutcome("interested", "wants_audit")).toBe("audit");
    expect(stageAfterOutcome("talked", "not_interested")).toBe("not_interested");
    expect(stageAfterOutcome("audit", "do_not_contact")).toBe("do_not_contact");
    expect(stageAfterOutcome("new", "no_soliciting")).toBe("do_not_contact");
  });
  it("never moves a card backwards; a lost card comes back when they warm up again", () => {
    expect(stageAfterOutcome("proposal", "owner")).toBeNull();
    expect(stageAfterOutcome("interested", "not_in")).toBeNull();
    expect(stageAfterOutcome("audit", "interested")).toBeNull();
    expect(stageAfterOutcome("won", "not_interested")).toBeNull();
    expect(stageAfterOutcome("not_interested", "interested")).toBe("interested");
    expect(stageAfterOutcome("not_interested", "not_in")).toBeNull();
  });
});
