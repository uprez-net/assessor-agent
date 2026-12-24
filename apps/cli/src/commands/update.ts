import { ok } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { JSON_HELP } from "#src/options.ts";
import { type OutputOptions, reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import {
  checkUpdates,
  confirmUpdate,
  fetchUpdate,
  installUpdate,
  offerOf,
} from "#src/update/flow.ts";
import { outcomeText, renderUpdateText } from "#src/update/render.ts";

interface UpdateOptions extends OutputOptions {
  readonly check?: boolean | undefined;
  readonly yes?: boolean | undefined;
  readonly dataDir?: string | undefined;
}

const say = (line: string): void => void process.stderr.write(`aa: ${line}\n`);

async function update(options: UpdateOptions, deps: CommandDeps): Promise<void> {
  const { updates: host, env, prompter } = deps;
  const checked = await checkUpdates(host);
  if (!checked.ok) return reportError(checked.error, options);
  const report = checked.value;
  const print = () => writeResult(ok(report), options, renderUpdateText);
  if (options.check === true) return print();
  const offer = offerOf(report, host);
  if (offer.ok && offer.value === null) return print();
  // With --json the one document on stdout is how the update ended.
  if (options.json !== true) print();
  if (!offer.ok) return reportError(offer.error, options);
  if (offer.value === null) return;
  if (options.yes !== true) {
    const yes = await confirmUpdate(offer.value, report.current, prompter);
    if (!yes.ok) return reportError(yes.error, options);
    if (!yes.value) {
      if (options.json === true) print();
      return say("not updated");
    }
  }
  const { version } = offer.value;
  const dataRoot = dataRootFrom(options.dataDir, env);
  say(`downloading version ${version} and checking its signature`);
  const ready = await fetchUpdate(offer.value, host, { dataRoot });
  if (!ready.ok) return reportError(ready.error, options);
  say("signature verified; starting the installer");
  const installed = await installUpdate(ready.value, host, { asks: "terminal", dataRoot, env });
  if (!installed.ok) return reportError(installed.error, options);
  const outcome = installed.value;
  writeResult(ok({ ...report, outcome }), options, () => `${outcomeText(version, outcome)}\n`);
}

/**
 * `aa update [--check] [--yes] [--json] [--data-dir <path>]` (Amendment A7, decision 0014): asks
 * GitHub for newer releases, shows what changed in each, and on a yes downloads the installer,
 * checks its signature and runs it. The one command that contacts GitHub, and only when run.
 */
export function registerUpdate(program: Command, deps: CommandDeps): void {
  program
    .command("update")
    .description("check GitHub for a newer version, show what changed, and install it")
    .option("--check", "only show what is new; install nothing")
    .option("--yes", "install without asking")
    .option("--json", JSON_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .action((options) => update(options, deps));
}
