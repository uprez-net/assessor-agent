import {
  aaError,
  err,
  ok,
  type ReleasedVersion,
  type Result,
  sizeText,
  type UpdateReport,
} from "@aa/core";
import type { Env } from "#src/data-root.ts";
import type { Prompter } from "#src/prompt/prompter.ts";
import { checkForUpdate } from "#src/update/check.ts";
import { type Asks, installCommand } from "#src/update/command.ts";
import { clearUpdates, downloadUpdate, type ReadyUpdate } from "#src/update/download.ts";
import type { UpdateHost } from "#src/update/host.ts";
import type { Installed } from "#src/update/installed.ts";

/**
 * The steps of an update (decision 0014), which `aa update`, the terminal app and the desktop app
 * share: check, say what changed, ask, download and verify, then run the installer.
 */

export const BY_HAND = aaError(
  "USER_INVALID_ARGUMENT",
  "This copy of aa was not put here by an installer, so it cannot replace itself; get the new version from the release page",
);

export type UpdateOutcome = NonNullable<UpdateReport["outcome"]>;

export const checkUpdates = (
  host: UpdateHost,
  signal?: AbortSignal,
): Promise<Result<UpdateReport>> =>
  checkForUpdate(
    { releases: host.releases, current: host.current, installed: host.installed() },
    signal,
  );

/** An update that can be installed here. */
export interface Offer {
  readonly version: ReleasedVersion;
  readonly installed: Installed;
  readonly bytes: number;
}

/** What `report` offers this computer: null when there is nothing to install yet. */
export function offerOf(report: UpdateReport, host: UpdateHost): Result<Offer | null> {
  if (report.status !== "available" || report.latest === null) return ok(null);
  const installed = host.installed();
  if (installed === null) return err(BY_HAND);
  return ok({ version: report.latest, installed, bytes: report.downloadBytes });
}

/** Asks whether to install `offer`, saying what will happen. */
export const confirmUpdate = (
  offer: Offer,
  current: string,
  prompter: Prompter,
): Promise<Result<boolean>> =>
  prompter.confirm({
    message: `Update from ${current} to ${offer.version}?`,
    help: `This downloads ${sizeText(offer.bytes)} from the project's GitHub release, checks its signature, then runs the installer, which may ask for an administrator's password. An open engagement is locked first; engagements and settings are kept.`,
    initialValue: true,
  });

export interface FetchUpdate {
  readonly dataRoot: string;
  readonly signal?: AbortSignal | undefined;
  readonly onBytes?: (received: number) => void;
}

/** Downloads and verifies `offer`. */
export const fetchUpdate = (
  offer: Offer,
  host: UpdateHost,
  fetching: FetchUpdate,
): Promise<Result<ReadyUpdate>> =>
  downloadUpdate({
    releases: host.releases,
    publicKey: host.publicKey,
    version: offer.version,
    installed: offer.installed,
    ...fetching,
  });

export interface InstallRun {
  readonly asks: Asks;
  readonly dataRoot: string;
  readonly env: Env;
}

/**
 * Runs the installer of a verified update. On Windows it is only started: Windows Installer
 * replaces `aa.exe` once this process ends, so its file stays until the next update clears it.
 */
export async function installUpdate(
  ready: ReadyUpdate,
  host: UpdateHost,
  { asks, dataRoot, env }: InstallRun,
): Promise<Result<UpdateOutcome>> {
  const { root, exists } = host;
  const command = installCommand({ ...ready, asks, root, env, exists });
  if (!command.ok) return command;
  const options = { terminal: asks === "terminal", env };
  if (ready.installed.format === "msi") {
    const started = host.start(command.value, options);
    return started.ok ? ok("started") : started;
  }
  const done = await host.run(command.value, options);
  await clearUpdates(dataRoot);
  return done.ok ? ok("installed") : done;
}
