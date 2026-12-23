import { type AnswerPartDraft, PlainDate, type PolicyReviewClaim } from "@aa/core";
import type { supporting } from "@aa/guards";
import { type FrontField, frontFieldValue } from "@aa/rules";

const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/g;
const DATED_CUTOFF = /\b(?:as[ -]of|assessment (?:date|cutoff))\s*:?\s*(\d{4}-\d{2}-\d{2})\b/gi;
const POLICY = /\b(?:polic(?:y|ies)|procedure|revision)\b/i;
/**
 * Words that ask about a document's approval, review, currency or expiry (#273, A1). "Apply",
 * "valid" and "effective" are not among them: "does the policy apply to contractors?" asks what
 * the policy says, not whether it is in date.
 */
const REVIEW_STATE =
  /\b(?:current(?:ly)?|overdue|up.to.date|out.of.date|approved|approval|unapproved|review(?:ed|s)?|superseded|expir(?:y|ed|es)|lapsed)\b/i;
/** A part that opens with a yes or a no answers the state the question asks about ("Yes."). */
const DIRECT_ANSWER = /^\W*(?:yes|no)\b/i;

/**
 * The cutoff the question is judged at: `explicit` (`--as-of`), else the one date the question
 * names, else undefined, for the caller's default (the engagement's assessment date or today).
 */
export function assessmentCutoff(question: string, explicit?: PlainDate): PlainDate | undefined {
  if (explicit !== undefined) return explicit;
  const named = [...question.matchAll(DATED_CUTOFF)].map((match) => match[1]);
  const dates = new Set(named.length ? named : question.match(ISO_DATE));
  return dates.size === 1 ? PlainDate.safeParse([...dates][0]).data : undefined;
}

/**
 * Whether the question asks about a policy's or procedure's approval, review, currency or expiry
 * (#273, A1), and an answer part states such a state, in words or as a direct yes or no: then the
 * part must carry claims that verify.
 */
function policyReviewNeeded(question: string, part: string): boolean {
  const states = REVIEW_STATE.test(part) || DIRECT_ANSWER.test(part);
  return POLICY.test(question) && REVIEW_STATE.test(question) && states;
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

/** How a part's review claims compare with the fields its citations state. */
export type PolicyReviewCheck =
  | { readonly kind: "kept" }
  | { readonly kind: "corrected"; readonly correction: string }
  | { readonly kind: "unverified" };

const KEPT: PolicyReviewCheck = { kind: "kept" };
const UNVERIFIED: PolicyReviewCheck = { kind: "unverified" };

/**
 * Checks every review claim against its verified citation's own fields at the cutoff. Claims that
 * all agree keep the part; a claim that contradicts its fields adds the conclusion those fields
 * support as a correction beside the part (#273, A3); no claim, or one whose citation was refused
 * or does not state its fields unambiguously, is unverified.
 */
function checkClaims(
  claims: readonly PolicyReviewClaim[],
  evidence: readonly (Verified | undefined)[],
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
  return { kind: "corrected", correction: correction([...reviews.values()], cutoff) };
}

/**
 * The review check of one part of an answer (#250, #273). Its claims are checked whenever it
 * makes them, so a claim that contradicts its cited fields is always corrected. A part that gives
 * a policy's review state, for a question that asks for one, must also be backed by claims that
 * verify at the cutoff, or it is withheld; any other part is kept when its claims cannot be
 * checked. `evidence` holds each of the part's citations, by index, verified or undefined.
 */
export function checkPolicyReview(
  question: string,
  part: Pick<AnswerPartDraft, "text" | "claims">,
  evidence: readonly (Verified | undefined)[],
  asOf: PlainDate | undefined,
): PolicyReviewCheck {
  const needed = policyReviewNeeded(question, part.text);
  const claims = part.claims ?? [];
  if (asOf === undefined || claims.length === 0) return needed ? UNVERIFIED : KEPT;
  const check = checkClaims(claims, evidence, asOf);
  return check.kind === "unverified" && !needed ? KEPT : check;
}
