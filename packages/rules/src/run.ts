import {
  aaError,
  definedFields,
  type EngineLogRow,
  type EngineStepStatus,
  err,
  type ModelEngine,
  ok,
  type Result,
} from "@aa/core";
import type { RuleInput } from "#src/input.ts";
import { defineRule, type Rule, type RuleOutput } from "#src/rule.ts";
import { engineText } from "#src/views/tables.ts";

/**
 * FR-50: deterministic rules run before any model call, and every task's output records which
 * engine produced it (principle P5). `runTask` runs every rule first, then the task's model step
 * (if any) with the rules' output as its input; the engine record lists each step, its engine
 * and how it ended, and is itself a rule output with the same views.
 */

/** A task's model step. It gets the finished rule outputs; it is built by the caller with its `LlmPort`. */
export interface ModelStep<T> {
  /** What the step does, as the engine record names it: "Gap proposals". */
  readonly step: string;
  readonly engine: ModelEngine;
  readonly run: (rules: readonly RuleOutput[]) => Promise<Result<T>>;
  /** How much of the work `output` is short of, when the assessor stopped the step; 0 when none. */
  readonly left?: (output: T) => number;
}

export interface TaskOptions<T> {
  readonly model?: ModelStep<T> | undefined;
  /** `--rules-only`: the model step is recorded as skipped and never called. */
  readonly rulesOnly?: boolean | undefined;
}

/** A task's outputs: every rule's, the model step's result if it ran, and the engine record. */
export interface TaskRun<T> {
  readonly rules: readonly RuleOutput[];
  readonly model?: Result<T>;
  readonly engineRecord: RuleOutput<EngineLogRow>;
}

const engineRecordRule = (rows: readonly EngineLogRow[]) =>
  defineRule({
    id: "FR-50",
    version: 1,
    title: "Engine record",
    kinds: [],
    columns: [
      { header: "Step", cell: (row: EngineLogRow) => row.step },
      { header: "Engine", cell: (row) => row.engine.kind },
      { header: "Produced by", cell: (row) => engineText(row.engine) },
      { header: "Status", cell: (row) => row.status },
      { header: "Findings", cell: (row) => row.findings },
      { header: "Skipped for want of", cell: (row) => row.skippedFor },
    ],
    evaluate: () => ok({ rows, findings: [] }),
  });

/** The output of a rule that threw: empty, marked failed, so the engine record can say so. */
const failedOutput = (rule: Rule): RuleOutput => ({
  ruleId: rule.id,
  title: rule.title,
  engine: rule.engine,
  rows: [],
  findings: [],
  table: { headers: [], rows: [] },
  failed: true,
});

/**
 * Runs `rules` in order over `input`, each given the outputs before it; the first rule that
 * returns an error fails the run. A rule that throws is a bug in that rule, not in the evidence:
 * it is recorded as failed and the others still run, as a throwing model step is (#134). A rule
 * skipped for want of a setting is an output, not a failure.
 */
export async function runRules(
  rules: readonly Rule[],
  input: RuleInput,
): Promise<Result<RuleOutput[]>> {
  const outputs: RuleOutput[] = [];
  for (const rule of rules) {
    let output: Result<RuleOutput>;
    try {
      output = await rule.run(input, outputs);
    } catch {
      output = ok(failedOutput(rule));
    }
    if (!output.ok) return output;
    outputs.push(output.value);
  }
  return ok(outputs);
}

/** How a rule's step ended, for the engine record. */
const ruleStatus = (output: RuleOutput): EngineStepStatus =>
  output.failed === true ? "failed" : output.skippedFor === undefined ? "done" : "skipped";

/** The model step's result; a step that throws is a failed step, never a lost rule output. */
async function runModel<T>(step: ModelStep<T>, rules: readonly RuleOutput[]): Promise<Result<T>> {
  try {
    return await step.run(rules);
  } catch (cause) {
    return err(aaError("INTERNAL_UNEXPECTED", "The model step failed unexpectedly", cause));
  }
}

/** How the model step ended, for the engine record; undefined when it was not run. */
function modelStatus<T>(step: ModelStep<T>, model: Result<T> | undefined): EngineStepStatus {
  if (model === undefined) return "skipped";
  if (!model.ok) return "failed";
  return (step.left?.(model.value) ?? 0) > 0 ? "stopped" : "done";
}

/** Runs every rule, then the model step unless `rulesOnly`; the output records each engine. */
export async function runTask<T = never>(
  rules: readonly Rule[],
  input: RuleInput,
  options: TaskOptions<T> = {},
): Promise<Result<TaskRun<T>>> {
  const outputs = await runRules(rules, input);
  if (!outputs.ok) return outputs;
  const log: EngineLogRow[] = outputs.value.map((output) => ({
    step: `${output.ruleId} ${output.title}`,
    engine: output.engine,
    status: ruleStatus(output),
    findings: output.findings.length,
    ...definedFields({ skippedFor: output.skippedFor }),
  }));
  const { model: step, rulesOnly = false } = options;
  let model: Result<T> | undefined;
  if (step !== undefined) {
    model = rulesOnly ? undefined : await runModel(step, outputs.value);
    log.push({
      step: step.step,
      engine: step.engine,
      status: modelStatus(step, model),
      findings: 0,
    });
  }
  const record = await engineRecordRule(log).run(input);
  if (!record.ok) return record;
  return ok({
    rules: outputs.value,
    ...(model === undefined ? {} : { model }),
    engineRecord: record.value,
  });
}
