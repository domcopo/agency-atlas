// The Sales pipeline board (docs/SALES_COMMAND_CENTER_PLAN.md piece 1): columns, which card
// goes where, who may move what, and what a visit outcome does to a stage. Pure and tested
// (tests/pipeline.test.ts). The database enforces the same move rules (0038), so this is
// for showing the right buttons and checking before saving.
//
// Only Scout prospects move here; GoHighLevel leads keep their own read-only stages.

import type { ProspectStatus } from "@/lib/scout";

/** Board columns, left to right. */
export const BOARD_COLUMNS = [
  { id: "scouted", label: "Scouted" },
  { id: "given_out", label: "Given out" },
  { id: "visited", label: "Visited/Called" },
  { id: "talked", label: "Talked to owner" },
  { id: "interested", label: "Interested" },
  { id: "audit", label: "Wants audit" },
  { id: "proposal", label: "Proposal sent" },
  { id: "won", label: "Won" },
  { id: "lost", label: "Lost" },
] as const;
export type ColumnId = (typeof BOARD_COLUMNS)[number]["id"];

/** Stages a card can be moved to. Scouted and Given out are both "new": which one depends on whether it's given out. */
export const MOVE_TARGETS = ["new", "visited", "talked", "interested", "audit", "proposal", "won", "lost"] as const;
export type MoveTarget = (typeof MOVE_TARGETS)[number];

export const TARGET_LABEL: Record<MoveTarget, string> = {
  new: "Not visited yet",
  visited: "Visited/Called",
  talked: "Talked to owner",
  interested: "Interested",
  audit: "Wants audit",
  proposal: "Proposal sent",
  won: "Won",
  lost: "Lost",
};

export function asMoveTarget(v: string): MoveTarget | null {
  return (MOVE_TARGETS as readonly string[]).includes(v) ? (v as MoveTarget) : null;
}

/** The stage a column drops a card into (drag and drop). */
export function targetForColumn(col: ColumnId): MoveTarget {
  return col === "scouted" || col === "given_out" ? "new" : col;
}

/** How far along a stage is. Visit outcomes only ever move a card forward. Keep in step with private.scout_stage_rank (0038). */
export const STAGE_RANK: Record<string, number> = { new: 0, visited: 1, talked: 2, interested: 3, audit: 4, proposal: 5, won: 6 };

/** Which column a prospect sits in; null = not on the board (skipped, do not contact, in GoHighLevel). */
export function columnOf(p: { status: ProspectStatus; assignedTo: string | null }): ColumnId | null {
  switch (p.status) {
    case "new":
      return p.assignedTo ? "given_out" : "scouted";
    case "visited":
    case "talked":
    case "interested":
    case "audit":
    case "proposal":
    case "won":
      return p.status;
    case "lost":
    case "not_interested":
      return "lost";
    default:
      return null;
  }
}

export interface MoveCheck {
  role: string;
  me: string;
  card: { status: ProspectStatus; assignedTo: string | null; offers: readonly string[]; wonConfirmed: boolean };
  to: MoveTarget;
}

/** Can this person move this card there? Returns why not, or null when it's allowed. */
export function moveProblem({ role, me, card, to }: MoveCheck): string | null {
  const lead = role === "owner" || role === "manager";
  if (!lead && role !== "sales") return "Only the owner, managers and salespeople use the pipeline.";
  if (card.status === "do_not_contact" || card.status === "skipped" || card.status === "in_ghl") return "This business is off the board.";
  if (!lead && card.assignedTo !== me) return "Only your own cards. Claim it first.";
  if (card.wonConfirmed && role !== "owner") return "The owner confirmed this win; only the owner can move it.";
  if (to === "won" && card.offers.length === 0) return "Pick at least one offer before marking it Won.";
  const from = card.status === "not_interested" ? "lost" : card.status;
  if (from === to) return "It's already there.";
  return null;
}

/** Where a visit outcome moves a stage. Never backwards; null = no change. Keep in step with private.scout_visit_effect (0038). */
export function stageAfterOutcome(current: ProspectStatus, outcome: string): ProspectStatus | null {
  const reopen = current === "not_interested" || current === "lost";
  const forward = (to: ProspectStatus) => (reopen || (STAGE_RANK[current] ?? 99) < (STAGE_RANK[to] ?? -1) ? to : null);
  switch (outcome) {
    case "do_not_contact":
    case "no_soliciting":
      return "do_not_contact";
    case "not_interested":
      return current === "won" ? null : "not_interested";
    case "wants_audit":
      return forward("audit");
    case "interested":
      return forward("interested");
    case "owner":
      return forward("talked");
    case "not_in":
    case "staff":
      return reopen ? null : forward("visited");
    default:
      return null;
  }
}

export interface BoardCard {
  id: string;
  name: string;
  town: string | null;
  county: string | null;
  offers: string[];
  monthlyUsd: number;
  assignedTo: string | null;
  nextFollowUp: string | null;
  status: ProspectStatus;
  wonConfirmed: boolean;
  score: number;
}

export interface BoardFilter {
  /** A user id, "pool" for not given out, or empty for everyone. */
  rep?: string | null;
  county?: string | null;
  offer?: string | null;
}

export interface BoardColumn {
  id: ColumnId;
  label: string;
  cards: BoardCard[];
  totalUsd: number;
}

/** Cards per column after filters. Soonest follow-up first, then best score; Won: biggest first. */
export function buildBoard(cards: BoardCard[], filter: BoardFilter = {}): BoardColumn[] {
  const keep = cards.filter(
    (c) =>
      (!filter.rep || (filter.rep === "pool" ? c.assignedTo === null : c.assignedTo === filter.rep)) &&
      (!filter.county || (c.county ?? "").toLowerCase() === filter.county.toLowerCase()) &&
      (!filter.offer || c.offers.includes(filter.offer)),
  );
  return BOARD_COLUMNS.map((col) => {
    const inCol = keep
      .filter((c) => columnOf(c) === col.id)
      .sort((a, b) => (col.id === "won" ? b.monthlyUsd - a.monthlyUsd : (a.nextFollowUp ?? "9999").localeCompare(b.nextFollowUp ?? "9999") || b.score - a.score));
    return { id: col.id, label: col.label, cards: inCol, totalUsd: inCol.reduce((n, c) => n + c.monthlyUsd, 0) };
  });
}
