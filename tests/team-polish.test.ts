// Developer polish (2026-11-30): BizToad sees a developer's role guide, own goals and
// "Done when"; "Copy for Claude Code" builds a prompt with no AI. All names are fictional.
import { describe, expect, it } from "vitest";
import { buildDeveloperToadFacts } from "@/lib/ai/toad-snapshot";
import { buildStaffBook, codebookFor } from "@/lib/ai/snapshot";
import type { ClientAction } from "@/lib/types";
import { claudeCodePrompt } from "@/lib/work-orders";

const work: ClientAction = {
  id: "a1", kind: "work_order", title: "Fix the contact form for Pat Example (fictional)", notes: "Owner asked by phone 330 555 0123", priority: "high", status: "in_progress",
  dueOn: "2026-12-02", doneAt: null, createdAt: "2026-11-25", ownerId: "s1", ownerName: "Dev Sample", client: { slug: "pat", dbId: "", name: "Pat Example (fictional)" },
  leadGhlId: null, steps: "Check the form\nSend a test", stepsDone: [1], reviewNote: "Write to pat@example.com when done", doneWhen: "A test message reaches the test inbox",
  links: ["https://example.com/contact"],
};

describe("developer BizToad gets guide, goals and Done when", () => {
  const book = codebookFor([{ id: "pat", name: "Pat Example (fictional)" }]);
  const staff = buildStaffBook([{ id: "s1", name: "Dev Sample" }]);
  const facts = buildDeveloperToadFacts({
    today: "2026-11-30", askerCode: "T1", work: [work], contacts: [], book, staff,
    guide: [{ title: "Your duties", body: "Keep Pat Example (fictional)'s site fast." }],
    goals: [{ goal: "Finish 5 work orders this week", dueOn: "2026-12-05" }],
  });
  const text = JSON.stringify(facts);
  it("adds them, with client names coded", () => {
    expect(facts.my_open_work[0]).toMatchObject({ done_when: "A test message reaches the test inbox" });
    expect(facts.my_goals).toEqual([{ goal: "Finish 5 work orders this week", due: "2026-12-05" }]);
    expect(facts.my_role_guide[0]!.section).toBe("Your duties");
    expect(text).not.toContain("Pat Example");
  });
  it("still works with no guide or goals", () => {
    const f = buildDeveloperToadFacts({ today: "2026-11-30", askerCode: null, work: [], contacts: [], book, staff });
    expect(f.my_goals).toEqual([]);
    expect(f.my_role_guide).toEqual([]);
  });
});

describe("Copy for Claude Code", () => {
  const p = claudeCodePrompt(work);
  it("has the task, due date, Done when, ticked steps, notes, links and the review note", () => {
    expect(p).toContain("for Pat Example (fictional).");
    expect(p).toContain("Task: Fix the contact form");
    expect(p).toContain("Due: 2026-12-02");
    expect(p).toContain("Done when: A test message reaches the test inbox");
    expect(p).toContain("1. [x] Check the form");
    expect(p).toContain("2. [ ] Send a test");
    expect(p).toContain("- https://example.com/contact");
    expect(p).toContain("A manager sent it back");
  });
  it("blanks emails and phone numbers", () => {
    expect(p).not.toContain("pat@example.com");
    expect(p).not.toContain("555 0123");
    expect(p).toContain("[email removed]");
    expect(p).toContain("[phone removed]");
  });
  it("names our own agency for internal work and skips empty parts", () => {
    const q = claudeCodePrompt({ ...work, client: null, internal: true, steps: null, notes: null, reviewNote: null, doneWhen: null, links: [], dueOn: null });
    expect(q).toContain("for our own agency.");
    expect(q).not.toContain("Steps");
    expect(q).not.toContain("Due:");
  });
});
