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

/** Whether the question or the answer assesses a policy's approval or review currency. */
function policyReviewNeeded(question: string, answer: string, asOf?: PlainDate): boolean {
  const text = `${question}\n${answer}`;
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

type Verified = ReturnType<typeof supporting>[number];

/** Only full source lines within a verified quote can supply a field. */
function completeLines({ span, chunk }: Verified): string[] {
  const { start, end, quote } = span;
  const lines = quote.replaceAll("\r\n", "\n").split("\n");
  if (start > 0 && chunk.text[start - 1] !== "\n") lines.shift();
  if (end < chunk.text.length && !/^[\r\n]/.test(chunk.text.slice(end, end + 1))) lines.pop();
  return lines;
}

type ReviewState = PolicyReviewClaim["reviewState"];

/** A status that marks a revision as not approved: a draft, or one that says so. */
const UNAPPROVED = /^draft\b|\bnot approved\b|\bunapproved\b/;

const TIMING: Record<ReviewState, string> = {
  unapproved: "not approved",
  overdue: "overdue",
  due: "due that day",
  "not-due": "scheduled for a later date",
};

/** What one cited revision's own fields establish at the cutoff. */
interface CitedReview {
  readonly state: ReviewState;
  readonly due?: PlainDate;
  /** The document ID and version its lines give, when they give them. */
  readonly label?: string;
}

const only = (found: ReadonlySet<string>): string | undefined =>
  found.size === 1 ? [...found][0] : undefined;

/**
 * The review state that one verified citation's complete lines state at `cutoff`: a single status,
 * and for an approved revision a single review date and no approval after the cutoff. Undefined
 * when the lines do not state it unambiguously.
 */
function citedReview(citation: Verified, cutoff: PlainDate): CitedReview | undefined {
  const lines = completeLines(citation);
  const status = only(values(lines, "status"));
  if (status === undefined) return undefined;
  const id = only(values(lines, "documentId"))?.toUpperCase();
  const version = only(values(lines, "version"));
  const label = id && (version ? `${id} version ${version}` : id);
  const named = label ? { label } : {};
  if (UNAPPROVED.test(status)) return { state: "unapproved", ...named };
  if (status !== "approved") return undefined;
  const approvals = values(lines, "approved");
  const due = PlainDate.safeParse(only(values(lines, "reviewDue"))).data;
  const approvedOn = PlainDate.safeParse(only(approvals)).data;
  if (due === undefined || approvals.size > 1) return undefined;
  if (approvals.size === 1 && (approvedOn === undefined || approvedOn > cutoff)) return undefined;
  const state = due < cutoff ? "overdue" : due === cutoff ? "due" : "not-due";
  return { state, due, ...named };
}

/** The conclusion the cited fields support, written by code, never from the draft's prose. */
function correction(reviews: readonly CitedReview[], cutoff: PlainDate): string {
  const approved = reviews.filter((review) => review.due !== undefined);
  const effectiveness = "Assess operating effectiveness using separate evidence.";
  if (approved.length === 0) return `The cited revisions are not approved. ${effectiveness}`;
  const subject = (review: CitedReview) =>
    review.label ??
    (approved.length === 1 ? "The cited policy revision" : "A cited policy revision");
  const sentences = approved.map(
    (review) =>
      `${subject(review)} is marked approved. Its review date is ${review.due}, ${TIMING[review.state]} as of ${cutoff}.`,
  );
  return [...sentences, effectiveness].join(" ");
}

/** How a draft's review claims compare with the fields its citations state. */
export type PolicyReviewCheck =
  | { readonly kind: "kept" }
  | { readonly kind: "corrected"; readonly answer: string }
  | { readonly kind: "unverified" };

const KEPT: PolicyReviewCheck = { kind: "kept" };
const UNVERIFIED: PolicyReviewCheck = { kind: "unverified" };

/**
 * Checks every review claim against its verified citation's own fields at the cutoff. Claims that
 * all agree keep the draft's answer; a claim that contradicts its fields has the answer replaced
 * by the conclusion those fields support; no claim, or one whose citation does not state its
 * fields unambiguously, is unverified, and the answer is withheld.
 */
function checkClaims(
  claims: readonly PolicyReviewClaim[],
  evidence: readonly Verified[],
  cutoff: PlainDate,
): PolicyReviewCheck {
  if (claims.length === 0) return UNVERIFIED;
  const reviews = new Map<number, CitedReview>();
  for (const { citation } of claims) {
    const cited = evidence[citation];
    const review = cited === undefined ? undefined : citedReview(cited, cutoff);
    if (review === undefined) return UNVERIFIED;
    reviews.set(citation, review);
  }
  if (claims.every(({ citation, reviewState }) => reviews.get(citation)?.state === reviewState))
    return KEPT;
  return { kind: "corrected", answer: correction([...reviews.values()], cutoff) };
}

/**
 * The review check of a draft (#250). Its claims are checked whenever it makes them, so a claim
 * that contradicts its cited fields is always corrected. An answer that assesses a policy's
 * approval or review currency must also be backed by claims that verify at a known cutoff, or it
 * is withheld; any other answer is kept when its claims cannot be checked.
 */
export function checkPolicyReview(
  question: string,
  draft: AnswerDraft,
  evidence: readonly Verified[],
  asOf: PlainDate | undefined,
): PolicyReviewCheck {
  const needed = policyReviewNeeded(question, draft.answer, asOf);
  const claims = draft.claims ?? [];
  if (asOf === undefined || claims.length === 0) return needed ? UNVERIFIED : KEPT;
  const check = checkClaims(claims, evidence, asOf);
  return check.kind === "unverified" && !needed ? KEPT : check;
}
