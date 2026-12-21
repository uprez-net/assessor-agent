import {
  type AskCitation,
  type AskStatus,
  type AskWithheldReason,
  type EvalCitation,
  type EvalRatio,
  type LabelledQuote,
  normaliseQuote,
} from "@aa/core";
import { citationMatches } from "#src/metrics/citations.ts";
import { ratio } from "#src/metrics/stats.ts";

/**
 * Answer scoring for `aa ask` (issue #156): a question of the evaluation and the labelled quotes
 * that answer it. With no quotes, the pack holds no answer, and only the withheld rate counts it.
 */
export interface LabelledQuestion {
  readonly question: string;
  readonly evidence: readonly LabelledQuote[];
}

/** What a run of `answerQuestion` gave for one question, its citations by pack path and quote. */
export interface AnswerResult {
  readonly status: AskStatus;
  readonly citations: readonly EvalCitation[];
  /** Labelled passages are matched against the context that went into the prompt. */
  readonly retrieved?: readonly EvalCitation[];
  readonly reasonCodes?: readonly AskWithheldReason[];
}

/** A scored question: its label and the run's answer (absent when the run never reached it). */
export interface ScoredAnswer {
  readonly label: LabelledQuestion;
  readonly result: AnswerResult | undefined;
}

export interface AnswerMetrics {
  /** Shown citations that match a labelled quote of their question, of all shown citations. */
  readonly citationPrecision: EvalRatio;
  /** Labelled quotes that a shown answer cites, of the labelled quotes of every question. */
  readonly citationRecall: EvalRatio;
  readonly retrievalRecall: EvalRatio;
  readonly retrievalMisses: number;
  readonly guardRejections: number;
  readonly providerFailures: number;
  readonly groundedAnswers: number;
  readonly insufficientEvidence: number;
  readonly reasons: Partial<Record<AskWithheldReason, number>>;
  /** Answers withheld because a citation did not verify (`unsupported`), of the questions the
   * model was asked (`answered`, `unsupported` or `failed`). */
  readonly withheld: EvalRatio;
}

/** Statuses where the model was asked: `no-files` and `no-evidence` never reach it. */
const ASKED: ReadonlySet<AskStatus> = new Set([
  "answered",
  "unsupported",
  "failed",
  "insufficient-evidence",
]);

/** An answer's verified citations as the evaluation compares them: the file's pack path, the quote. */
export const answerCitations = (citations: readonly AskCitation[]): EvalCitation[] =>
  citations.map(({ span, file }) => ({ path: file, quote: span.quote }));

/** Citation precision and recall over the shown answers, and the withheld rate (PRD FR-21, FR-26). */
export function answerMetrics(answers: readonly ScoredAnswer[]): AnswerMetrics {
  let precise = 0;
  let cited = 0;
  let recalled = 0;
  let labelled = 0;
  let retrieved = 0;
  let withheld = 0;
  let asked = 0;
  let retrievalMisses = 0;
  let providerFailures = 0;
  let groundedAnswers = 0;
  let insufficientEvidence = 0;
  const reasons: AnswerMetrics["reasons"] = {};
  for (const { label, result } of answers) {
    labelled += label.evidence.length;
    if (result === undefined) continue;
    const found = label.evidence.filter((q) =>
      result.retrieved?.some(
        (c) => c.path === q.path && normaliseQuote(c.quote).includes(normaliseQuote(q.quote)),
      ),
    ).length;
    retrieved += found;
    if (label.evidence.length > 0 && result.retrieved !== undefined && found === 0)
      retrievalMisses++;
    if (ASKED.has(result.status)) asked += 1;
    if (result.status === "unsupported") withheld += 1;
    if (result.status === "failed") providerFailures++;
    if (result.status === "insufficient-evidence") insufficientEvidence++;
    for (const reason of result.reasonCodes ?? []) reasons[reason] = (reasons[reason] ?? 0) + 1;
    if (result.status !== "answered") continue;
    const { citations } = result;
    cited += citations.length;
    const supported = citations.filter((c) =>
      label.evidence.some((q) => citationMatches(c, q)),
    ).length;
    precise += supported;
    if (supported > 0 && supported === citations.length) groundedAnswers++;
    recalled += label.evidence.filter((q) => citations.some((c) => citationMatches(c, q))).length;
  }
  return {
    citationPrecision: ratio(precise, cited),
    citationRecall: ratio(recalled, labelled),
    retrievalRecall: ratio(retrieved, labelled),
    retrievalMisses,
    guardRejections: withheld,
    providerFailures,
    groundedAnswers,
    insufficientEvidence,
    reasons,
    withheld: ratio(withheld, asked),
  };
}
