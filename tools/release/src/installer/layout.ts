import { type InstallerFormat, PRODUCT_NAME } from "@aa/core";
import { binaryName, type Target } from "@aa/tools-build/targets";

/**
 * What every installer reads (decision 0009): its metadata and what goes on the machine; the
 * names and install locations are `@aa/core`'s, which `aa update` shares. Each installer installs the release archive's tree for its
 * target, so `aa doctor` finds `SHA256SUMS` beside the binary's folder as in the offline bundle.
 */

export const PUBLISHER = "Uprez";
export const SUMMARY = "Local-first assistant for IRAP assessors";
export const isMusl = (target: Target): boolean => target.endsWith("-musl");

/** The installers of each target (decision 0009, Formats). */
export function formatsOf(target: Target): readonly InstallerFormat[] {
  if (target.startsWith("bun-windows-")) return ["msi"];
  if (target.startsWith("bun-darwin-")) return ["pkg"];
  return isMusl(target) ? ["apk", "sh"] : ["deb", "rpm", "sh"];
}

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
