import {
  type AssessmentOutcome,
  aaError,
  createLimiter,
  currentProposals,
  Decision,
  type DecisionAction,
  DecisionId,
  err,
  type IsmId,
  type MemoryItem,
  ok,
  type Proposal,
  type ProposalId,
  type Result,
  sharedPer,
} from "@aa/core";
import {
  DECISIONS_TABLE,
  type EngagementStore,
  MEMORY_ITEMS_TABLE,
  PROPOSALS_TABLE,
  tableRecord,
} from "@aa/store";
import { decisionMemory, type MemoryContext, memoryAdded, prepareMemoryItem } from "#src/items.ts";

/**
 * Recording an assessor's decision (P5-T5, FR-30, FR-31, principle P4): the one write that sets a
 * control's outcome. Only the assessor's own actions call it (the review screen, through the CLI
 * wiring); the agent's tools are read-only and the loop records proposals, never decisions.
 */

/**
 * One turn at a time per engagement for storing a proposal and for recording a decision, so none
 * is stored between the check that a proposal is current and the decision on it (#302).
 */
const proposalTurns = sharedPer<EngagementStore, ReturnType<typeof createLimiter>>(createLimiter);

/** Stores a proposal the agent made; never while a decision is being recorded. */
export const recordProposal = (store: EngagementStore, proposal: Proposal) =>
  proposalTurns(store).run(() => store.insert(PROPOSALS_TABLE, proposal));

/** What the assessor did on one control, as the review screen hands it over. */
export interface AssessorAction {
  /** The proposal acted on; an accept or a reject always names one. */
  readonly proposalId?: ProposalId | undefined;
  readonly ismId: IsmId;
  readonly action: DecisionAction;
  /** The outcome set; an accept takes the proposal's, so it may leave this out. */
  readonly outcome?: AssessmentOutcome | undefined;
  /** Why, in the assessor's words; a reject must give one. */
  readonly reason?: string | undefined;
  /** Who decided, as the assessor's name is configured. */
  readonly assessor: string;
}

/** What was stored: the decision and the memory item it became. */
export interface RecordedDecision {
  readonly decision: Decision;
  readonly item: MemoryItem;
}

const INVALID = aaError(
  "USER_INVALID_ARGUMENT",
  "The decision is not valid: an accept or a reject names a proposal, and a reject says why",
);
const NO_PROPOSAL = aaError("USER_NOT_FOUND", "There is no proposal with this id");
const OTHER_CONTROL = aaError("USER_INVALID_ARGUMENT", "The proposal is for another control");
const NOTHING_TO_ACCEPT = aaError(
  "USER_INVALID_ARGUMENT",
  "The proposal has no outcome to accept; edit it to set one",
);
const NOT_ITS_OUTCOME = aaError(
  "USER_INVALID_ARGUMENT",
  "An accept keeps the proposal's outcome; edit it to set another",
);
const NOT_CURRENT = aaError(
  "USER_CONFLICT",
  "Not recorded: a newer proposal for this control was made since. Close the review and open it again to see it",
);
const NO_OUTCOME = aaError("USER_INVALID_ARGUMENT", "An edit or a reject sets an outcome");
const NO_REASON = aaError(
  "USER_INVALID_ARGUMENT",
  "An edit or a reject needs a written justification: say why",
);

/** The proposal acted on, checked to be for the same control; undefined when none is named. */
async function actedOn(
  context: MemoryContext,
  input: AssessorAction,
): Promise<Result<Proposal | undefined>> {
  if (input.proposalId === undefined) return ok(undefined);
  const proposal = await context.store.get(PROPOSALS_TABLE, input.proposalId);
  if (!proposal.ok) return proposal;
  if (proposal.value === null) return err(NO_PROPOSAL);
  return proposal.value.ismId === input.ismId ? ok(proposal.value) : err(OTHER_CONTROL);
}

/**
 * Refuses an action on anything but the control's current proposal, or on none when it has one: a
 * map may run beside the review (#302), and a decision on what it replaced would hide the new
 * proposal from the assessor.
 */
async function onCurrent(context: MemoryContext, input: AssessorAction): Promise<Result<void>> {
  const all = await context.store.listFields(PROPOSALS_TABLE, ["id", "ismId", "status"]);
  if (!all.ok) return all;
  const current = currentProposals(all.value).find(({ ismId }) => ismId === input.ismId);
  return current?.id === input.proposalId ? ok(undefined) : err(NOT_CURRENT);
}

/** The outcome the action sets: an accept's is the proposal's, any other is the assessor's. */
function outcomeOf(
  input: AssessorAction,
  proposal: Proposal | undefined,
): Result<AssessmentOutcome> {
  if (input.action !== "accept") {
    return input.outcome === undefined ? err(NO_OUTCOME) : ok(input.outcome);
  }
  if (proposal === undefined) return err(INVALID);
  if (proposal.outcome === undefined) return err(NOTHING_TO_ACCEPT);
  const kept = input.outcome === undefined || input.outcome === proposal.outcome;
  return kept ? ok(proposal.outcome) : err(NOT_ITS_OUTCOME);
}

/**
 * Records an assessor's action on a control: the `Decision`, and a `decision` memory item linked
 * to the control and the proposal's cited spans, so the correction shapes later proposals
 * (FR-31). `decision.recorded` and `memory.added` are audited first, then both rows are stored in
 * one transaction: both or neither. Nothing is changed on a refusal.
 */
export const recordDecision = (
  context: MemoryContext,
  input: AssessorAction,
): Promise<Result<RecordedDecision>> =>
  proposalTurns(context.store).run(() => decide(context, input));

async function decide(
  context: MemoryContext,
  input: AssessorAction,
): Promise<Result<RecordedDecision>> {
  const proposal = await actedOn(context, input);
  if (!proposal.ok) return proposal;
  const outcome = outcomeOf(input, proposal.value);
  if (!outcome.ok) return outcome;
  const reason = input.reason?.trim() ?? "";
  // The framework wants a justification for every outcome (#172): an accept carries the
  // proposal's, an edit or a reject the assessor's own. Not in the schema, so older decisions
  // recorded without one still read.
  if (input.action !== "accept" && reason === "") return err(NO_REASON);
  const parsed = Decision.safeParse({
    id: DecisionId.generate(),
    ...(input.proposalId !== undefined && { proposalId: input.proposalId }),
    ismId: input.ismId,
    action: input.action,
    outcome: outcome.value,
    ...(reason !== "" && { rationale: reason }),
    assessor: input.assessor,
    at: context.clock.now().toString(),
  });
  if (!parsed.success) return err(INVALID);
  const current = await onCurrent(context, input);
  if (!current.ok) return current;
  const decision = parsed.data;
  const item = await prepareMemoryItem(
    context,
    decisionMemory({ ...decision, reason, spans: proposal.value?.citations }),
  );
  if (!item.ok) return item;
  const { id: decisionId, proposalId, ismId, action } = decision;
  const audited = await context.audit({
    action: "decision.recorded",
    payload: {
      decisionId,
      ...(proposalId !== undefined && { proposalId }),
      ismId,
      action,
      outcome: decision.outcome,
    },
  });
  if (!audited.ok) return audited;
  const remembered = await context.audit(memoryAdded(item.value));
  if (!remembered.ok) return remembered;
  const stored = await context.store.insertAll([
    tableRecord(DECISIONS_TABLE, decision),
    tableRecord(MEMORY_ITEMS_TABLE, item.value),
  ]);
  return stored.ok ? ok({ decision, item: item.value }) : stored;
}

/** Every decision of the engagement, oldest first; `currentDecisions` (core) keeps the newest. */
export const listDecisions = (store: EngagementStore): Promise<Result<Decision[]>> =>
  store.list(DECISIONS_TABLE);
