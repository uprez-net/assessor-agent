import { z } from "zod";
import { AssessmentOutcome, RuleId } from "#src/schemas/assessment.ts";
import { LabelSignOff } from "#src/schemas/eval-labels.ts";
import { AnswerEval, EvalFinding, EvalRatio, EvalRunInfo } from "#src/schemas/eval-run.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { GuardName } from "#src/schemas/proposal.ts";
import { Count } from "#src/schemas/records.ts";

/**
 * The metrics harness's report on one run, and its comparison of two (P4-T2; PRD FR-21, FR-22,
 * SR-11). `@aa/eval` writes both as JSON and as Markdown; the JSON is the record a later run is
 * compared against, so its shape is fixed here.
 */

/** A distribution of per-control measurements (nearest-rank percentiles). */
export const EvalDistribution = z.strictObject({
  count: Count,
  mean: z.number().nonnegative(),
  p50: z.number().nonnegative(),
  p95: z.number().nonnegative(),
  max: z.number().nonnegative(),
});
export type EvalDistribution = z.infer<typeof EvalDistribution>;

/** A scored control whose outcome differs from its label (`produced` null: no outcome). */
export const OutcomeDisagreement = z.strictObject({
  ismId: IsmId,
  expected: AssessmentOutcome,
  produced: AssessmentOutcome.nullable(),
});
export type OutcomeDisagreement = z.infer<typeof OutcomeDisagreement>;

/** How often one guard failed among the checks it made. */
export const GuardFailures = z.strictObject({ guard: GuardName, failures: EvalRatio });
export type GuardFailures = z.infer<typeof GuardFailures>;

/**
 * Metrics over the controls the run was asked to assess (`scored`, the labelled controls in its
 * scope; `missing`, those it has no result for; `unlabelled`, results for controls not labelled).
 * - `outcomeAgreement`: controls whose outcome equals the label.
 * - `falseEffective`: of the controls labelled other than Effective, those proposed Effective
 *   (stricter than the PRD's figure, and what the release gate compares).
 * - `prdFalseEffective`: the PRD's release target as it defines it (#130): of all scored
 *   controls, those proposed Effective where the label is No visibility or Not implemented.
 * - `unsupportedEffective`: Effective proposals that cite nothing (FR-22).
 * - `gapRecall`: of the controls labelled a gap (Ineffective, Not implemented, No visibility),
 *   those the run also gave a gap outcome. It counts controls, not the PRD's seeded faults
 *   (missing evidence, Poor-only evidence, contradictions), which the labels do not tag yet.
 * - `citationPrecision`: citations that match a labelled evidence quote of their control (same
 *   file, one normalised quote containing the other), a citation repeated in one control counted
 *   once and a made-up one (`unresolvedCitations`) counted as wrong; `citationRecall`: labelled
 *   quotes matched.
 * - `guardFailure`: failed guard checks among all checks; `needsAssessor`: controls left for the
 *   assessor after the retry; `failed`: controls with no proposal at all.
 * - `peakRssBytes`: the process's peak memory as each control ended; its `max` is the run's peak.
 */
export const ControlMetrics = z.strictObject({
  scored: z.array(IsmId),
  missing: z.array(IsmId),
  unlabelled: z.array(IsmId),
  outcomeAgreement: EvalRatio,
  falseEffective: EvalRatio,
  prdFalseEffective: EvalRatio,
  unsupportedEffective: Count,
  gapRecall: EvalRatio,
  citationPrecision: EvalRatio,
  citationRecall: EvalRatio,
  /** Citations of span ids that name no chunk, made up by the model (#144). */
  unresolvedCitations: Count,
  guardFailure: EvalRatio,
  guardsByName: z.array(GuardFailures),
  needsAssessor: EvalRatio,
  failed: EvalRatio,
  disagreements: z.array(OutcomeDisagreement),
  timeMs: EvalDistribution.nullable(),
  peakRssBytes: EvalDistribution.nullable(),
});
export type ControlMetrics = z.infer<typeof ControlMetrics>;

/** Recall and precision of one rule's findings. */
export const RuleFindingMetrics = z.strictObject({
  ruleId: RuleId,
  recall: EvalRatio,
  precision: EvalRatio,
});
export type RuleFindingMetrics = z.infer<typeof RuleFindingMetrics>;

/** Metrics over the rule findings: the seeded gaps found (recall) and the findings that hold. */
export const FindingMetrics = z.strictObject({
  recall: EvalRatio,
  precision: EvalRatio,
  byRule: z.array(RuleFindingMetrics),
  missed: z.array(EvalFinding),
  unexpected: z.array(EvalFinding),
});
export type FindingMetrics = z.infer<typeof FindingMetrics>;

/** The labels a report was scored against; unsigned labels never gate a release. */
export const EvalLabelsInfo = z.strictObject({
  organisation: z.string().min(1),
  signOff: LabelSignOff,
  controls: Count,
  findings: Count,
});
export type EvalLabelsInfo = z.infer<typeof EvalLabelsInfo>;

/** The report on one run; a section is null when the run did not produce it. */
export const EvalReport = z.strictObject({
  formatVersion: z.literal(1),
  run: EvalRunInfo,
  labels: EvalLabelsInfo,
  controls: ControlMetrics.nullable(),
  findings: FindingMetrics.nullable(),
  questions: AnswerEval.optional(),
});
export type EvalReport = z.infer<typeof EvalReport>;

/** The headline metrics two reports are compared on. */
export const EvalMetric = z.enum([
  "outcome-agreement",
  "false-effective",
  "prd-false-effective",
  "citation-precision",
  "citation-recall",
  "control-gap-recall",
  "finding-recall",
  "finding-precision",
  "guard-failure",
  "needs-assessor",
  "time-p50-ms",
  "time-p95-ms",
  "peak-rss-max-bytes",
]);
export type EvalMetric = z.infer<typeof EvalMetric>;

/** `better` and `worse` follow the metric's direction; `n/a` when either run lacks it. */
export const MetricVerdict = z.enum(["better", "worse", "same", "n/a"]);
export type MetricVerdict = z.infer<typeof MetricVerdict>;

export const MetricDelta = z.strictObject({
  metric: EvalMetric,
  base: z.number().nullable(),
  head: z.number().nullable(),
  delta: z.number().nullable(),
  verdict: MetricVerdict,
});
export type MetricDelta = z.infer<typeof MetricDelta>;

/** Why two reports measured different things: other labels, or another control scope. */
export const ComparisonMismatch = z.enum(["labels", "scope"]);
export type ComparisonMismatch = z.infer<typeof ComparisonMismatch>;

/**
 * `head` compared with `base`. `fixed` and `broken` list the controls whose outcome came to
 * agree, or stopped agreeing, with the label. `releaseBlocked` is true when head is worse on a
 * metric that gates a release (false Effective rate or citation precision, BUILD-SPEC Testing),
 * or does not measure one (`notMeasured`, #130). `mismatch` says when the two were scored on
 * other labels or another control scope (a smoke subset against a full run), so the deltas mean
 * little. `gateApplies` is true only when both were scored on signed-off labels and nothing
 * mismatches; otherwise the verdict is shown but does not bind.
 */
export const EvalComparison = z.strictObject({
  formatVersion: z.literal(1),
  base: EvalRunInfo,
  head: EvalRunInfo,
  metrics: z.array(MetricDelta),
  fixed: z.array(IsmId),
  broken: z.array(IsmId),
  notMeasured: z.array(EvalMetric),
  mismatch: z.array(ComparisonMismatch),
  releaseBlocked: z.boolean(),
  gateApplies: z.boolean(),
});
export type EvalComparison = z.infer<typeof EvalComparison>;
