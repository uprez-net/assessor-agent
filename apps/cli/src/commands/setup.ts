import { aaError, EXIT_CODE } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { hasFailedCheck } from "#src/doctor/report.ts";
import { idleMinutes } from "#src/engagement/idle.ts";
import { allowHostedOption, providerOption } from "#src/model/options.ts";
import { JSON_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { renderSetupText } from "#src/setup/report.ts";
import { readAnswers, runSetupChecks } from "#src/setup/run.ts";
import { shouldUseColor } from "#src/terminal.ts";

const NEEDS_TERMINAL = aaError(
  "USER_INVALID_ARGUMENT",
  "aa setup asks its questions at a terminal; with no terminal, run aa setup --non-interactive",
);

/**
 * `aa setup` (P13-T2): the guided first-run screen every installer opens at the end, and that can
 * run again at any time: the model server, the models per role, the OS keychain and
 * `aa doctor --offline`, then what to run next. `--non-interactive` runs the same checks from the
 * flags or `--from` with no question, for silent installs; it fails only on bad answers or a
 * failed doctor check. Setup stores nothing (decision 0009) and contacts only a local model
 * server, through `@aa/llm`.
 */
export function registerSetup(program: Command, deps: CommandDeps): void {
  program
    .command("setup")
    .description("guided first-run setup: model server, models, keychain and an offline doctor run")
    .option("--non-interactive", "ask nothing: check the answers from the flags or --from")
    .addOption(providerOption("model server or hosted provider (default: llama-cpp)"))
    .option("--endpoint <url>", "the model server's base URL (default: the provider's usual one)")
    .option("--chat-model <name>", "the chat model, as the server names it")
    .option("--embeddings-model <name>", "the embeddings model, as the server names it")
    .option(
      "--from <file>",
      "a JSON file of answers: provider, endpoint, chatModel, embeddingsModel",
    )
    .addOption(allowHostedOption())
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const answers = await readAnswers(options);
      if (!answers.ok) return reportError(answers.error, options);
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const allowHosted = options.allowHosted === true;
      if (options.nonInteractive !== true) {
        if (!deps.appTerminal.interactive) return reportError(NEEDS_TERMINAL, options);
        const minutes = idleMinutes(deps.env);
        if (!minutes.ok) return reportError(minutes.error, options);
        const { runTui } = await import("#src/tui/run.ts");
        return runTui(deps, {
          dataRoot,
          engagement: undefined,
          idleMinutes: minutes.value,
          color: shouldUseColor(deps.env, true),
          setup: { answers: answers.value, allowHosted },
        });
      }
      const report = await runSetupChecks(deps, dataRoot, answers.value, allowHosted);
      writeResult(report, options, renderSetupText);
      if (report.ok && hasFailedCheck(report.value.doctor)) process.exitCode = EXIT_CODE.internal;
    });
}
