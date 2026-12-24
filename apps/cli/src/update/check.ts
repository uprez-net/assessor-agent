import {
  compareVersions,
  HOMEPAGE,
  map,
  type ProductVersion,
  type PublishedRelease,
  type ReleaseSource,
  type Result,
  SUMS_FILE,
  type UpdateReport,
} from "@aa/core";
import type { Env } from "#src/data-root.ts";
import { updateFiles } from "#src/update/command.ts";
import type { Installed } from "#src/update/installed.ts";

/** The minisign signature over a release's `SHA256SUMS`. */
export const SIGNATURE_FILE = `${SUMS_FILE}.minisig`;

/** Set to `1`, the terminal app asks for a newer release once each time it starts (opt-in). */
export const UPDATE_CHECK_VARIABLE = "AA_UPDATE_CHECK";
export const checksAtStart = (env: Env): boolean => env[UPDATE_CHECK_VARIABLE] === "1";

/** The release files an update needs: the signed checksums, and this install's installer. */
const neededFiles = (version: string, installed: Installed | null): string[] => [
  SUMS_FILE,
  SIGNATURE_FILE,
  ...(installed === null ? [] : updateFiles(installed, version)),
];

/** Newer releases than `current`, and whether the newest with its signed files can be installed. */
export function updateReport(
  current: ProductVersion,
  published: readonly PublishedRelease[],
  installed: Installed | null,
): UpdateReport {
  const newer = published.filter(({ version }) => compareVersions(version, current) > 0);
  const ready = newer.find(({ version, files }) =>
    neededFiles(version, installed).every((file) => files.has(file)),
  );
  const latest = ready ?? newer[0];
  const upTo = latest === undefined ? [] : newer.slice(newer.indexOf(latest));
  const wanted =
    ready === undefined || installed === null ? [] : updateFiles(installed, ready.version);
  return {
    current,
    status: latest === undefined ? "current" : ready === undefined ? "pending" : "available",
    latest: latest?.version ?? null,
    releases: upTo.map(({ files: _files, ...notes }) => notes),
    installer: installed?.format ?? null,
    downloadBytes: wanted.reduce((sum, file) => sum + (ready?.files.get(file) ?? 0), 0),
    page:
      latest === undefined ? `${HOMEPAGE}/releases` : `${HOMEPAGE}/releases/tag/v${latest.version}`,
  };
}

export interface UpdateCheck {
  readonly releases: ReleaseSource;
  readonly current: ProductVersion;
  readonly installed: Installed | null;
}

/** Asks GitHub for the project's releases and compares them with this version. */
export const checkForUpdate = async (
  { releases, current, installed }: UpdateCheck,
  signal?: AbortSignal,
): Promise<Result<UpdateReport>> =>
  map(await releases.list(signal), (published) => updateReport(current, published, installed));
