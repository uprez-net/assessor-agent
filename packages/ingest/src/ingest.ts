import type { AuditLog } from "@aa/audit";
import {
  aaError,
  Classification,
  type ClockPort,
  createLimiter,
  err,
  type IngestReport,
  type Limiter,
  map,
  ok,
  pipeInOrder,
  type Result,
  SuppliedBy,
  sharedPer,
  systemClock,
} from "@aa/core";
import {
  ENGAGEMENT_TABLE,
  type EngagementStore,
  EVIDENCE_FILES_TABLE,
  INGEST_ATTEMPTS_TABLE,
} from "@aa/store";
import {
  discardCopy,
  type FileOutcome,
  type IngestContext,
  knownKey,
  settle,
  type Taken,
  takeFile,
} from "#src/ingest-file.ts";
import { type EvidenceParser, type MediaTypeClaim, parseWorkersOf } from "#src/parser.ts";
import { reportBuilder } from "#src/report.ts";
import {
  type FoundFile,
  isExact,
  NONE_SKIPPED,
  type WalkResult,
  type WalkTesting,
  walkEvidence,
} from "#src/walk.ts";

/** Where one run of ingest has got to, after each file. */
export interface IngestProgress {
  readonly done: number;
  readonly total: number;
}

/** What every run of ingest is given, wherever its files come from. */
export interface IngestRun extends IngestOptions {
  /** The unlocked engagement's store and audit log. */
  readonly store: EngagementStore;
  readonly log: AuditLog;
  /** Parses one file: `sandboxParser` in the product. */
  readonly parse: EvidenceParser;
  /** The media type a file name claims, sent with its bytes; without it no file claims any. */
  readonly claimMediaType?: MediaTypeClaim | undefined;
  readonly clock?: ClockPort | undefined;
  /**
   * Stops the run: before its next file, or with the file in hand if its parse then fails (the
   * parse child is killed on Ctrl-C), which is then left for the next run. The files done so far
   * stay stored.
   */
  readonly signal?: AbortSignal | undefined;
  readonly onProgress?: ((progress: IngestProgress) => void) | undefined;
  /**
   * How many files are read and parsed at once, each in its own sandbox child (#270): by default
   * as many as ingest's memory budget holds (`parseWorkersOf`). Files are still recorded and
   * audited one at a time, in the walk's order.
   */
  readonly parseWorkers?: number | undefined;
}

export interface IngestInput extends IngestRun {
  /** A folder or one file. */
  readonly path: string;
  readonly includeHidden?: boolean | undefined;
  /** Tests only: change the tree during the walk, or walk as with no `/proc` (walk.ts). */
  readonly walkTesting?: WalkTesting | undefined;
}

const BAD_SUPPLIER = aaError(
  "USER_INVALID_ARGUMENT",
  "The supplier must be 1 to 200 characters of text, with no control characters",
);
const ABOVE_ENGAGEMENT = aaError(
  "SECURITY_REFUSED",
  "Evidence labelled above the engagement's classification cannot be ingested into it",
);
const NO_ENGAGEMENT_ROW = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The engagement's own record is missing",
);

const rank = (label: Classification) => Classification.options.indexOf(label);

/** What `ingestEvidence` checks of the assessor's own options before it reads anything. */
export interface IngestOptions {
  /** The classification of this evidence (FR-12); by default the engagement's own. */
  readonly label?: Classification | undefined;
  /** Who supplied it (FR-12), as the assessor typed it. */
  readonly suppliedBy?: string | undefined;
}

/** The options as a run uses them: the label it records, and the supplier, trimmed. */
export interface CheckedOptions {
  readonly label: Classification;
  readonly suppliedBy: string | undefined;
}

/**
 * Checks the label and supplier against the engagement's classification `ceiling`. The label is
 * the one given or the engagement's own; evidence above the engagement's classification is refused
 * (exit 2): the engagement, its folder and its model endpoint were set up for that classification
 * and no higher (PRD, Evidence handled outside its authorised boundary). The CLI also calls this
 * with the classification in the engagement's manifest before it unlocks, so a mistake costs no
 * Argon2id unlock; `ingestEvidence` checks again against the engagement's own record.
 */
export function checkIngestOptions(
  options: IngestOptions,
  ceiling: Classification,
): Result<CheckedOptions> {
  const supplier =
    options.suppliedBy === undefined ? undefined : SuppliedBy.safeParse(options.suppliedBy);
  if (supplier?.success === false) return err(BAD_SUPPLIER);
  const label = options.label ?? ceiling;
  if (rank(label) > rank(ceiling)) return err(ABOVE_ENGAGEMENT);
  return ok({ label, suppliedBy: supplier?.data });
}

/** `checkIngestOptions` against the engagement's own record, which only the data key vouches for. */
async function runOptions(
  store: EngagementStore,
  options: IngestOptions,
): Promise<Result<CheckedOptions>> {
  const engagement = await store.get(ENGAGEMENT_TABLE, store.engagementId);
  if (!engagement.ok) return engagement;
  if (engagement.value === null) return err(NO_ENGAGEMENT_ROW);
  return checkIngestOptions(options, engagement.value.classification);
}

/** Removes what an interrupted run left and records each copy removed; returns how many. */
async function discardLeftovers(store: EngagementStore, log: AuditLog): Promise<Result<number>> {
  const removed = await store.sweepEvidence();
  if (!removed.ok) return removed;
  for (const blobId of removed.value) {
    const audited = await log.append("system", {
      action: "evidence.discarded",
      payload: { blobId },
    });
    if (!audited.ok) return audited;
  }
  return ok(removed.value.length);
}

/**
 * The path and hash of every stored file, so an unchanged file is not taken twice. Only those two
 * fields are decrypted: an archive's inventory (`entries`) can be large.
 */
async function knownFiles(store: EngagementStore): Promise<Result<Set<string>>> {
  const files = await store.listFields(EVIDENCE_FILES_TABLE, ["originalPath", "sha256"]);
  return files.ok ? ok(new Set(files.value.map(knownKey))) : files;
}

/** How many earlier runs left each file for the next (`MAX_INGEST_ATTEMPTS`), by `knownKey`. */
async function attemptsSoFar(store: EngagementStore): Promise<Result<Map<string, number>>> {
  const attempts = await store.listFields(INGEST_ATTEMPTS_TABLE, ["originalPath", "sha256"]);
  if (!attempts.ok) return attempts;
  const counts = new Map<string, number>();
  for (const attempt of attempts.value) {
    const key = knownKey(attempt);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return ok(counts);
}

const ingestTurns = sharedPer<EngagementStore, Limiter>(createLimiter);

/**
 * `aa ingest` (P2-T6; FR-10, FR-12, FR-13): walks `path`, and for each file reads it once,
 * hashes it (SHA-256), skips it if a file with the same path and hash is stored, else writes its
 * encrypted copy, parses it in the sandbox, chunks its text, records `evidence.ingested` in the
 * audit log and commits its rows, one file at a time. A run that stops (a crash, Ctrl-C, a
 * failure) loses at most the file in hand: running it again sweeps that file's leftover copy,
 * skips what is stored and carries on. A file that cannot be read or parsed is reported and the
 * run goes on; a failure of the store or the audit log stops the run. A file that was not stored
 * (it could not be read, or its parse failed for a reason of the machine's) is taken again by the
 * next run, up to `MAX_INGEST_ATTEMPTS` runs for a parse failure; a file the parser failed on is
 * stored as failed and is not. A second run on the same open engagement waits for the first: its
 * sweep would remove the copy the first is about to record (#302).
 */
export const ingestEvidence = (input: IngestInput): Promise<Result<IngestReport>> =>
  ingestBatch<FoundFile>(input, async () => {
    const walked = await walkEvidence(input.path, {
      includeHidden: input.includeHidden,
      testing: input.walkTesting,
    });
    return map(walked, (found) => ({
      ...found,
      pathOf: (file) => file.storedPath,
      take: takeFile,
      exact: isExact(input.walkTesting),
    }));
  });

/** The files of one run, where the store keeps each, and how each is taken. */
export interface IngestBatch<F> extends Pick<WalkResult, "skipped" | "folderProblems"> {
  readonly files: readonly F[];
  readonly pathOf: (file: F) => string;
  readonly take: (ctx: IngestContext, file: F) => Promise<Result<Taken | FileOutcome>>;
  readonly exact: boolean;
}

/** Runs one batch, found by `batchOf` once its options are checked, when the store is its turn. */
export const ingestBatch = <F>(
  input: IngestRun,
  batchOf: () => Promise<Result<IngestBatch<F>>>,
): Promise<Result<IngestReport>> =>
  ingestTurns(input.store).run(() => ingestInTurn(input, batchOf), {
    cancel: { signal: input.signal, result: () => stoppedInQueue(input) },
  });

/** The report of a run stopped while it waited: nothing was read, and nothing changed. */
async function stoppedInQueue({ store, ...options }: IngestRun): Promise<Result<IngestReport>> {
  const checked = await runOptions(store, options);
  if (!checked.ok) return checked;
  const report = reportBuilder({
    engagementId: store.engagementId,
    label: checked.value.label,
    found: 0,
    skipped: NONE_SKIPPED,
    discarded: 0,
  });
  report.stopEarly();
  return ok(report.build());
}

async function ingestInTurn<F>(
  input: IngestRun,
  batchOf: () => Promise<Result<IngestBatch<F>>>,
): Promise<Result<IngestReport>> {
  const { store, log } = input;
  const checked = await runOptions(store, input);
  if (!checked.ok) return checked;
  const { label, suppliedBy } = checked.value;
  const batch = await batchOf();
  if (!batch.ok) return batch;
  const discarded = await discardLeftovers(store, log);
  if (!discarded.ok) return discarded;
  const known = await knownFiles(store);
  if (!known.ok) return known;
  const attempts = await attemptsSoFar(store);
  if (!attempts.ok) return attempts;

  const { files, skipped, folderProblems, pathOf, take, exact } = batch.value;
  const report = reportBuilder({
    engagementId: store.engagementId,
    label,
    found: files.length,
    skipped,
    discarded: discarded.value,
  });
  for (const folder of folderProblems) report.folderNotListed(folder);
  const ctx: IngestContext = {
    store,
    log,
    parse: input.parse,
    claim: input.claimMediaType ?? (() => undefined),
    clock: input.clock ?? systemClock,
    label,
    suppliedBy,
    known: known.value,
    attempts: attempts.value,
    signal: input.signal,
    exact,
  };
  let failed: Result<never> | undefined;
  const commit = async (taken: Result<Taken | FileOutcome>, index: number) => {
    const outcome = await settle(ctx, taken);
    if (!outcome.ok) {
      failed = outcome;
      return false;
    }
    if (outcome.value.kind === "stopped") {
      report.stopEarly();
      return false;
    }
    report.add(pathOf(files[index] as F), outcome.value);
    input.onProgress?.({ done: index + 1, total: files.length });
    return true;
  };
  // A copy taken ahead of a stop or a failure is no file's: removed now, or by the next sweep.
  const drop = async (taken: Result<Taken | FileOutcome>) => {
    if (taken.ok && taken.value.kind === "taken") await discardCopy(ctx, taken.value.blobId);
  };
  const workers = parseWorkersOf(input.parseWorkers);
  await pipeInOrder(files, workers, (file) => take(ctx, file), commit, drop);
  return failed ?? ok(report.build());
}
