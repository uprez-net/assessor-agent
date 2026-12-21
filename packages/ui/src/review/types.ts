import type {
  Control,
  ControlDetails,
  Decision,
  Proposal,
  Result,
  ReviewDecisionRequest,
  ReviewDetailsRequest,
} from "@aa/core";

/**
 * What the review screen shows and hands back (P5-T5, FR-30, FR-31). The screen is pure: the CLI
 * loads these from the engagement and records what the assessor does through `onDecide`.
 */

/** One evidence chunk a proposal cites: its file, its text and the cited ranges in it. */
export interface ReviewEvidence {
  readonly file: string;
  /** The chunk's text, made safe for a terminal by the CLI (one character for one). */
  readonly text: string;
  /** UTF-16 offsets into `text`, end exclusive, as the guards verified them. */
  readonly spans: readonly { readonly start: number; readonly end: number }[];
}

/**
 * One control in the review queue: its newest proposal, its current decision and its current
 * details (#172, #173), if any.
 */
export interface ReviewItem {
  readonly control: Pick<Control, "ismId" | "statement">;
  readonly proposal?: Proposal | undefined;
  readonly decision?: Decision | undefined;
  readonly details?: ControlDetails | undefined;
  readonly evidence: readonly ReviewEvidence[];
}

/** What the assessor asked for on one control; the CLI adds who decided (one schema in core). */
export type DecisionRequest = ReviewDecisionRequest;

/** Records a decision: the stored decision, or why it was refused. */
export type DecideHandler = (request: DecisionRequest) => Promise<Result<Decision>>;

/** The details the assessor set on one control; the CLI adds the id, who and when. */
export type DetailsRequest = ReviewDetailsRequest;

/** Records a control's details: the stored record, or why it was refused. */
export type DetailsHandler = (request: DetailsRequest) => Promise<Result<ControlDetails>>;
