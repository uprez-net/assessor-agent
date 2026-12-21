import type { Parsed } from "#src/changelog.ts";
import { VERSION_MANIFEST } from "#src/version.ts";

/** The lockfile, which records each workspace's version too. */
export const LOCKFILE = "bun.lock";

/**
 * A file that records the release version, and where in it: the pattern's second group is the
 * version, the first and third the text around it, which is kept as it is.
 */
export interface VersionFile {
  readonly path: string;
  readonly pattern: RegExp;
}

const JSON_VERSION = /^(\s*"version":\s*")([^"]*)(")/m;

const lockEntry = (dir: string, name: string): RegExp =>
  new RegExp(`("${dir}": \\{\\s*"name": "${name}",\\s*"version": ")([^"]*)(")`);

/** The CLI's package.json, the source of the release version. */
export const CLI_MANIFEST: VersionFile = { path: VERSION_MANIFEST, pattern: JSON_VERSION };

/** The CLI workspace's entry in bun.lock. */
export const CLI_LOCK: VersionFile = { path: LOCKFILE, pattern: lockEntry("apps/cli", "@aa/cli") };

/**
 * The desktop app's versions (P14), which must equal the CLI's: one release, one version, since
 * the app refuses an engine of another version at start. Line ends may be CRLF (a Windows
 * checkout).
 */
export const DESKTOP_VERSION_FILES: readonly VersionFile[] = [
  { path: "apps/desktop/package.json", pattern: JSON_VERSION },
  { path: LOCKFILE, pattern: lockEntry("apps/desktop", "@aa/desktop") },
  { path: "apps/desktop/src-tauri/tauri.conf.json", pattern: JSON_VERSION },
  {
    path: "apps/desktop/src-tauri/Cargo.toml",
    pattern: /^(\[package\]\r?\nname = "assessor-agent-desktop"\r?\nversion = ")([^"]*)(")/m,
  },
  {
    path: "apps/desktop/src-tauri/Cargo.lock",
    pattern: /^(name = "assessor-agent-desktop"\r?\nversion = ")([^"]*)(")/m,
  },
];

/** Every place `release prepare` sets the new version. */
export const VERSION_FILES: readonly VersionFile[] = [
  CLI_MANIFEST,
  CLI_LOCK,
  ...DESKTOP_VERSION_FILES,
];

/** The version `file` records in `text`, if it has one. */
export const versionIn = (file: VersionFile, text: string): string | undefined =>
  file.pattern.exec(text)?.[2];

/** Sets the version in `text`, keeping the rest of it as it is. */
export function setVersionIn(file: VersionFile, text: string, version: string): Parsed<string> {
  const next = text.replace(file.pattern, `$1${version}$3`);
  return versionIn(file, next) === version
    ? { ok: true, value: next }
    : { ok: false, message: `${file.path} has no version to set (${file.pattern.source})` };
}

/** The new text of each file in VERSION_FILES with `version` set; a file listed twice gets both. */
export function setVersions(
  version: string,
  readText: (path: string) => string | undefined,
): Parsed<ReadonlyMap<string, string>> {
  const texts = new Map<string, string>();
  for (const file of VERSION_FILES) {
    const set = setVersionIn(file, texts.get(file.path) ?? readText(file.path) ?? "", version);
    if (!set.ok) return set;
    texts.set(file.path, set.value);
  }
  return { ok: true, value: texts };
}

/** Each desktop version that is not `version`, the CLI's, said in a sentence. */
export function desktopVersionDrift(
  version: string,
  readText: (path: string) => string | undefined,
): string[] {
  return DESKTOP_VERSION_FILES.flatMap((file) => {
    const found = versionIn(file, readText(file.path) ?? "");
    return found === version
      ? []
      : [
          `${file.path} gives the desktop app ${found === undefined ? "no version" : `version ${found}`}, not the CLI's ${version}`,
        ];
  });
}
