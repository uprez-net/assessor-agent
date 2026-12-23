import { z } from "zod";
import { ModelProvider } from "#src/constants.ts";
import { AaErrorJson } from "#src/errors.ts";
import { PromptVersion } from "#src/ports/llm.ts";
import { GuardCheck, ProposalStatus } from "#src/schemas/agent.ts";
import { AskStatus, AskWithheldReason } from "#src/schemas/agent-reports.ts";
import { AssessmentOutcome, EvidenceQuality, RuleId } from "#src/schemas/assessment.ts";
import { LabelledQuote, PackPath, RuleFindingKind } from "#src/schemas/eval-labels.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { Count, IsoInstant } from "#src/schemas/records.ts";

/**
 * What one evaluation run produced on the synthetic pack (P4-T2): the input of the metrics
 * harness in `@aa/eval`. A runner (the model matrix of P4-T3, the smoke subset of P4-T4, or a
 * rules-only run) writes one `EvalRun` as JSON; the harness scores it against the labels. Every
 * citation names a pack file by its path, so a runner maps its span ids back to pack paths.
 */

/** A quote a proposal cites, by the pack file it says the quote is in. */
export const EvalCitation = z.strictObject({
  path: PackPath,
  quote: z.string().min(1).max(4000),
});
export type EvalCitation = z.infer<typeof EvalCitation>;

export const LabelledQuestion = z.strictObject({
  question: z.string().min(1),
  evidence: z.array(LabelledQuote),
  expectedFacts: z.array(z.string().min(1)).min(1).optional(),
});
export type LabelledQuestion = z.infer<typeof LabelledQuestion>;

/** `hits` out of `total`, and their ratio (null when nothing was there to count). */
export const EvalRatio = z.strictObject({
  hits: Count,
  total: Count,
  value: z.number().min(0).max(1).nullable(),
});
export type EvalRatio = z.infer<typeof EvalRatio>;

export const AnswerMetrics = z.strictObject({
  citationPrecision: EvalRatio,
  citationRecall: EvalRatio,
  retrievalRecall: EvalRatio,
  factualCorrectness: EvalRatio,
  withheld: EvalRatio,
  /** Answers shown in part, the parts whose citations did not verify withheld (ask@4, #273). */
  partial: EvalRatio,
  retrievalMisses: Count,
  guardRejections: Count,
  providerFailures: Count,
  groundedAnswers: Count,
  insufficientEvidence: Count,
  reasons: z.partialRecord(AskWithheldReason, Count),
});
export type AnswerMetrics = z.infer<typeof AnswerMetrics>;

export const AnswerEval = z.array(
  z.strictObject({
    prompt: PromptVersion,
    metrics: AnswerMetrics,
    cases: z.array(
      z.strictObject({ question: z.string(), status: AskStatus, retrievalRecall: EvalRatio }),
    ),
  }),
);
export type AnswerEval = z.infer<typeof AnswerEval>;

/**
 * The run's result for one control. `outcome` is the last proposal's, absent only when the
 * control `failed`. `failure` says why a failed control failed, as an error code and its fixed
 * message (never a key, an address or the model's words), where the runner knows. `durationMs`
 * is the wall time spent on the control; `peakRssBytes` the process's peak resident memory up to
 * the end of the control (the run's peak so far, so it only grows), where the runner measured it.
 * `unresolvedCitations` counts the citations whose span id named no chunk (made up by the model):
 * they are not in `citations`, and count against citation precision (#144).
 */
export const ControlRunResult = z
  .strictObject({
    ismId: IsmId,
    status: ProposalStatus,
    outcome: AssessmentOutcome.optional(),
    quality: EvidenceQuality.optional(),
    citations: z.array(EvalCitation),
    guards: z.array(GuardCheck),
    durationMs: z.number().nonnegative(),
    peakRssBytes: Count.optional(),
    unresolvedCitations: Count.optional(),
    failure: AaErrorJson.optional(),
  })
  .refine(
    (c) => (c.outcome === undefined) === (c.status === "failed"),
    "a control has an outcome unless it failed",
  )
  .refine(
    (c) => c.failure === undefined || c.status === "failed",
    "only a failed control has a failure",
  );
export type ControlRunResult = z.infer<typeof ControlRunResult>;

/** A finding a rule made, identified as the labels identify it: rule, kind and subject. */
export const EvalFinding = z.strictObject({
  ruleId: RuleId,
  kind: RuleFindingKind,
  subject: z.string().min(1).max(100),
});
export type EvalFinding = z.infer<typeof EvalFinding>;

/**
 * What made the run: the model and the provider id that served it (both null for a rules-only
 * run; Amendment A1, so a hosted model's results are told apart from a local one's), the version
 * its server reported (null when it reported none) and the version of every prompt used, by
 * prompt name.
 */
export const EvalRunInfo = z
  .strictObject({
    label: z.string().min(1).max(100),
    provider: ModelProvider.nullable(),
    model: z.string().min(1).max(200).nullable(),
    serverVersion: z.string().min(1).max(200).nullable(),
    promptVersions: z.record(z.string().min(1).max(100), z.string().min(1).max(50)),
    startedAt: IsoInstant,
  })
  .refine(
    (info) => (info.provider === null) === (info.model === null),
    "a run names its provider exactly when it names a model",
  );
export type EvalRunInfo = z.infer<typeof EvalRunInfo>;

/**
 * One run. A section the run did not produce is absent and its metrics are not measured:
 * a rules-only run has no `controls`, a proposal-only run no `findings`. `controlScope` lists
 * the labelled controls the run was asked to assess (a smoke subset); absent means all of them.
 */
export const EvalRun = z
  .strictObject({
    formatVersion: z.literal(1),
    run: EvalRunInfo,
    controlScope: z.array(IsmId).min(1).optional(),
    controls: z.array(ControlRunResult).optional(),
    findings: z.array(EvalFinding).optional(),
    questions: AnswerEval.optional(),
  })
  .superRefine((run, ctx) => {
    const ids = (run.controls ?? []).map((c) => c.ismId);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", message: "each control has one result" });
    }
  });
export type EvalRun = z.infer<typeof EvalRun>;
