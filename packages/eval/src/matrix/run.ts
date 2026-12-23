import { PROPOSE_PROMPT, type VersionedPrompt } from "@aa/agent";
import {
  aaError,
  type ClockPort,
  type ControlLabel,
  type EvalLabels,
  type EvalMatrix,
  type EvalReport,
  type EvalRun,
  err,
  type IsmId,
  type MatrixEntry,
  type MatrixResult,
  ok,
  type Result,
  systemClock,
} from "@aa/core";
import type { EndpointPolicy, Environment } from "@aa/llm";
import { compareReports } from "#src/compare.ts";
import { readLabels } from "#src/labels.ts";
import { withPackEngagement } from "#src/matrix/engagement.ts";
import { runEntry } from "#src/matrix/entry.ts";
import { checkEntry, entryModels } from "#src/matrix/models.ts";
import { checkSyntheticPack, LABELS_DIR, PACK_DIR } from "#src/pack.ts";
import { scoreRun } from "#src/score.ts";

/**
 * The small default subset of controls, one per expected outcome the pack labels (Effective, No
 * visibility, Ineffective, Alternate control, Not implemented), so a run on a free hosted tier
 * stays within its quota.
 */
export const CONTROL_SUBSET: readonly IsmId[] = [
  "ISM-0041",
  "ISM-0043",
  "ISM-0428",
  "ISM-1175",
  "ISM-1490",
];

/** Which controls to assess: the default subset, all the labelled ones, or those listed. */
export type ControlChoice = "subset" | "all" | readonly IsmId[];

export interface MatrixOptions {
  readonly matrix: EvalMatrix;
  readonly controls?: ControlChoice;
  /** The proposal prompt every entry runs with; the agent's current one by default. */
  readonly prompt?: VersionedPrompt;
  /** Runs everything but the model calls, with an offline stand-in model, and reads no key. */
  readonly dryRun?: boolean;
  readonly questions?: boolean;
  /** Controls proposed at once and model requests in flight (`--parallel N`); 1 by default. */
  readonly parallel?: number;
  /** Where API keys are read from (the variables the matrix names) and proxy settings checked. */
  readonly env: Environment;
  /** Only the bundled pack is accepted; anything else is refused (`checkSyntheticPack`). */
  readonly packDir?: string;
  readonly clock?: ClockPort;
}

/** The matrix's result, and each entry's run, in matrix order. */
export interface MatrixOutput {
  readonly result: MatrixResult;
  readonly runs: readonly EvalRun[];
}

const UNLABELLED = aaError(
  "USER_INVALID_ARGUMENT",
  "Name controls the evaluation pack labels, each once",
);

function chooseControls(labels: EvalLabels, choice: ControlChoice): Result<ControlLabel[]> {
  if (choice === "all") return ok([...labels.controls]);
  const ids = choice === "subset" ? CONTROL_SUBSET : choice;
  const byId = new Map(labels.controls.map((control) => [control.ismId, control]));
  const chosen = ids.flatMap((id) => byId.get(id) ?? []);
  const distinct = new Set(ids).size === ids.length;
  return ids.length > 0 && distinct && chosen.length === ids.length ? ok(chosen) : err(UNLABELLED);
}

/** One entry in a fresh engagement of its own. */
function runOne(
  entry: MatrixEntry,
  labels: EvalLabels,
  controls: readonly ControlLabel[],
  options: MatrixOptions & { readonly policy: EndpointPolicy },
): Promise<Result<EvalRun>> {
  return withPackEngagement(labels, entry.chat.baseUrl, async (engagement) => {
    const { policy, env, dryRun = false } = options;
    const parallel = options.parallel ?? 1;
    const models = await entryModels(entry, { policy, env, dryRun, log: engagement.log, parallel });
    if (!models.ok) return models;
    const all = controls.length === labels.controls.length;
    return runEntry(engagement, labels, models.value, {
      label: entry.label,
      prompt: options.prompt ?? PROPOSE_PROMPT,
      startedAt: (options.clock ?? systemClock).now().toString({ smallestUnit: "millisecond" }),
      controls,
      scope: all ? undefined : controls.map((control) => control.ismId),
      questions: options.questions === true && !dryRun,
      parallel,
    });
  });
}

/**
 * Runs every entry of the matrix on the synthetic pack (P4-T3) and scores each run against the
 * labels; every entry after the first is compared with the first. Before the pack is read, the
 * pack is checked to be the bundled synthetic one (only it may be sent to a model) and every
 * endpoint passes the allow-list and hosted gate for the pack's NC engagement.
 */
export async function runMatrix(options: MatrixOptions): Promise<Result<MatrixOutput>> {
  const labels = await readLabels(LABELS_DIR);
  if (!labels.ok) return labels;
  const pack = await checkSyntheticPack(options.packDir ?? PACK_DIR, labels.value);
  if (!pack.ok) return pack;
  const controls = chooseControls(labels.value, options.controls ?? "subset");
  if (!controls.ok) return controls;
  const policy: EndpointPolicy = {
    classification: labels.value.pack.classification,
    allowHosted: options.matrix.allowHosted,
    insecureLan: false,
  };
  for (const entry of options.matrix.entries) {
    const checked = checkEntry(entry, policy, options.env);
    if (!checked.ok) return checked;
  }
  const runs: EvalRun[] = [];
  for (const entry of options.matrix.entries) {
    const run = await runOne(entry, labels.value, controls.value, { ...options, policy });
    if (!run.ok) return run;
    runs.push(run.value);
  }
  const reports: EvalReport[] = runs.map((run) => scoreRun(labels.value, run));
  const first = reports[0] as EvalReport;
  const entries = options.matrix.entries.map((entry, at) => ({
    label: entry.label,
    tier: entry.tier,
    report: reports[at] as EvalReport,
    comparedWithFirst: at === 0 ? null : compareReports(first, reports[at] as EvalReport),
  }));
  const result: MatrixResult = {
    formatVersion: 1,
    dryRun: options.dryRun === true,
    controls: controls.value.map((control) => control.ismId),
    entries,
  };
  return ok({ result, runs });
}
