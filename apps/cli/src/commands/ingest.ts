import { Classification, EXIT_CODE, err, type IngestReport, ok, type Result } from "@aa/core";
import {
  checkEvidencePath,
  checkIngestOptions,
  FILE_PEAK_BYTES,
  INGEST_MEMORY_BYTES,
  ingestEvidence,
  MAX_PARSE_WORKERS,
  parseWorkersOf,
  sandboxParser,
} from "@aa/ingest";
import { mediaTypeForName } from "@aa/parse";
import { openKeywordIndex } from "@aa/search";
import { type Command, Option } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { loadManifest } from "#src/engagement/manifest.ts";
import { closeEngagement, type OpenEngagement, openEngagement } from "#src/engagement/session.ts";
import { notStored, renderIngestText } from "#src/ingest/render.ts";
import {
  ENGAGEMENT_HELP,
  JSON_HELP,
  PARALLEL_HELP,
  parseParallel,
  wholeNumberUpTo,
} from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { embedChunks, stoppedEmbedding } from "#src/search/embed-chunks.ts";

/** The exit status of a process ended by SIGINT, as a shell reports it. */
const INTERRUPTED = 130;

/** Shows `done of total` on one line of an interactive stderr; nothing anywhere else. */
function progressLine(enabled: boolean) {
  return {
    show: (done: number, total: number, what = "ingesting", unit = "files") => {
      if (enabled) process.stderr.write(`\r\u001b[2K  ${what} ${done} of ${total} ${unit}`);
    },
    clear: () => {
      if (enabled) process.stderr.write("\r\u001b[2K");
    },
  };
}

/**
 * Adds the chunks just stored to the keyword index (BUILD-SPEC: the index is built during
 * `aa ingest`). A run stopped with Ctrl-C leaves them for the next ingest or search to index.
 */
export async function indexChunks(opened: OpenEngagement): Promise<Result<void>> {
  const index = await openKeywordIndex(opened.store, opened.session);
  const synced = index.ok ? await index.value.sync() : index;
  return synced.ok ? ok(undefined) : synced;
}

/**
 * The ingest report once the index step ran: as it was, or with the index step's error code as a
 * warning, since the evidence is stored either way and the next search indexes it (#127).
 */
export const afterIndexing = (report: IngestReport, indexed: Result<void>): IngestReport =>
  indexed.ok ? report : { ...report, notIndexed: indexed.error.code };

/** What one ingest takes: the path and options of `aa ingest`, a stop signal and a progress sink. */
export interface IngestRequest extends IngestSteps {
  readonly path: string;
  readonly label: Classification | undefined;
  readonly suppliedBy: string | undefined;
  readonly includeHidden: boolean;
  /** `--parse-workers N`: files read and parsed at once (#270). */
  readonly parseWorkers?: number | undefined;
}

/** What follows any ingest, an import's included: stopping, progress, and embedding or not. */
export interface IngestSteps {
  readonly signal: AbortSignal;
  readonly onProgress: (done: number, total: number) => void;
  /** False for `--no-embed`: the new chunks are left for the first search to embed. */
  readonly embed: boolean;
  /** `--parallel N`: embedding calls at once. */
  readonly parallel?: number | undefined;
  /** Chunks embedded so far, of how many. */
  readonly onEmbedProgress?: ((done: number, total: number) => void) | undefined;
}

/** `--parse-workers`: what it does and what each worker costs in memory (decision 0011). */
/** Parses `--parse-workers <n>`: 1 to `MAX_PARSE_WORKERS`. */
export const parseWorkers = wholeNumberUpTo(MAX_PARSE_WORKERS);

export const PARSE_WORKERS_HELP = `files read and parsed at once, 1 to ${MAX_PARSE_WORKERS} (default ${parseWorkersOf(undefined)}, within the ${INGEST_MEMORY_BYTES / 1_000_000} MB memory budget; each more adds up to ${FILE_PEAK_BYTES / 1_000_000} MB)`;

/**
 * Takes the evidence at `request.path` into the open engagement and, unless stopped, adds the new
 * chunks to the keyword index and embeds them with the configured embeddings model (#269), so the
 * first question does not embed the corpus. A failed index or embedding step leaves the stored
 * evidence as it is: the report says why, and the next search picks up what is missing (#127).
 * A stop during embedding starts no new batches. A security refusal from the embeddings model is
 * the error, with the evidence still stored.
 */
export async function ingestInto(
  opened: OpenEngagement,
  deps: CommandDeps,
  request: IngestRequest,
): Promise<Result<IngestReport>> {
  const ingested = await ingestEvidence({
    store: opened.store,
    log: opened.log,
    path: request.path,
    parse: sandboxParser({ command: deps.parseCommand }),
    claimMediaType: mediaTypeForName,
    label: request.label,
    suppliedBy: request.suppliedBy,
    includeHidden: request.includeHidden,
    clock: deps.clock,
    signal: request.signal,
    onProgress: ({ done, total }) => request.onProgress(done, total),
    parseWorkers: request.parseWorkers,
  });
  if (!ingested.ok) return ingested;
  return indexAndEmbed(opened, deps, request, ingested.value);
}

/** Indexes and embeds what an ingest just stored; one that was stopped leaves both for later. */
export async function indexAndEmbed(
  opened: OpenEngagement,
  deps: CommandDeps,
  request: IngestSteps,
  ingested: IngestReport,
): Promise<Result<IngestReport>> {
  if (request.signal.aborted) return ok(ingested);
  const indexed = await indexChunks(opened);
  const report = afterIndexing(ingested, indexed);
  if (request.signal.aborted) {
    if (!request.embed) return ok(report);
    const stopped = stoppedEmbedding(opened);
    return stopped.ok ? ok({ ...report, ...stopped.value }) : stopped;
  }
  const { parallel } = request;
  const embedded = await embedChunks(opened, { ...deps, parallel }, !request.embed, {
    parallel,
    onProgress: request.onEmbedProgress,
    signal: request.signal,
  });
  return embedded.ok ? ok({ ...report, ...embedded.value }) : embedded;
}

/**
 * `aa ingest <path> --engagement <id> [--label] [--from] [--include-hidden] [--recovery]
 * [--data-dir] [--json]` (FR-10 to FR-13): unlocks the engagement, takes a folder or file of
 * evidence into it (@aa/ingest: hashed, copied encrypted, parsed in the sandbox, chunked,
 * audited), adds the new chunks to the keyword index (blinded tokens only) and locks it again. Progress shows on stderr at a terminal, as counts only. Ctrl-C
 * stops the run and reports what was done: the sandbox kills the parse in hand, and that file is
 * not recorded (its copy is discarded) but left for the next run, so no file is stored as
 * `crashed`; a second Ctrl-C ends at once. Either way, running the same command again carries
 * on. The label, the supplier and that the path exists are checked before the unlock, the label
 * and supplier against the engagement's manifest (and again after it, against its own record).
 *
 * Exit status: 0 when every file found was stored or already stored (files that gave no text are
 * listed, and stay as they are); 1 when the run stopped early (`complete: false`) or left files
 * or folders `not_stored` (unreadable, replaced or changed while read, or a parse that failed for
 * the machine's sake), which running the same command again tries again (a parse that fails for
 * the machine's sake on `MAX_INGEST_ATTEMPTS` runs is then stored as failed); 2 when the
 * embeddings model was refused for security (the evidence stays stored); 130 on a second Ctrl-C.
 */
export function registerIngest(program: Command, deps: CommandDeps): void {
  program
    .command("ingest")
    .description("take a folder or file of evidence into the engagement, encrypted and parsed")
    .argument("<path>", "the evidence folder or file (originals are only read, never changed)")
    .requiredOption("--engagement <id>", ENGAGEMENT_HELP)
    .addOption(
      new Option(
        "--label <classification>",
        "classification of this evidence (default: the engagement's)",
      ).choices(Classification.options),
    )
    .option("--from <supplier>", "who supplied the evidence, such as the client's ISSO")
    .option("--include-hidden", "also take files and folders whose names start with a dot")
    .option(
      "--no-embed",
      "leave the new chunks for the first search to embed (default: embed them now, if an embeddings model is set)",
    )
    .option("--parallel <n>", PARALLEL_HELP, parseParallel)
    .option("--parse-workers <n>", PARSE_WORKERS_HELP, parseWorkers)
    .option("--recovery", "unlock with the recovery code instead of the keychain or passphrase")
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", JSON_HELP)
    .action(async (path, options) => {
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const loaded = await loadManifest(dataRoot, options.engagement);
      const checked = loaded.ok
        ? checkIngestOptions(
            { label: options.label, suppliedBy: options.from },
            loaded.value.manifest.classification,
          )
        : loaded;
      const found = checked.ok ? await checkEvidencePath(path) : checked;
      if (!found.ok) {
        reportError(found.error, options);
        return;
      }
      const method = options.recovery === true ? "recovery" : "any";
      const opened = await openEngagement(dataRoot, options.engagement, method, deps);
      if (!opened.ok) {
        reportError(opened.error, options);
        return;
      }
      const stop = new AbortController();
      // Removing the listener inside it would end the process on this same signal (Bun), so
      // the listener stays and ends the process itself on the second Ctrl-C.
      const onInterrupt = () => {
        if (stop.signal.aborted) process.exit(INTERRUPTED);
        deps.warn(
          "\naa: stopping; the file in hand is left for the next run (Ctrl-C again to end now)\n",
        );
        stop.abort();
      };
      process.on("SIGINT", onInterrupt);
      const progress = progressLine(process.stderr.isTTY === true && options.json !== true);
      const ingested = await ingestInto(opened.value, deps, {
        path,
        label: options.label,
        suppliedBy: options.from,
        includeHidden: options.includeHidden === true,
        signal: stop.signal,
        onProgress: (done, total) => progress.show(done, total),
        embed: options.embed,
        parallel: options.parallel,
        parseWorkers: options.parseWorkers,
        onEmbedProgress: (done, total) => progress.show(done, total, "embedding", "chunks"),
      });
      progress.clear();
      process.off("SIGINT", onInterrupt);
      const closed = await closeEngagement(opened.value, "exit");
      const report = ingested.ok && !closed.ok ? err(closed.error) : ingested;
      writeResult(report, options, renderIngestText);
      if (report.ok && (!report.value.complete || notStored(report.value) > 0)) {
        process.exitCode = EXIT_CODE.user;
      }
    });
}
