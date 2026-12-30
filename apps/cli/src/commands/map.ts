import { aaError, err, type IsmId, type MapReport, ok, type Result } from "@aa/core";
import { RULES } from "@aa/rules";
import type { Command } from "@commander-js/extra-typings";
import { engagementAgent, notAssessed } from "#src/agent/engagement.ts";
import { renderMapText } from "#src/agent/render.ts";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import {
  addIsmId,
  ENGAGEMENT_HELP,
  JSON_HELP,
  PARALLEL_HELP,
  parseParallel,
} from "#src/options.ts";
import { writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { ruleContext, runRulesTask, today } from "#src/rules/task.ts";

const NOT_IN_SCOPE = aaError(
  "USER_NOT_FOUND",
  "The control is not in the engagement's baseline, or it is marked out of scope",
);

export async function mapControls(
  opened: OpenEngagement,
  deps: CommandDeps,
  wanted: readonly IsmId[] | undefined,
  onProgress?: (done: number, total: number) => void,
): Promise<Result<MapReport>> {
  const agent = await engagementAgent(opened, deps);
  if (!agent.ok) return agent;
  const inScope = agent.value.controls.map((control) => control.ismId);
  if (wanted?.some((ismId) => !inScope.includes(ismId))) return err(NOT_IN_SCOPE);
  const ismIds = [...new Set(wanted ?? inScope)];
  const context = ruleContext(opened, deps, today(deps.clock));
  if (!context.ok) return context;
  const step = agent.value.step("Control proposals", () => ismIds, onProgress);
  const run = await runRulesTask(opened, "map", RULES, context.value, step);
  if (!run.ok) return run;
  const proposals = run.value.model ?? ok([]);
  if (!proposals.ok) return proposals;
  return ok({
    engagementId: opened.store.engagementId,
    proposals: proposals.value,
    ...notAssessed(ismIds.length, proposals.value),
    engineRecord: [...run.value.engineRecord.rows],
  });
}

/**
 * `aa map --engagement <id> [--control <ism-id>]... [--data-dir] [--json]` (P5-T4; FR-20 to
 * FR-22): runs the deterministic rules, then the agent loop for each control in scope (or only
 * those given): it gathers the rule findings, evidence spans and memory, proposes an outcome,
 * evidence quality and justification, and the guards verify every cited quote. Each proposal is
 * recorded for the assessor's review; none is an outcome until the assessor decides.
 */
export function registerMap(program: Command, deps: CommandDeps): void {
  program
    .command("map")
    .description("propose an outcome for each control from the evidence, citing it")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option(
      "--control <ism-id>",
      "map only this control (repeat for more; default: every control in scope)",
      addIsmId,
    )
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--parallel <n>", PARALLEL_HELP, parseParallel)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const runDeps = { ...deps, parallel: options.parallel };
      const result = await withEngagement(dataRoot, options.engagement, runDeps, (opened) =>
        mapControls(opened, runDeps, options.control),
      );
      writeResult(result, options, renderMapText);
    });
}
