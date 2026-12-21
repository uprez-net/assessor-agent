import {
  aaError,
  type EvalLabels,
  type EvalReport,
  EvalRun,
  err,
  parseJson,
  type Result,
} from "@aa/core";
import { controlMetrics } from "#src/metrics/controls.ts";
import { findingMetrics } from "#src/metrics/findings.ts";

/**
 * Scores one run against the labels. Pure: the same labels and run always give the same report,
 * so a report can be kept as a golden file and compared with a later one.
 */
export function scoreRun(labels: EvalLabels, run: EvalRun): EvalReport {
  return {
    formatVersion: 1,
    run: run.run,
    labels: {
      organisation: labels.pack.organisation,
      signOff: labels.pack.signOff,
      controls: labels.controls.length,
      findings: labels.findings.length,
    },
    controls: run.controls === undefined ? null : controlMetrics(labels, run, run.controls),
    findings: run.findings === undefined ? null : findingMetrics(labels.findings, run.findings),
    ...(run.questions === undefined ? {} : { questions: run.questions }),
  };
}

/** Parses a run's JSON (as a runner writes it) and checks it against `EvalRun`. */
export function parseRun(text: string): Result<EvalRun> {
  return parseJson(EvalRun, text, (cause) =>
    aaError("USER_INVALID_ARGUMENT", "The evaluation run is not valid JSON of its schema", cause),
  );
}

/** Reads a run file written by a runner. */
export async function readRun(path: string): Promise<Result<EvalRun>> {
  const file = Bun.file(path);
  if (!(await file.exists())) {
    return err(aaError("USER_NOT_FOUND", "The evaluation run file is missing"));
  }
  return parseRun(await file.text());
}
