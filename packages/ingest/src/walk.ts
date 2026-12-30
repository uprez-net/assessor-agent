import type { BigIntStats, Stats } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { aaError, err, type IngestSkipReason, ok, type Result } from "@aa/core";
import {
  examine,
  FD_PATHS,
  type FolderFailure,
  type FolderIdentity,
  type FolderPlace,
  type ListedFolder,
  openFolder,
  type WalkHooks,
} from "#src/folders.ts";

/** The counts of a walk that has passed over nothing. */
export const NONE_SKIPPED: Readonly<Record<IngestSkipReason, number>> = {
  symlink: 0,
  hidden: 0,
  special: 0,
};

/**
 * Which file a path named when the walk saw it: its device and inode (`lstat`), which reading it
 * later must find again, so a file replaced after the walk is not read in its place.
 */
export interface FileIdentity {
  readonly dev: bigint;
  readonly ino: bigint;
}

/** One regular file the walk found. */
export interface FoundFile {
  /** Where it is on this machine, to read it; never a link, so it opens without following one. */
  readonly absolutePath: string;
  /**
   * The path the store keeps: the ingested folder's own name, then the path inside it, with `/`
   * between folders whatever the platform, so the same folder gives the same paths from any
   * place and any machine. Ingesting one file keeps only its name.
   */
  readonly storedPath: string;
  readonly sizeBytes: number;
  /** Null when it could not be examined (it went away, or may not be read): it is unreadable. */
  readonly identity: FileIdentity | null;
  /**
   * The folders the walk listed on the way to it, from the root down, as they were when listed:
   * reading it later checks that it is still reached through these very folders (folders.ts).
   */
  readonly folders: readonly FolderIdentity[];
}

/** A folder found under the root that could not be listed; nothing under it was found. */
export interface FolderProblem {
  /** Its stored-form path. */
  readonly path: string;
  readonly reason: FolderFailure;
}

/** What the walk found under one path, in a stable order (by name, folder by folder). */
export interface WalkResult {
  readonly files: readonly FoundFile[];
  readonly skipped: Readonly<Record<IngestSkipReason, number>>;
  readonly folderProblems: readonly FolderProblem[];
}

/** Tests only: change the tree at points of the walk, or walk as on a platform with no `/proc`. */
export interface WalkTesting {
  readonly hooks?: WalkHooks | undefined;
  readonly portable?: boolean | undefined;
}

export interface WalkOptions {
  /** Keep names that start with a dot, which the walk otherwise leaves out. */
  readonly includeHidden?: boolean | undefined;
  readonly testing?: WalkTesting | undefined;
}

/** Whether a walk, and the reads of what it found, are exact (folders.ts). */
export const isExact = (testing: WalkTesting | undefined) => FD_PATHS && testing?.portable !== true;

const NOT_FOUND = aaError("USER_NOT_FOUND", "The evidence path does not exist");
const NOT_FILE_OR_FOLDER = aaError(
  "USER_INVALID_ARGUMENT",
  "The evidence path is neither a file nor a folder",
);
const UNREADABLE = aaError("USER_INVALID_ARGUMENT", "The evidence path cannot be read");

/**
 * Checks that `path` (followed if a link) is a file or folder that can be examined, as the walk
 * will; the CLI calls it before it unlocks, so a mistyped path costs no unlock.
 */
export async function checkEvidencePath(path: string): Promise<Result<Stats>> {
  let info: Stats;
  try {
    info = await stat(resolve(path));
  } catch (cause) {
    const code = (cause as { code?: unknown } | null)?.code;
    return err(code === "ENOENT" || code === "ENOTDIR" ? NOT_FOUND : UNREADABLE);
  }
  return info.isFile() || info.isDirectory() ? ok(info) : err(NOT_FILE_OR_FOLDER);
}

/**
 * Finds the evidence under `root` (FR-10). `root` itself may be a link, since the assessor named
 * it; it is walked from its real path. Below it, symbolic links and junctions are never followed,
 * even one swapped in for a folder while the walk runs (folders.ts), so the walk cannot leave the
 * folder or loop; links, names starting with a dot (unless `includeHidden`) and anything that is
 * not a regular file or folder are counted as skipped, and a folder that changed while it was
 * listed is reported. Each file is examined with `lstat` (not followed), and its size, identity
 * and the folders above it kept for reading it (source.ts). Nothing is opened but folders.
 */
export async function walkEvidence(
  root: string,
  options: WalkOptions = {},
): Promise<Result<WalkResult>> {
  const top = resolve(root);
  const found = await checkEvidencePath(top);
  if (!found.ok) return found;
  const info = found.value;
  const name = basename(top) || "evidence";
  const skipped: Record<IngestSkipReason, number> = { ...NONE_SKIPPED };
  // The file or folder the link names, by its own path, so reading it follows no link either.
  const real = await realpath(top).then(
    (path) => path,
    () => null,
  );
  if (real === null) return err(UNREADABLE);
  if (info.isFile()) {
    const examined = await examine(real);
    if (examined === undefined || !examined.isFile()) return err(UNREADABLE);
    const files = [foundFile(real, name, examined, [])];
    return ok({ files, skipped, folderProblems: [] });
  }

  const exact = isExact(options.testing);
  const hooks = options.testing?.hooks;
  const files: FoundFile[] = [];
  const folderProblems: FolderProblem[] = [];
  const visit = async (
    place: FolderPlace,
    stored: string,
    above: readonly FolderIdentity[],
  ): Promise<void> => {
    const opened = await openFolder(place, exact, hooks);
    if (opened.kind === "failed") {
      folderProblems.push({ path: stored, reason: opened.reason });
      return;
    }
    try {
      await visitListed(opened.folder, place.path, stored, [...above, opened.folder.identity]);
    } finally {
      await opened.folder.close();
    }
  };
  const visitListed = async (
    folder: ListedFolder,
    path: string,
    stored: string,
    folders: readonly FolderIdentity[],
  ): Promise<void> => {
    for (const entry of folder.entries) {
      const place = { path: join(path, entry.name), reach: folder.child(entry.name) };
      const storedPath = `${stored}/${entry.name}`;
      if (entry.isSymbolicLink()) skipped.symlink += 1;
      else if (entry.name.startsWith(".") && options.includeHidden !== true) skipped.hidden += 1;
      else if (entry.isDirectory()) await visit(place, storedPath, folders);
      else if (!entry.isFile()) skipped.special += 1;
      else {
        // What the name is now, not followed: it may have been replaced since it was listed.
        const examined = await examine(place.reach);
        if (examined?.isSymbolicLink() === true) skipped.symlink += 1;
        else if (examined !== undefined && !examined.isFile()) skipped.special += 1;
        else files.push(foundFile(place.path, storedPath, examined ?? null, folders));
      }
    }
  };
  await visit({ path: real, reach: real }, name, []);
  if (folderProblems[0]?.path === name) return err(UNREADABLE);
  return ok({ files, skipped, folderProblems });
}

const foundFile = (
  absolutePath: string,
  storedPath: string,
  info: BigIntStats | null,
  folders: readonly FolderIdentity[],
): FoundFile => ({
  absolutePath,
  storedPath,
  sizeBytes: info === null ? 0 : Number(info.size),
  identity: info === null ? null : { dev: info.dev, ino: info.ino },
  folders,
});
