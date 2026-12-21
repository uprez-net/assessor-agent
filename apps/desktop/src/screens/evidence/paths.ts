import {
  EVIDENCE_PATH_MAX,
  EVIDENCE_PATHS_MAX,
  type EvidencePathCheck,
  type EvidencePathKind,
} from "@aa/core";
import type { IconName } from "#src/kit/icons.tsx";

/**
 * Evidence by path (#257): what the assessor typed or pasted, as the paths to queue, and the
 * queue itself with what the sidecar found each path to be. The webview only handles paths:
 * whether a path exists is asked of the sidecar (`evidence.check`), which never opens it.
 */

/** Quotes a file manager adds when it copies a path ("Copy as path" on Windows). */
const QUOTED = /^(["'])(.*)\1$/s;

/**
 * One typed or pasted line as a path: trimmed, with surrounding quotes taken off. Spaces inside
 * the quotes are kept, since on POSIX `"/tmp/policy "` and `/tmp/policy` are different files.
 */
export const pathOfLine = (line: string): string => {
  const trimmed = line.trim();
  return QUOTED.exec(trimmed)?.[2] ?? trimmed;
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

/**
 * What a queued path is: the sidecar's answer, or the app's own when it cannot ask: `too-long`
 * for a path longer than the sidecar takes, `unchecked` when the check itself failed.
 */
export type QueuedKind = EvidencePathKind | "too-long" | "unchecked";

/** A queued path, and what it is once the sidecar has checked it. */
export interface QueuedPath {
  readonly path: string;
  /** Undefined while the check is in hand. */
  readonly kind?: QueuedKind;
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

/**
 * The paths still to be checked, split as the sidecar takes them: a path longer than it accepts is
 * left out (it would refuse the whole request), and each batch holds at most its limit.
 */
export const checkBatches = (paths: readonly string[]): string[][] => {
  const fit = paths.filter((path) => path.length <= EVIDENCE_PATH_MAX);
  const batches: string[][] = [];
  for (let at = 0; at < fit.length; at += EVIDENCE_PATHS_MAX)
    batches.push(fit.slice(at, at + EVIDENCE_PATHS_MAX));
  return batches;
};

/** The queue with each of `paths` given `kind`, where it is still unchecked. */
export const withKind = (
  current: readonly QueuedPath[],
  paths: readonly string[],
  kind: QueuedKind,
): QueuedPath[] => {
  const named = new Set(paths);
  return current.map((item) =>
    item.kind === undefined && named.has(item.path) ? { ...item, kind } : item,
  );
};

/** The queue with every unchecked path longer than the sidecar takes marked `too-long`. */
export const withTooLong = (current: readonly QueuedPath[]): QueuedPath[] =>
  withKind(
    current,
    unchecked(current).filter((path) => path.length > EVIDENCE_PATH_MAX),
    "too-long",
  );

/** The paths that may be sent: checked, and found to be a folder, ZIP archive or file. */
export const sendable = (queue: readonly QueuedPath[]): string[] =>
  queue
    .filter((item) => item.kind === "folder" || item.kind === "zip" || item.kind === "file")
    .map((item) => item.path);

/** How a queued path shows: its icon and its kind in words, never by colour alone. */
export const KIND_LOOK: Readonly<
  Record<QueuedKind | "checking", { readonly icon: IconName; readonly words: string }>
> = {
  folder: { icon: "folder", words: "Folder" },
  zip: { icon: "zip", words: "ZIP archive" },
  file: { icon: "file", words: "File" },
  missing: { icon: "error", words: "Not found: it will not be added" },
  unreadable: { icon: "warning", words: "Cannot be read: it will not be added" },
  "too-long": { icon: "warning", words: "Path too long to check: it will not be added" },
  unchecked: { icon: "warning", words: "Could not be checked: remove it and add it again" },
  checking: { icon: "refresh", words: "Checking" },
};
