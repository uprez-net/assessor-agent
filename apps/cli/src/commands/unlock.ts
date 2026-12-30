import { errorJson, map, ok } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { partialNotice } from "#src/connectors/partial.ts";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { loadManifest } from "#src/engagement/manifest.ts";
import { renderLockText, renderUnlockText } from "#src/engagement/render.ts";
import { closeEngagement, openEngagement } from "#src/engagement/session.ts";
import { ENGAGEMENT_HELP, JSON_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";

/**
 * `aa unlock` and `aa lock` (Appendix B: open or close the engagement keys). With no daemon
 * (principle P6), each `aa` process is one session: it unlocks the keys it needs and drops them
 * when its command ends. So `aa unlock` opens the engagement (keychain first, else the
 * passphrase; `--recovery` for the recovery code), checks its audit log, seal and record with the
 * data key, records the unlock and then the lock as it ends; and `aa lock` has no keys to drop:
 * it confirms the engagement exists and that no `aa` process keeps its keys.
 */
export function registerUnlockAndLock(program: Command, deps: CommandDeps): void {
  program
    .command("unlock")
    .description("open the engagement keys, check the audit log, and record the unlock")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--recovery", "unlock with the recovery code instead of the keychain or passphrase")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const method = options.recovery === true ? "recovery" : "any";
      const opened = await openEngagement(dataRoot, options.engagement, method, deps);
      if (!opened.ok) {
        reportError(opened.error, options);
        return;
      }
      const { manifest, via, keychainError } = opened.value;
      const partial = partialNotice(opened.value.log);
      if (partial !== null) deps.warn(`aa: warning: ${partial}\n`);
      const closed = await closeEngagement(opened.value, "exit");
      const report = map(closed, (head) => ({
        engagementId: manifest.id,
        via,
        keychainError: keychainError === null ? null : errorJson(keychainError),
        auditEntries: head.entries,
      }));
      writeResult(report, options, renderUnlockText);
    });

  program
    .command("lock")
    .description("close the engagement keys (no aa process keeps them once its command ends)")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const loaded = await loadManifest(dataRoot, options.engagement);
      const report = loaded.ok
        ? ok({ engagementId: loaded.value.manifest.id, locked: true as const })
        : loaded;
      writeResult(report, options, renderLockText);
    });
}
