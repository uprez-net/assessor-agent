import { answerQuestion } from "@aa/agent";
import {
  type AskReport,
  type AskTurn,
  aaError,
  exitCodeFor,
  ok,
  type PlainDate,
  type Result,
} from "@aa/core";
import { loadSettings } from "@aa/rules";
import type { Command } from "@commander-js/extra-typings";
import { engagementAgent } from "#src/agent/engagement.ts";
import { renderAskText } from "#src/agent/render.ts";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import {
  ENGAGEMENT_HELP,
  JSON_HELP,
  PARALLEL_HELP,
  parseDate,
  parseParallel,
} from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { today } from "#src/rules/task.ts";

/** The longest question taken, in characters. */
export const MAX_QUESTION_CHARS = 2000;

export const BAD_QUESTION = aaError(
  "USER_INVALID_ARGUMENT",
  `Ask a question of 1 to ${MAX_QUESTION_CHARS} characters`,
);

/**
 * The cutoff a question is judged at when `--as-of` and the question give none (#273, A1): the
 * engagement's assessment date (`aa rules set --assessment-date`), else today.
 */
export async function defaultCutoff(
  opened: OpenEngagement,
  deps: Pick<CommandDeps, "clock">,
): Promise<Result<PlainDate>> {
  const settings = await loadSettings(opened.store);
  if (!settings.ok) return settings;
  return ok(settings.value?.assessmentDate ?? today(deps.clock));
}

/** What a question is asked with besides its words: a cutoff, and earlier turns for a follow-up. */
export interface AskOptions {
  readonly asOf?: PlainDate | undefined;
  readonly previous?: readonly AskTurn[] | undefined;
}

export async function askQuestion(
  opened: OpenEngagement,
  deps: CommandDeps,
  question: string,
  options: AskOptions = {},
): Promise<Result<AskReport>> {
  const agent = await engagementAgent(opened, deps);
  if (!agent.ok) return agent;
  const defaultAsOf = await defaultCutoff(opened, deps);
  if (!defaultAsOf.ok) return defaultAsOf;
  const { port, endpoint } = agent.value.client;
  const input = {
    llm: port,
    sources: agent.value.sources([]),
    model: endpoint.model,
    defaultAsOf: defaultAsOf.value,
    ...(options.asOf === undefined ? {} : { asOf: options.asOf }),
    ...(options.previous === undefined ? {} : { previous: options.previous }),
  };
  const answer = await answerQuestion(input, question);
  if (!answer.ok) return answer;
  const keywordOnly = agent.value.keywordOnly();
  return ok({
    engagementId: opened.store.engagementId,
    ...answer.value,
    ...(keywordOnly !== undefined && { keywordOnly }),
  });
}

/**
 * `aa ask <question...> --engagement <id> [--data-dir] [--json]` (P5-T4, FR-26): answers a
 * free-form question from the engagement's evidence. The spans the evidence search finds go to
 * the model as data; the answer is shown only when every quote it cites is verified word for word
 * in its span (FR-21), and each quote is shown with its file. The model is never asked without
 * evidence to answer from. When the model call fails, the reason is shown and the exit code is
 * that error's.
 */
export function registerAsk(program: Command, deps: CommandDeps): void {
  program
    .command("ask")
    .description("answer a question from the engagement's evidence, with citations")
    .argument("<question...>", "the question")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option(
      "--as-of <date>",
      "assessment cutoff (YYYY-MM-DD); default: the engagement's assessment date, else today",
      parseDate,
    )
    .option("--parallel <n>", PARALLEL_HELP, parseParallel)
    .option("--json", JSON_HELP)
    .action(async (words, options) => {
      const question = words.join(" ").trim();
      // Checked before the unlock, so a mistake costs no Argon2id unlock.
      if (question === "" || question.length > MAX_QUESTION_CHARS) {
        reportError(BAD_QUESTION, options);
        return;
      }
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const runDeps = { ...deps, parallel: options.parallel };
      const result = await withEngagement(dataRoot, options.engagement, runDeps, (opened) =>
        askQuestion(opened, runDeps, question, { asOf: options.asOf }),
      );
      writeResult(result, options, renderAskText);
      // A failed model call is shown with its reason and exits as that error does.
      if (result.ok && result.value.error !== undefined) {
        process.exitCode = exitCodeFor(result.value.error.code);
      }
    });
}
