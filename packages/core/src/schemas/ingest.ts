import { z } from "zod";
import { AaErrorCode } from "#src/errors.ts";
import { EngagementId } from "#src/ids.ts";
import { ParseFailure } from "#src/parse.ts";
import { Classification } from "#src/schemas/ism.ts";
import { Count } from "#src/schemas/records.ts";
import { KeywordOnlyReason } from "#src/schemas/search.ts";

/**
 * Why the folder walk left a path out (`aa ingest`): a symbolic link or junction (never followed,
 * so the walk cannot leave the folder or loop), a hidden file or folder (a name starting with a
 * dot; `--include-hidden` keeps them), or anything that is not a regular file or folder (a
 * socket, a pipe, a device).
 */
export const IngestSkipReason = z.enum(["symlink", "hidden", "special"]);
export type IngestSkipReason = z.infer<typeof IngestSkipReason>;

/**
 * Why a file has no text. Every `ParseFailure`, for files that were stored with
 * `parseStatus: "failed"`; and for files that were not stored at all, three of the reader's own:
 * `unreadable` (the operating system refused to read it), `not_regular` (after the walk found it,
 * it was replaced by a link, a pipe or anything else that is not a regular file) and
 * `changed_while_reading` (it is no longer the file the walk found, or its bytes or size changed
 * while it was read), and the parse failures that describe the machine rather than the file
 * (`TRANSIENT_PARSE_FAILURES`). Five are only for a document a connector collects (Amendment A8):
 * `holds_secret` (not plain text, so a secret in it could not be masked), `not_checked` (not all of
 * its text could be read, so it could not be checked for one), `in_git_lfs` (the repository holds
 * only a pointer to it), `no_access` (the key may not read it, or the service is not in use) and
 * `rate_limited` (the provider kept saying to slow down). Running ingest again takes a file that
 * was not stored.
 */
export const IngestFailure = z.enum([
  ...ParseFailure.options,
  "unreadable",
  "not_regular",
  "changed_while_reading",
  "holds_secret",
  "not_checked",
  "in_git_lfs",
  "no_access",
  "rate_limited",
]);
export type IngestFailure = z.infer<typeof IngestFailure>;

/**
 * Parse failures that say more about the machine at the time (a worker that could not start, a
 * memory reading or OS limit that could not be taken or set, a parse cut short by Ctrl-C, a time
 * or memory limit hit under load, an unexpected fault) than about the file. A file that fails
 * with one is not stored, so the next run tries it again; any other parse failure is the
 * parser's verdict on the file and is stored with it.
 */
export const TRANSIENT_PARSE_FAILURES: ReadonlySet<ParseFailure> = new Set([
  "spawn_failed",
  "watchdog_unavailable",
  "containment_unavailable",
  "cancelled",
  "unexpected",
  "timeout",
  "memory_limit",
]);

/**
 * One path the assessor has to look at: a file stored but `failed` or `needs_ocr`, or a file or
 * folder `not_stored` (`folder` is true for a folder the walk could not list). `path` is the path
 * as stored (the ingested folder's name, then the path inside it, with `/` between folders): the
 * assessor's own file name, shown to them, never logged.
 */
export const IngestProblem = z.strictObject({
  path: z.string().min(1),
  status: z.enum(["failed", "needs_ocr", "not_stored"]),
  reason: IngestFailure.optional(),
  folder: z.literal(true).optional(),
});
export type IngestProblem = z.infer<typeof IngestProblem>;

/** `aa ingest --json` (BUILD-SPEC Appendix B: one schema per command in core). */
export const IngestReport = z.strictObject({
  engagementId: EngagementId,
  label: Classification,
  /**
   * False when the run was stopped early; running the same command again carries on. A run that
   * reached its last file is complete even if some files were `not_stored` (see `problems`).
   */
  complete: z.boolean(),
  /** Regular files the walk found. */
  found: Count,
  /** Stored by this run: `parsed`, `needs_ocr` and `failed` files alike. */
  stored: Count,
  /** Already stored with the same path and SHA-256, so left as they were. */
  unchanged: Count,
  skipped: z.record(IngestSkipReason, Count),
  chunks: Count,
  /** Bytes of the files stored by this run. */
  bytes: Count,
  /** Evidence copies of an earlier, interrupted run that were removed (`evidence.discarded`). */
  discarded: Count,
  problems: z.array(IngestProblem),
  /**
   * Set when every file was taken but adding the new chunks to the keyword index then failed: the
   * error's code. The evidence is stored, and the next `aa search` indexes the chunks (#127).
   */
  notIndexed: AaErrorCode.optional(),
  /**
   * Chunks this run embedded for search by meaning (#269), so the first question does not embed
   * the corpus; absent when embedding did not run.
   */
  embedded: Count.optional(),
  /**
   * Why the new chunks were not all embedded: why search keeps to the keyword leg (`--no-embed`
   * is `requested`), `stopped` when Ctrl-C ended the run with chunks still to embed, or the
   * error's code. The evidence is stored either way, and the next search embeds what is missing.
   */
  notEmbedded: z.union([KeywordOnlyReason, z.literal("stopped"), AaErrorCode]).optional(),
});
export type IngestReport = z.infer<typeof IngestReport>;
