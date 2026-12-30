import { describe, expect, test } from "bun:test";
import { ProposalId } from "@aa/core";
import {
  cycle,
  filterItems,
  hasNewSuggestion,
  NO_FILTER,
  needsAssessor,
  OUTCOME_FILTERS,
  STATUS_FILTERS,
  shownOutcome,
} from "#src/review/filter.ts";
import { statusLabel } from "#src/review/labels.ts";
import type { ReviewItem } from "#src/review/types.ts";
import { decisionFor, itemFor, proposalFor } from "./support.ts";

const proposed = itemFor(1);
const needs = itemFor(2, "needs-assessor");
const failed = itemFor(3, "failed");
const none = itemFor(4, "none");
const fifth = itemFor(5);
const decidedItem: ReviewItem = { ...fifth, decision: decisionFor(fifth, "Ineffective") };
// FR-31: a proposal made after the decision is a suggestion beside it.
const later: ReviewItem = { ...decidedItem, proposal: proposalFor(decidedItem.control.ismId) };
const items = [proposed, needs, failed, none, decidedItem, later];

describe("review filters", () => {
  test("status filters pick the rows they name", () => {
    const pick = (status: (typeof STATUS_FILTERS)[number]) =>
      filterItems(items, { status, outcome: "any" });
    expect(pick("all")).toEqual([0, 1, 2, 3, 4, 5]);
    expect(pick("undecided")).toEqual([0, 1, 2, 3]);
    expect(pick("needs-assessor")).toEqual([1, 2, 3]);
    expect(pick("decided")).toEqual([4, 5]);
    expect(pick("new-suggestion")).toEqual([5]);
  });

  test("the outcome filter reads the decision first, then the proposal", () => {
    expect(shownOutcome(decidedItem)).toBe("Ineffective");
    expect(shownOutcome(proposed)).toBe("Effective");
    expect(shownOutcome(none)).toBeUndefined();
    expect(filterItems(items, { status: "all", outcome: "Ineffective" })).toEqual([4, 5]);
    expect(filterItems(items, { status: "undecided", outcome: "Effective" })).toEqual([0, 1]);
  });

  test("a decision on the newest proposal is no new suggestion", () => {
    expect(hasNewSuggestion(decidedItem)).toBe(false);
    expect(hasNewSuggestion(later)).toBe(true);
    const older = {
      ...later,
      proposal: { ...later.proposal, id: ProposalId.parse("00000000-0000-7000-8000-000000000000") },
    };
    expect(hasNewSuggestion(older as ReviewItem)).toBe(false);
    expect(needsAssessor(decidedItem)).toBe(false);
  });

  test("a proposal made just before the decision, but stored after it, is a new suggestion", () => {
    const { ismId } = fifth.control;
    const proposal = proposalFor(ismId);
    const decision = { ...decisionFor(fifth, "Effective"), proposalId: fifth.proposal?.id };
    expect((proposal.id as string) < decision.id).toBe(true);
    expect(hasNewSuggestion({ ...fifth, proposal, decision })).toBe(true);
    const onNone = { ...decision, proposalId: undefined };
    expect(hasNewSuggestion({ ...fifth, proposal, decision: onNone })).toBe(true);
  });

  test("labels read without colour", () => {
    expect(items.map(statusLabel)).toEqual([
      "proposed",
      "needs assessor",
      "needs assessor",
      "needs assessor",
      "accepted",
      "new suggestion",
    ]);
  });

  test("cycle wraps round and every filter is reachable", () => {
    let status = NO_FILTER.status;
    const seen = new Set<string>();
    for (const _ of STATUS_FILTERS) {
      seen.add(status);
      status = cycle(STATUS_FILTERS, status);
    }
    expect(seen.size).toBe(STATUS_FILTERS.length);
    expect(status).toBe("all");
    expect(cycle(OUTCOME_FILTERS, "Not implemented")).toBe("any");
  });
});
