import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { idleMinutes } from "#src/engagement/idle.ts";
import { lineEmitter } from "#src/gui/channel.ts";
import { reportError } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

/** The hidden subcommand the desktop app starts as its engine (decision 0010, P14-T2). */
export const GUI_COMMAND = "__gui";

/**
 * `aa __gui [--data-dir]`: the desktop app's sidecar. Hidden from help; it speaks JSON lines on
 * stdin and stdout only, so it is of no use at a terminal. The idle lock starts from
 * `AA_IDLE_LOCK_MINUTES` (else 15) and the app changes it with `setIdleMinutes`.
 */
export function registerGui(program: Command, deps: CommandDeps): void {
  program
    .command(GUI_COMMAND, { hidden: true })
    .description("internal: the desktop app's engine, JSON lines over stdin and stdout")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .action(async (options) => {
      const minutes = idleMinutes(deps.env);
      if (!minutes.ok) return reportError(minutes.error, { json: true });
      const { runGui } = await import("#src/gui/run.ts");
      await runGui(deps, {
        dataRoot: dataRootFrom(options.dataDir, deps.env),
        idleMinutes: minutes.value,
        input: deps.guiChannel.input(),
        emit: lineEmitter(deps.guiChannel.write),
      });
    });
}
