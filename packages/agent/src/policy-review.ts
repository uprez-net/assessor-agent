import { type AnswerDraft, PlainDate, type PolicyReviewClaim } from "@aa/core";
import type { supporting } from "@aa/guards";
import { type FrontField, frontFieldValue } from "@aa/rules";

const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/g;
const DATED_CUTOFF = /\b(?:as[ -]of|assessment (?:date|cutoff))\s*:?\s*(\d{4}-\d{2}-\d{2})\b/gi;
const POLICY = /\b(?:polic(?:y|ies)|procedure|revision)\b/i;
const ASSESSMENT =
  /\b(?:current|overdue|up.to.date|approved|approval|in (?:effect|force)|valid|superseded|appl(?:y|ies|icable)|effective(?:ness)?|expired)\b/i;

export function assessmentCutoff(question: string, explicit?: PlainDate): PlainDate | undefined {
  if (explicit !== undefined) return explicit;
  const named = [...question.matchAll(DATED_CUTOFF)].map((match) => match[1]);
  const dates = new Set(named.length ? named : question.match(ISO_DATE));
  return dates.size === 1 ? PlainDate.safeParse([...dates][0]).data : undefined;
}

export function policyReviewNeeded(
  question: string,
  draft: AnswerDraft,
  asOf?: PlainDate,
): boolean {
  if (draft.claims?.length) return true;
  const text = `${question}\n${draft.answer}`;
  return (
    POLICY.test(text) && (ASSESSMENT.test(text) || (asOf !== undefined && /\breview\b/i.test(text)))
  );
}

const values = (lines: readonly string[], field: FrontField) =>
  new Set(
    lines.flatMap((line) => {
      const value = frontFieldValue(line, field);
      return value === undefined ? [] : [value.toLowerCase()];
    }),
  );

/** Only full source lines within a verified quote can supply a field. */
function completeLines({ span, chunk }: ReturnType<typeof supporting>[number]): string[] {
  const { start, end, quote } = span;
  const lines = quote.replaceAll("\r\n", "\n").split("\n");
  if (start > 0 && chunk.text[start - 1] !== "\n") lines.shift();
  if (end < chunk.text.length && !/^[\r\n]/.test(chunk.text.slice(end, end + 1))) lines.pop();
  return lines;
}

/** A policy review conclusion is generated from its cited fields, never from the draft's prose. */
export function verifiedPolicyReview(
  claims: readonly PolicyReviewClaim[],
  evidence: ReturnType<typeof supporting>,
  cutoff: PlainDate,
): string | undefined {
  const approved = new Map<string, PlainDate>();
  for (const index of new Set(claims.map(({ citation }) => citation))) {
    const citation = evidence[index];
    if (citation === undefined) return undefined;
    const lines = completeLines(citation);
    const states = values(lines, "status");
    if (states.size !== 1) return undefined;
    if (!states.has("approved")) {
      if (states.has("draft") || states.has("unapproved") || states.has("not approved")) continue;
      return undefined;
    }
    const reviews = values(lines, "reviewDue");
    const approvals = values(lines, "approved");
    const due = PlainDate.safeParse([...reviews][0]).data;
    const approvedOn = PlainDate.safeParse([...approvals][0]).data;
    if (
      reviews.size !== 1 ||
      due === undefined ||
      approvals.size > 1 ||
      (approvals.size === 1 && (approvedOn === undefined || approvedOn > cutoff))
    )
      return undefined;
    approved.set(`${citation.chunk.id}:${due}`, due);
  }
  if (approved.size !== 1) return undefined;
  const [due] = approved.values();
  if (due === undefined) return undefined;
  const timing =
    due < cutoff ? "overdue" : due === cutoff ? "due that day" : "scheduled for a later date";
  return `The cited policy revision is marked approved. Its review date is ${due}, ${timing} as of ${cutoff}. Assess operating effectiveness using separate evidence.`;
}
