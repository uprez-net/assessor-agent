import {
  type GapsReport,
  type IsmId,
  ok,
  type PlainDate,
  type Proposal,
  type Result,
} from "@aa/core";
import type { ModelStep, RuleOutput } from "@aa/rules";
import type { Command } from "@commander-js/extra-typings";
import { engagementAgent, notAssessed } from "#src/agent/engagement.ts";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import {
  ENGAGEMENT_HELP,
  JSON_HELP,
  PARALLEL_HELP,
  parseDate,
  parseLimit,
  parseParallel,
} from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { type ExportTarget, exportOutputs, OUT_HELP, parseOut } from "#src/rules/export.ts";
import { draftedRequests, runGaps } from "#src/rules/gaps.ts";
import { renderGapsText } from "#src/rules/render.ts";
import { outputJson, today } from "#src/rules/task.ts";

/** How many controls the model step proposes for by default. */
export const GAP_CONTROLS = 10;

/** The controls in scope the ranked requests would resolve, in rank order, at most `limit`. */
const gapControls = (rules: readonly RuleOutput[], inScope: ReadonlySet<IsmId>, limit: number) =>
  [...new Set(draftedRequests(rules).flatMap((request) => request.ismIds))]
    .filter((ismId) => inScope.has(ismId))
    .slice(0, limit);

export interface GapsOptions {
  readonly asOf: PlainDate;
  readonly out: ExportTarget | undefined;
  /** The most controls the model step proposes for; undefined with `--rules-only`. */
  readonly limit: number | undefined;
  /** After each control the model step proposes for: how many are done, and how many there are. */
  readonly onProgress?: ((done: number, total: number) => void) | undefined;
}

export async function findGaps(
  opened: OpenEngagement,
  deps: CommandDeps,
  { asOf, out, limit, onProgress }: GapsOptions,
): Promise<Result<GapsReport>> {
  let step: ModelStep<Proposal[]> | undefined;
  let asked = 0;
  if (limit !== undefined) {
    const agent = await engagementAgent(opened, deps);
    if (!agent.ok) return agent;
    const inScope = new Set(agent.value.controls.map((control) => control.ismId));
    const pick = (rules: readonly RuleOutput[]) => {
      const controls = gapControls(rules, inScope, limit);
      asked = controls.length;
      return controls;
    };
    step = agent.value.step("Gap proposals", pick, onProgress);
  }
  const run = await runGaps(opened, deps, asOf, step);
  if (!run.ok) return run;
  if (run.value.model !== undefined && !run.value.model.ok) return run.value.model;
  const outputs = [...run.value.rules, run.value.engineRecord];
  const exported =
    out === undefined ? ok(undefined) : await exportOutputs(opened, "gaps", outputs, out);
  if (!exported.ok) return exported;
  return ok({
    engagementId: opened.store.engagementId,
    rulesOnly: step === undefined,
    outputs: run.value.rules.map(outputJson),
    requests: draftedRequests(run.value.rules),
    engineRecord: [...run.value.engineRecord.rows],
    ...(run.value.model?.ok === true && {
      proposals: run.value.model.value,
      ...notAssessed(asked, run.value.model.value),
    }),
    ...(exported.value === undefined ? {} : { exported: exported.value }),
  });
}

/**
 * `aa gaps --engagement <id> [--rules-only] [--limit <n>] [--as-of <date>] [--out <file>]
 * [--data-dir] [--json]` (P3-T5, P5-T4; FR-24, FR-25, FR-50): runs every deterministic rule over
 * the engagement's evidence and rule settings (`aa rules set`), then drafts a request for
 * information from each gap, linked to the controls it would resolve and ranked by how many. A
 * rule whose setting is not set is skipped and listed as such. Without `--rules-only`, the agent
 * loop then proposes, with cited evidence, for the controls the top requests would resolve (at
 * most `--limit`), so contradicting quotes show beside each gap; with it, no model is called.
 * `--out` writes every rule output and the engine record as Markdown or XLSX.
 */
export function registerGaps(program: Command, deps: CommandDeps): void {
  program
    .command("gaps")
    .description("find gaps, draft requests for information and propose for the gaps' controls")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--rules-only", "run the deterministic rules alone, with no model")
    .option(
      "--limit <n>",
      "the most controls the model proposes for, 1 to 100",
      parseLimit,
      GAP_CONTROLS,
    )
    .option("--as-of <date>", "the day of the RFI chase list (default: today)", parseDate)
    .option("--out <file>", OUT_HELP, parseOut)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--parallel <n>", PARALLEL_HELP, parseParallel)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const asOf = options.asOf ?? today(deps.clock);
      const limit = options.rulesOnly === true ? undefined : options.limit;
      const runDeps = { ...deps, parallel: options.parallel };
      const result = await withEngagement(dataRoot, options.engagement, runDeps, (opened) =>
        findGaps(opened, runDeps, { asOf, out: options.out, limit }),
      );
      writeResult(result, options, renderGapsText);
    });
}
