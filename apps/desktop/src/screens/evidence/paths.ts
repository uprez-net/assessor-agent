import type { EvidencePathCheck, EvidencePathKind } from "@aa/core";
import type { IconName } from "#src/kit/icons.tsx";

/**
 * Evidence by path (#257): what the assessor typed or pasted, as the paths to queue, and the
 * queue itself with what the sidecar found each path to be. The webview only handles paths:
 * whether a path exists is asked of the sidecar (`evidence.check`), which never opens it.
 */

/** Quotes a file manager adds when it copies a path ("Copy as path" on Windows). */
const QUOTED = /^(["'])(.*)\1$/s;

/** One typed or pasted line as a path: trimmed, with surrounding quotes taken off. */
export const pathOfLine = (line: string): string => {
  const trimmed = line.trim();
  return (QUOTED.exec(trimmed)?.[2] ?? trimmed).trim();
};

/**
 * The paths in what was typed or pasted: one per line (Windows or POSIX line ends), quotes
 * stripped, blank lines dropped, each once. Spaces inside a path are kept: they are common in
 * folder names, so a line is never split on them.
 */
export const parsePaths = (text: string): string[] => [
  ...new Set(
    text
      .split(/\r\n|\r|\n/)
      .map(pathOfLine)
      .filter((path) => path !== ""),
  ),
];

/** A queued path, and what it is once the sidecar has checked it. */
export interface QueuedPath {
  readonly path: string;
  /** Undefined while the check is in hand. */
  readonly kind?: EvidencePathKind;
}

/** The queue with `more` paths added at the end, each path once, in the order given. */
export const queued = (current: readonly QueuedPath[], more: readonly string[]): QueuedPath[] => {
  const known = new Set(current.map((item) => item.path));
  const added = [...new Set(more)].filter((path) => !known.has(path)).map((path) => ({ path }));
  return [...current, ...added];
};

/** The queue with the sidecar's checks filled in; a path it did not name keeps its state. */
export const withChecks = (
  current: readonly QueuedPath[],
  checks: readonly EvidencePathCheck[],
): QueuedPath[] => {
  const kinds = new Map(checks.map((check) => [check.path, check.kind]));
  return current.map((item) => {
    const kind = kinds.get(item.path);
    return kind === undefined ? item : { ...item, kind };
  });
};

/** The paths still to be checked. */
export const unchecked = (queue: readonly QueuedPath[]): string[] =>
  queue.filter((item) => item.kind === undefined).map((item) => item.path);

/** The paths that may be sent: checked, and found to be a folder, ZIP archive or file. */
export const sendable = (queue: readonly QueuedPath[]): string[] =>
  queue
    .filter((item) => item.kind === "folder" || item.kind === "zip" || item.kind === "file")
    .map((item) => item.path);

/** How a queued path shows: its icon and its kind in words, never by colour alone. */
export const KIND_LOOK: Readonly<
  Record<EvidencePathKind | "checking", { readonly icon: IconName; readonly words: string }>
> = {
  folder: { icon: "folder", words: "Folder" },
  zip: { icon: "zip", words: "ZIP archive" },
  file: { icon: "file", words: "File" },
  missing: { icon: "error", words: "Not found: it will not be added" },
  unreadable: { icon: "warning", words: "Cannot be read: it will not be added" },
  checking: { icon: "refresh", words: "Checking" },
};
