import { z } from "zod";
import { AaErrorJson } from "#src/errors.ts";
import { EngagementId } from "#src/ids.ts";
import { PromptVersion } from "#src/ports/llm.ts";
import { Proposal } from "#src/schemas/agent.ts";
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
  engineRecord: z.array(EngineLogRow),
});
export type MapReport = z.infer<typeof MapReport>;

/** A proposed policy review conclusion and the citation that supports it. */
export const PolicyReviewClaim = z.strictObject({
  citation: Count.max(MAX_CITATIONS - 1),
  reviewState: z.enum(["overdue", "due", "not-due", "unapproved"]),
});
export type PolicyReviewClaim = z.infer<typeof PolicyReviewClaim>;

/** An answer as the model writes it; the citations are checked like a proposal's (FR-21). */
export const AnswerDraft = z.strictObject({
  answer: z.string().min(1).max(8000),
  citations: z.array(CitationClaim).max(MAX_CITATIONS),
  insufficient: z.boolean().optional(),
  claims: z.array(PolicyReviewClaim).max(MAX_CITATIONS).optional(),
});
export type AnswerDraft = z.infer<typeof AnswerDraft>;

/**
 * How asking ended: an answer whose citations all verified (`answered`); a draft that still cited
 * nothing, or a quote not in its span, after the one retry (`unsupported`, its words withheld);
 * an engagement with no evidence ingested yet (`no-files`) or no evidence found for the question
 * (`no-evidence`), the model not asked either way; or a model error.
 */
export const AskStatus = z.enum([
  "answered",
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

export const askCitationLocationText = ({ file, sourceLocation }: AskCitation): string =>
  evidenceLocationText(sourceLocation ?? { path: file });

const answerFields = {
  status: AskStatus,
  /** Only for `answered`. */
  answer: AnswerDraft.shape.answer.optional(),
  citations: z.array(AskCitation).max(MAX_CITATIONS),
  /** The evidence spans the model was given. */
  spans: Count,
  model: ModelName,
  promptVersion: PromptVersion,
  asOf: PlainDate.optional(),
  /** Only for `failed`: the model call's error, as its code and fixed message. */
  error: AaErrorJson.optional(),
  /** Only for `unsupported`. No evidence or draft text. */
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

export function askAnswerNotice(report: Pick<Answer, "status" | "reasonCodes">): string {
  const status = report.status === "answered" ? "failed" : report.status;
  return [
    ASK_NOTICE[status],
    ...(report.reasonCodes ?? []).map((reason) => REASON_TEXT[reason]),
  ].join(" ");
}
