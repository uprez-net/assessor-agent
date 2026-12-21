import { renameSync, writeFileSync } from "node:fs";
import {
  bumpVersion,
  changelogFile,
  NEXT_CHANGELOG,
  type Parsed,
  parseChangelog,
  releasePrProblems,
} from "#src/changelog.ts";
import { fromRoot, ReleaseError, readProduct, repo } from "#src/context.ts";
import { revision } from "#src/git.ts";
import { manifestVersion, VERSION_MANIFEST } from "#src/version.ts";
import { desktopVersionDrift, setVersions } from "#src/version-files.ts";

const say = (line: string) => process.stdout.write(`${line}\n`);

function must<T>(parsed: Parsed<T>, what: string): T {
  if (!parsed.ok) throw new ReleaseError(`${what} ${parsed.message}`);
  return parsed.value;
}

/**
 * Turns changelog/next.md into a release: bumps the version as its front matter asks (the CLI's
 * package.json and the desktop app's files, with bun.lock and Cargo.lock) and renames it
 * changelog/v<version>.md.
 */
export function prepare(): number {
  const text = repo.readText(NEXT_CHANGELOG);
  if (text === undefined) throw new ReleaseError(`no ${NEXT_CHANGELOG}: write it first`);
  const { bump } = must(parseChangelog(text), NEXT_CHANGELOG);
  const current = readProduct(undefined).version;
  const next = must(bumpVersion(current, bump), `${VERSION_MANIFEST}:`);
  const target = changelogFile(next);
  if (repo.readText(target) !== undefined) throw new ReleaseError(`${target} already exists`);
  const texts = must(
    setVersions(next, (path) => repo.readText(path)),
    "",
  );
  for (const [path, updated] of texts) writeFileSync(fromRoot(path), updated);
  renameSync(fromRoot(NEXT_CHANGELOG), fromRoot(target));
  say(`${bump} release: ${current} -> ${next}; ${NEXT_CHANGELOG} is now ${target}`);
  return 0;
}

/** Checks the pull request at HEAD as a release into `base` (a ref such as origin/main). */
export function checkPr(base: string): number {
  const baseVersion = manifestVersion(revision.show(base, VERSION_MANIFEST) ?? "");
  if (baseVersion === undefined) throw new ReleaseError(`${base} has no ${VERSION_MANIFEST}`);
  const headVersion = readProduct(undefined).version;
  const readHead = (path: string) => repo.readText(path);
  const problems = [
    ...releasePrProblems({
      baseVersion,
      headVersion,
      addedChangelogs: revision.added(base, "changelog/"),
      readHead,
      tagExists: revision.tagExists,
    }),
    ...desktopVersionDrift(headVersion, readHead),
  ];
  for (const problem of problems) say(`not a release: ${problem}`);
  if (problems.length > 0) return 1;
  say(`release ${baseVersion} -> ${readProduct(undefined).version}: changelog ok`);
  return 0;
}

/** Prints the release notes of the CLI's version, from its changelog file. */
export function notes(): number {
  const path = changelogFile(readProduct(undefined).version);
  const text = repo.readText(path);
  if (text === undefined) throw new ReleaseError(`no ${path}`);
  say(must(parseChangelog(text), path).notes);
  return 0;
}
