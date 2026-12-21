import { z } from "zod";
import { AaErrorJson } from "#src/errors.ts";
import { EngagementId } from "#src/ids.ts";
import { PromptVersion } from "#src/ports/llm.ts";
import { Proposal } from "#src/schemas/agent.ts";
import { ModelName } from "#src/schemas/model-provider.ts";
import { CitationClaim, MAX_CITATIONS, Span } from "#src/schemas/proposal.ts";
import { Count } from "#src/schemas/records.ts";
import { EngineLogRow } from "#src/schemas/rules.ts";
import { EvidenceLocation, evidenceLocationText } from "#src/schemas/search.ts";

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

/** An answer as the model writes it; the citations are checked like a proposal's (FR-21). */
export const AnswerDraft = z.strictObject({
  answer: z.string().min(1).max(8000),
  citations: z.array(CitationClaim).max(MAX_CITATIONS),
});
export type AnswerDraft = z.infer<typeof AnswerDraft>;

/**
 * How asking ended: an answer whose citations all verified (`answered`); a draft that still cited
 * nothing, or a quote not in its span, after the one retry (`unsupported`, its words withheld);
 * an engagement with no evidence ingested yet (`no-files`) or no evidence found for the question
 * (`no-evidence`), the model not asked either way; or a model error.
 */
export const AskStatus = z.enum(["answered", "unsupported", "no-files", "no-evidence", "failed"]);
export type AskStatus = z.infer<typeof AskStatus>;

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
  /** Only for `failed`: the model call's error, as its code and fixed message. */
  error: AaErrorJson.optional(),
};

/** What `answerQuestion` in `@aa/agent` gives. */
export const Answer = z.strictObject(answerFields);
export type Answer = z.infer<typeof Answer>;

/** `aa ask --json`. */
export const AskReport = z.strictObject({ engagementId: EngagementId, ...answerFields });
export type AskReport = z.infer<typeof AskReport>;
