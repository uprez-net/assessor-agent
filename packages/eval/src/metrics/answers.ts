import {
  type AnswerMetrics,
  type AskCitation,
  type AskStatus,
  type AskWithheldReason,
  type EvalCitation,
  type LabelledQuestion,
  normaliseQuote,
} from "@aa/core";
import { citationMatches } from "#src/metrics/citations.ts";
import { ratio } from "#src/metrics/stats.ts";

export type { LabelledQuestion } from "@aa/core";

/** What a run of `answerQuestion` gave for one question, its citations by pack path and quote. */
export interface AnswerResult {
  readonly status: AskStatus;
  readonly citations: readonly EvalCitation[];
  /** Labelled passages are matched against the context that went into the prompt. */
  readonly retrieved?: readonly EvalCitation[];
  readonly reasonCodes?: readonly AskWithheldReason[] | undefined;
  readonly answer?: string | undefined;
}

/** A scored question: its label and the run's answer (absent when the run never reached it). */
export interface ScoredAnswer {
  readonly label: LabelledQuestion;
  readonly result: AnswerResult | undefined;
}

export type { AnswerMetrics } from "@aa/core";

/** Statuses where the model was asked: `no-files` and `no-evidence` never reach it. */
const ASKED: ReadonlySet<AskStatus> = new Set([
  "answered",
  "partial",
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
  let partial = 0;
  let asked = 0;
  let retrievalMisses = 0;
  let providerFailures = 0;
  let groundedAnswers = 0;
  let insufficientEvidence = 0;
  let factual = 0;
  let factsLabelled = 0;
  const reasons: AnswerMetrics["reasons"] = {};
  for (const { label, result } of answers) {
    labelled += label.evidence.length;
    if (label.expectedFacts !== undefined) factsLabelled++;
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
    if (result.status === "partial") partial += 1;
    if (result.status === "failed") providerFailures++;
    if (result.status === "insufficient-evidence") insufficientEvidence++;
    for (const reason of result.reasonCodes ?? []) reasons[reason] = (reasons[reason] ?? 0) + 1;
    // A partial answer is scored on the parts shown, as an assessor reads it.
    if (result.status !== "answered" && result.status !== "partial") continue;
    const correct = label.expectedFacts?.every((fact) =>
      normaliseQuote(result.answer ?? "")
        .toLowerCase()
        .includes(fact.toLowerCase()),
    );
    if (correct) factual++;
    const { citations } = result;
    cited += citations.length;
    const supported = citations.filter((c) =>
      label.evidence.some((q) => citationMatches(c, q)),
    ).length;
    precise += supported;
    if (supported > 0 && supported === citations.length && correct !== false) groundedAnswers++;
    recalled += label.evidence.filter((q) => citations.some((c) => citationMatches(c, q))).length;
  }
  return {
    citationPrecision: ratio(precise, cited),
    citationRecall: ratio(recalled, labelled),
    retrievalRecall: ratio(retrieved, labelled),
    factualCorrectness: ratio(factual, factsLabelled),
    retrievalMisses,
    guardRejections: withheld,
    providerFailures,
    groundedAnswers,
    insufficientEvidence,
    reasons,
    withheld: ratio(withheld, asked),
    partial: ratio(partial, asked),
  };
}
