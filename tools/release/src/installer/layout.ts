import { binaryName, type Target } from "@aa/tools-build/targets";
import { PRODUCT_NAME } from "#src/version.ts";

/**
 * The one definition every installer reads (decision 0009): names, metadata, install locations
 * and what goes on the machine. Each installer installs the release archive's tree for its
 * target, so `aa doctor` finds `SHA256SUMS` beside the binary's folder as in the offline bundle.
 */

/** The product as people see it: Start menu, Apps & features, the macOS installer. */
export const DISPLAY_NAME = "Assessor Agent";
export const PUBLISHER = "Uprez";
export const HOMEPAGE = "https://github.com/uprez-net/assessor-agent";
export const SUMMARY = "Local-first assistant for IRAP assessors";
/** The reverse-DNS id of the macOS package and the receipt `pkgutil --forget` removes. */
export const MACOS_PACKAGE_ID = "net.uprez.assessor-agent";

/** The kinds of installer a release ships; `sh` is the self-extracting `install.sh`. */
export type InstallerFormat = "msi" | "pkg" | "deb" | "rpm" | "apk" | "sh";

/** `bun-linux-x64-musl` becomes `linux-x64-musl`: the platform part of every release file name. */
export const platformOf = (target: Target): string => target.slice("bun-".length);

export const isMusl = (target: Target): boolean => target.endsWith("-musl");

/** The installers of each target (decision 0009, Formats). */
export function formatsOf(target: Target): readonly InstallerFormat[] {
  if (target.startsWith("bun-windows-")) return ["msi"];
  if (target.startsWith("bun-darwin-")) return ["pkg"];
  return isMusl(target) ? ["apk", "sh"] : ["deb", "rpm", "sh"];
}

/** The release file name of one installer, such as `assessor-agent-0.2.1-linux-x64-install.sh`. */
export const installerFile = (version: string, target: Target, format: InstallerFormat): string =>
  format === "sh"
    ? `${PRODUCT_NAME}-${version}-${platformOf(target)}-install.sh`
    : `${PRODUCT_NAME}-${version}-${platformOf(target)}.${format}`;

/** Where the program files go, and the `aa` link put on `PATH` where the OS uses one. */
export interface InstallPlace {
  readonly root: string;
  readonly link: string;
}

/** `.deb`, `.rpm` and `.apk`: the package manager owns both paths. */
export const LINUX_PACKAGE: InstallPlace = { root: "/opt/assessor-agent", link: "/usr/bin/aa" };
/** `install.sh` with no root: nothing outside the home folder. */
export const LINUX_USER: InstallPlace = {
  root: "$HOME/.local/lib/assessor-agent",
  link: "$HOME/.local/bin/aa",
};
/** `install.sh --system`: kept apart from the packages' paths, so the two never collide. */
export const LINUX_SYSTEM: InstallPlace = {
  root: "/usr/local/lib/assessor-agent",
  link: "/usr/local/bin/aa",
};
export const MACOS: InstallPlace = { root: "/usr/local/assessor-agent", link: "/usr/local/bin/aa" };
/** The folder name under `%LOCALAPPDATA%\Programs` (per user) or `%ProgramFiles%` (per machine). */
export const WINDOWS_FOLDER = DISPLAY_NAME;

/** Where the binary sits under the install root: the bundle's `<target>/aa`. */
export const binaryInRoot = (target: Target): string => `${target}/${binaryName(target)}`;

/**
 * The files of a release folder an installer for `target` carries: the target's own folder and
 * every shared file beside it (guides, SBOM, licences, notices, SHA256SUMS), exactly what the
 * release archive of that target holds. Other targets' folders and installers stay out.
 */
export function payloadPaths(releaseFiles: readonly string[], target: Target): string[] {
  return releaseFiles.filter((path) => {
    const top = path.split("/")[0] ?? "";
    if (top === target) return true;
    return !top.startsWith("bun-") && !top.startsWith(`${PRODUCT_NAME}-`);
  });
}

/** The file mode an installed file gets: the binary and scripts run, the rest is read-only text. */
export const modeOf = (path: string, target: Target): number =>
  path === binaryInRoot(target) || path.endsWith(".sh") || path.endsWith(".command")
    ? 0o755
    : 0o644;

/** Every folder that holds a payload file, parents first, `""` (the root itself) excluded. */
export function foldersOf(paths: readonly string[]): string[] {
  const folders = new Set<string>();
  for (const path of paths) {
    const parts = path.split("/");
    for (let end = 1; end < parts.length; end++) folders.add(parts.slice(0, end).join("/"));
  }
  return [...folders].sort();
}

/** The text every installer shows or prints about signatures until certificates exist. */
export const UNSIGNED_NOTE =
  "This installer is not signed yet: your system may warn that the publisher cannot be verified. " +
  "Check the file against SHA256SUMS from the release before you run it (INSTALLERS.md).";
