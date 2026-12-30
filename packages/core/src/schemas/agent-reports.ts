import { z } from "zod";
import { AaErrorJson } from "#src/errors.ts";
import { EngagementId } from "#src/ids.ts";
import { PromptVersion } from "#src/ports/llm.ts";
import { NotAssessed, Proposal } from "#src/schemas/agent.ts";
import { ModelName } from "#src/schemas/model-provider.ts";
import { CitationClaim, MAX_CITATIONS, Span } from "#src/schemas/proposal.ts";
import { Count, PlainDate } from "#src/schemas/records.ts";
import { EngineLogRow } from "#src/schemas/rules.ts";
import { EvidenceLocation, evidenceLocationText, KeywordOnlyReason } from "#src/schemas/search.ts";

/**
 * What `aa map` and `aa ask` print with `--json` (P5-T4; FR-20, FR-21, FR-26). Both carry only
 * what the guards let through: a proposal's verified spans, and an answer only when every one of
 * its citations is a verified quote of a span the model was shown.
 */

/**
 * `aa map --json`: the proposal the agent loop recorded for each control mapped, in order, and
 * the engine record (the rules, then the model step).
 */
export const MapReport = z.strictObject({
  engagementId: EngagementId,
  proposals: z.array(Proposal),
  notAssessed: NotAssessed.optional(),
  engineRecord: z.array(EngineLogRow),
});
export type MapReport = z.infer<typeof MapReport>;

/** A proposed policy review conclusion and the citation that supports it. */
export const PolicyReviewClaim = z.strictObject({
  citation: Count.max(MAX_CITATIONS - 1),
  reviewState: z.enum(["overdue", "due", "not-due", "unapproved"]),
});
export type PolicyReviewClaim = z.infer<typeof PolicyReviewClaim>;

/** An answer as ask@1 and ask@3 write it; the citations are checked like a proposal's (FR-21). */
/** The longest answer ask@1 and ask@3 write: one part, the whole answer. */
export const MAX_LEGACY_ANSWER_CHARS = 8000;

export const AnswerDraft = z.strictObject({
  answer: z.string().min(1).max(MAX_LEGACY_ANSWER_CHARS),
  citations: z.array(CitationClaim).max(MAX_CITATIONS),
  insufficient: z.boolean().optional(),
  claims: z.array(PolicyReviewClaim).max(MAX_CITATIONS).optional(),
});
export type AnswerDraft = z.infer<typeof AnswerDraft>;

/** The most parts an answer is given in (ask@4, #273). */
export const MAX_ANSWER_PARTS = 8;
/** An answer's citations, every shown part's together: each part may cite `MAX_CITATIONS`. */
export const MAX_ANSWER_CITATIONS = MAX_ANSWER_PARTS * MAX_CITATIONS;
/** The longest part of an answer, so the parts together fit `MAX_ANSWER_CHARS`. */
export const MAX_ANSWER_PART_CHARS = 1000;
/** The longest answer shown: its parts joined, each with the correction code added to it. */
export const MAX_ANSWER_CHARS = 16_000;

/**
 * One part of an answer as ask@4 writes it (#273): a statement, the citations that support it,
 * and claims about a revision's review state, whose `citation` counts within this part's
 * citations. Each part is checked on its own, so one bad citation costs only its part.
 */
export const AnswerPartDraft = z.strictObject({
  text: z.string().min(1).max(MAX_ANSWER_PART_CHARS),
  citations: z.array(CitationClaim).max(MAX_CITATIONS),
  claims: z.array(PolicyReviewClaim).max(MAX_CITATIONS).optional(),
});
export type AnswerPartDraft = z.infer<typeof AnswerPartDraft>;

/**
 * An answer as ask@4 writes it: its parts, the parts of the question the spans do not show (no
 * citation needed to say so), and `insufficient` when they show no part of it.
 */
export const PartsDraft = z.strictObject({
  parts: z.array(AnswerPartDraft).min(1).max(MAX_ANSWER_PARTS),
  notShown: z.array(z.string().min(1).max(300)).max(MAX_ANSWER_PARTS).optional(),
  insufficient: z.boolean().optional(),
});
export type PartsDraft = z.infer<typeof PartsDraft>;

/** The most earlier turns a follow-up question is sent with (#273, A9). */
export const MAX_FOLLOW_UP_TURNS = 2;

/**
 * An earlier question of the conversation and the answer shown for it, sent with a follow-up so
 * a short question keeps its subject. Never evidence: every answer is checked on its own.
 */
export const AskTurn = z.strictObject({
  question: z.string().min(1).max(2000),
  answer: z.string().min(1).max(MAX_ANSWER_CHARS),
});
export type AskTurn = z.infer<typeof AskTurn>;

/**
 * How asking ended: an answer whose citations all verified (`answered`); after the one retry, the
 * parts backed by verified citations with the rest withheld (`partial`, ask@4); a draft that still
 * cited nothing, or a quote not in its span, after the one retry (`unsupported`, its words withheld);
 * an engagement with no evidence ingested yet (`no-files`) or no evidence found for the question
 * (`no-evidence`), the model not asked either way; or a model error.
 */
export const AskStatus = z.enum([
  "answered",
  "partial",
  "unsupported",
  "no-files",
  "no-evidence",
  "failed",
  "insufficient-evidence",
]);
export type AskStatus = z.infer<typeof AskStatus>;

/** Fixed reasons safe to expose without showing any of the rejected draft. */
export const AskWithheldReason = z.enum([
  "missing-citation",
  "invalid-quote",
  "screened-evidence",
  "screened-answer",
  "unverified-policy-review",
]);
export type AskWithheldReason = z.infer<typeof AskWithheldReason>;

/** A verified citation of an answer, with the stored path of the file it quotes. */
export const AskCitation = z.strictObject({
  span: Span,
  file: z.string().min(1),
  sourceLocation: EvidenceLocation.optional(),
});
export type AskCitation = z.infer<typeof AskCitation>;

/**
 * One part of a shown answer: the model's words, their verified citations, and the code's
 * correction when a review claim in it contradicted its cited fields (#273, A3), shown as a
 * marked note beside the part rather than in its place. An ask@1 or ask@3 answer is shown as one
 * part holding the whole answer, so a part may be as long as that answer.
 */
export const AnswerPart = z.strictObject({
  text: z.string().min(1).max(MAX_LEGACY_ANSWER_CHARS),
  citations: z.array(AskCitation).max(MAX_CITATIONS),
  correction: z.string().min(1).max(2000).optional(),
});
export type AnswerPart = z.infer<typeof AnswerPart>;

export const askCitationLocationText = ({ file, sourceLocation }: AskCitation): string =>
  evidenceLocationText(sourceLocation ?? { path: file });

const answerFields = {
  status: AskStatus,
  /** Only for `answered` and `partial`: the parts shown, joined. */
  answer: z.string().min(1).max(MAX_ANSWER_CHARS).optional(),
  /** Only for `answered` and `partial`: each part with its verified citations and any correction. */
  parts: z.array(AnswerPart).max(MAX_ANSWER_PARTS).optional(),
  /** What the answer says the spans do not show. */
  notShown: PartsDraft.shape.notShown,
  /** Only for `partial`: how many parts were withheld. */
  dropped: Count.max(MAX_ANSWER_PARTS).optional(),
  /** Every shown part's citations, in order. */
  citations: z.array(AskCitation).max(MAX_ANSWER_CITATIONS),
  /** The evidence spans the model was given. */
  spans: Count,
  model: ModelName,
  promptVersion: PromptVersion,
  asOf: PlainDate.optional(),
  /** Only for `failed`: the model call's error, as its code and fixed message. */
  error: AaErrorJson.optional(),
  /** For `unsupported`, and for `partial` why parts were withheld. No evidence or draft text. */
  reasonCodes: z.array(AskWithheldReason).max(AskWithheldReason.options.length).optional(),
};

/** What `answerQuestion` in `@aa/agent` gives. */
export const Answer = z.strictObject(answerFields);
export type Answer = z.infer<typeof Answer>;

/**
 * `aa ask --json`. `keywordOnly` says why the evidence search ran the keyword leg alone for this
 * answer, when it did (#269): shown as one line with the answer.
 */
export const AskReport = z.strictObject({
  engagementId: EngagementId,
  ...answerFields,
  keywordOnly: KeywordOnlyReason.optional(),
});
export type AskReport = z.infer<typeof AskReport>;

const ASK_NOTICE: Record<Exclude<AskStatus, "answered">, string> = {
  partial:
    "Part of the answer was withheld because its citations did not verify. Only the parts backed by verified quotes are shown.",
  unsupported:
    "The draft was withheld. Search for the source and review it directly, or ask a more specific question.",
  "no-files": "The engagement holds no evidence yet. Ingest evidence first.",
  "no-evidence": "No evidence matches the question. Try other search terms or add evidence.",
  failed: "The model gave no usable answer. Check the model configuration and try again.",
  "insufficient-evidence":
    "The retrieved evidence does not answer this question. Search with an exact identifier, rephrase the question, or add evidence.",
};

const REASON_TEXT: Record<AskWithheldReason, string> = {
  "missing-citation": "The draft gave no citation.",
  "invalid-quote": "A citation did not match the evidence sent to the model.",
  "screened-evidence": "A cited passage was flagged by evidence screening.",
  "screened-answer": "The draft was flagged by answer screening.",
  "unverified-policy-review":
    "The cited evidence did not establish an unambiguous approval state and review date for the assessment cutoff. Confirm the cutoff and check the approved revision.",
};

/** The line every answer from evidence carries: the cutoff it was judged at (#273, A1). */
export const askCutoffText = (asOf: PlainDate): string => `Judged as of ${asOf}.`;

/** The label of a correction the code added to a part of an answer (#273, A3). */
export const CORRECTION_LABEL = "Correction (checked against the cited fields)";

/** An answer's words as shown: each part, and the correction beside it when there is one. */
export const shownAnswerText = (answer: Pick<Answer, "answer" | "parts">): string =>
  answer.parts
    ?.map(({ text, correction }) =>
      correction === undefined ? text : `${text}\n${CORRECTION_LABEL}: ${correction}`,
    )
    .join("\n\n") ??
  answer.answer ??
  "";

export function askAnswerNotice(report: Pick<Answer, "status" | "reasonCodes">): string {
  const status = report.status === "answered" ? "failed" : report.status;
  return [
    ASK_NOTICE[status],
    ...(report.reasonCodes ?? []).map((reason) => REASON_TEXT[reason]),
  ].join(" ");
}
