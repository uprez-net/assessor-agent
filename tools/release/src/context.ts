import { join } from "node:path";
import { PRODUCT_NAME } from "@aa/core";
import { staysInRealDist } from "@aa/tools-build/paths";
import { REPO_ROOT } from "@aa/tools-build/run";
import { diskRepo, type Repo } from "@aa/tools-checks/repo";
import { parseEpoch } from "#src/epoch.ts";
import type { Product } from "#src/sbom.ts";
import { manifestVersion, releaseVersion, VERSION_MANIFEST } from "#src/version.ts";

/** The repository the release is built from, read-only. */
export const repo: Repo = diskRepo(REPO_ROOT);

/** A path relative to the repo root (release folders are always given that way). */
export const fromRoot = (path: string): string => join(REPO_ROOT, path);

/** A failure the user can fix; the CLI prints it and exits 1. */
export class ReleaseError extends Error {}

/** One line of the release tool's progress on stdout. */
export const say = (line: string): void => void process.stdout.write(`${line}\n`);

/**
 * The absolute path of a release folder, or of a file or folder in it, once checked to stay in the
 * repo's real dist/ with symbolic links followed: nothing is deleted or written through a link
 * that leads elsewhere, before the build would refuse it.
 */
export function inRealDist(path: string): string {
  if (!staysInRealDist(REPO_ROOT, path)) {
    throw new ReleaseError(`${path} leads out of dist/ through a symbolic link`);
  }
  return fromRoot(path);
}

/**
 * SOURCE_DATE_EPOCH: the environment's value if set, else the commit time of HEAD, so every
 * build of one commit uses the same time.
 */
export function resolveEpoch(env: Readonly<Record<string, string | undefined>>): number {
  const given = env.SOURCE_DATE_EPOCH;
  const text =
    given ??
    new TextDecoder().decode(
      Bun.spawnSync(["git", "log", "-1", "--format=%ct"], { cwd: REPO_ROOT }).stdout,
    );
  const epoch = parseEpoch(text);
  if (epoch === undefined) {
    throw new ReleaseError(
      given === undefined
        ? "cannot read the commit time of HEAD; set SOURCE_DATE_EPOCH"
        : `SOURCE_DATE_EPOCH is not whole seconds since 1970: "${given}"`,
    );
  }
  return epoch;
}

/** The product and its release version, checked against a tag when one is given. */
export function readProduct(tag: string | undefined): Product {
  const version = manifestVersion(repo.readText(VERSION_MANIFEST) ?? "") ?? "";
  const checked = releaseVersion(version, tag);
  if (!checked.ok) throw new ReleaseError(checked.message);
  return { name: PRODUCT_NAME, version: checked.version };
}

/** The file that pins the Bun version CI builds with. */
export const BUN_VERSION_FILE = ".bun-version";

/**
 * The version of the Bun runtime the build embeds: the running Bun, which must be the version
 * pinned in .bun-version, so the SBOM names the runtime CI actually ships.
 */
export function runtimeVersion(running: string = Bun.version): string {
  const pinned = repo.readText(BUN_VERSION_FILE)?.trim();
  if (pinned !== running) {
    throw new ReleaseError(
      `running Bun ${running}, but ${BUN_VERSION_FILE} pins ${pinned ?? "nothing"}; build with the pinned version`,
    );
  }
  return running;
}
