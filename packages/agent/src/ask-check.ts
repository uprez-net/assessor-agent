import {
  type AnswerPart,
  type AnswerPartDraft,
  type AskWithheldReason,
  evidenceLocation,
  ok,
  type PlainDate,
  type Result,
} from "@aa/core";
import { type GuardEvidence, screenText } from "@aa/guards";
import { type AskSpan, checkSpanCitations } from "#src/ask-spans.ts";
import { checkPolicyReview } from "#src/policy-review.ts";
import type { FilePaths } from "#src/sources.ts";

/** What checking needs besides the parts: the evidence, the spans sent, the question and cutoff. */
export interface CheckContext {
  readonly evidence: GuardEvidence;
  readonly spans: ReadonlyMap<string, AskSpan>;
  readonly paths: FilePaths;
  /** The question, with the one before it for a follow-up: what the review trigger reads. */
  readonly question: string;
  readonly asOf: PlainDate | undefined;
  /** A draft that says the spans answer no part of the question needs no citation. */
  readonly insufficient: boolean;
}

/**
 * One part as checked: shown with its verified citations and any correction (`shown`), or
 * withheld (`undefined`); why, if any check failed; and which of its citations were refused.
 */
export interface CheckedPart {
  readonly shown: AnswerPart | undefined;
  readonly reasonCodes: readonly AskWithheldReason[];
  readonly refused: readonly number[];
}

/**
 * Checks one part on its own (FR-21, #273): every citation must cite a span that was sent with a
 * quote found word for word in it, outside flagged text; the part's words must pass the screen;
 * and a part that gives a policy's review state must carry claims that verify. A part with at
 * least one verified citation and no failed screen or review check is shown with only its
 * verified citations; the refused ones are reported, so the caller decides whether a part with
 * refusals may stand.
 */
export async function checkPart(
  part: AnswerPartDraft,
  context: CheckContext,
): Promise<Result<CheckedPart>> {
  const offeredAt = part.citations.flatMap(({ chunkId }, index) =>
    context.spans.has(chunkId) ? [index] : [],
  );
  const offered = offeredAt.map(
    (index) => part.citations[index] as AnswerPartDraft["citations"][0],
  );
  const checks = await checkSpanCitations(offered, context.spans, context.evidence);
  if (!checks.ok) return checks;
  const byIndex = part.citations.map((_, index) => {
    const check = checks.value[offeredAt.indexOf(index)];
    return check?.status === "verified" && !check.flagged ? check : undefined;
  });
  const refused = byIndex.flatMap((check, index) => (check === undefined ? [index] : []));
  const reasonCodes: AskWithheldReason[] = [];
  if (!context.insufficient && part.citations.length === 0) reasonCodes.push("missing-citation");
  if (offered.length < part.citations.length || checks.value.some((c) => c.status !== "verified"))
    reasonCodes.push("invalid-quote");
  if (checks.value.some((check) => check.status === "verified" && check.flagged))
    reasonCodes.push("screened-evidence");
  if (screenText(part.text).length > 0) reasonCodes.push("screened-answer");
  const verified = byIndex.filter((check) => check !== undefined);
  const screened = reasonCodes.includes("screened-answer");
  if (verified.length === 0 || screened) return ok({ shown: undefined, reasonCodes, refused });
  const review = context.insufficient
    ? ({ kind: "kept" } as const)
    : checkPolicyReview(context.question, part, byIndex, context.asOf);
  if (review.kind === "unverified") {
    return ok({
      shown: undefined,
      reasonCodes: [...reasonCodes, "unverified-policy-review"],
      refused,
    });
  }
  const citations = verified.map(({ span, chunk }) => {
    const file = context.paths.get(chunk.fileId) ?? "unknown";
    return { span, file, sourceLocation: evidenceLocation(file, chunk) };
  });
  const correction = review.kind === "corrected" ? { correction: review.correction } : {};
  return ok({ shown: { text: part.text, citations, ...correction }, reasonCodes, refused });
}
