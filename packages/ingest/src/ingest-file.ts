import type { AuditLog } from "@aa/audit";
import {
  BlobId,
  ChunkId,
  type Classification,
  type ClockPort,
  type EvidenceFile,
  EvidenceFileId,
  err,
  IngestAttemptId,
  type IngestFailure,
  MAX_INGEST_ATTEMPTS,
  type MediaType,
  ok,
  type ParseFailure,
  type ParseOutput,
  type ParseStatus,
  type Result,
  TRANSIENT_PARSE_FAILURES,
} from "@aa/core";
import { SANDBOX_ERRORS } from "@aa/sandbox";
import {
  CHUNKS_TABLE,
  type EngagementStore,
  EVIDENCE_FILES_TABLE,
  INGEST_ATTEMPTS_TABLE,
  tableRecord,
} from "@aa/store";
import { type ChunkDraft, chunkSegments } from "#src/chunk.ts";
import { type EvidenceParser, failureOf, type MediaTypeClaim, NO_CLAIM } from "#src/parser.ts";
import {
  copyStream,
  hashStream,
  type Original,
  openOriginal,
  readWhole,
  sourceOf,
} from "#src/source.ts";
import type { FoundFile } from "#src/walk.ts";

/** What one run of ingest shares across its files. */
export interface IngestContext {
  readonly store: EngagementStore;
  readonly log: AuditLog;
  readonly parse: EvidenceParser;
  readonly claim: MediaTypeClaim;
  readonly clock: ClockPort;
  readonly label: Classification;
  readonly suppliedBy: string | undefined;
  /** `knownKey` of every stored file, this run's included. */
  readonly known: Set<string>;
  /** How many runs left each file (by `knownKey`) for the next, this run's included. */
  readonly attempts: Map<string, number>;
  /** Ctrl-C: a parse that fails once it is set was cut short, so its file is left for next time. */
  readonly signal: AbortSignal | undefined;
  /** Whether a file is checked exactly to be the one at its found path (folders.ts). */
  readonly exact: boolean;
}

/**
 * What became of one file. `stopped`: the run was stopped while the file was being parsed, so it
 * was not recorded and the run ends; the next run takes it.
 */
export type FileOutcome =
  | { readonly kind: "unchanged" }
  | { readonly kind: "stopped" }
  | { readonly kind: "not_stored"; readonly reason: IngestFailure }
  | {
      readonly kind: "stored";
      readonly status: ParseStatus;
      readonly failure: ParseFailure | undefined;
      readonly chunks: number;
      readonly sizeBytes: number;
    };

/** A stored file is the same file when both its path and its SHA-256 are. */
export const knownKey = (file: Pick<EvidenceFile, "originalPath" | "sha256">): string =>
  `${file.sha256}:${file.originalPath}`;

/**
 * An original that was read, hashed, copied and parsed, but not yet audited or committed. `parsed`
 * is undefined when the run was stopped after the copy, so no parse was started.
 */
export interface Taken {
  readonly kind: "taken";
  readonly blobId: BlobId;
  readonly originalPath: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly declared: MediaType;
  readonly parsed: Result<ParseOutput> | undefined;
}

const UNCHANGED: FileOutcome = { kind: "unchanged" };
const STOPPED: FileOutcome = { kind: "stopped" };
const notStored = (reason: IngestFailure): FileOutcome => ({ kind: "not_stored", reason });
/** Whether the run has been stopped (Ctrl-C), read afresh after each wait. */
const stopping = (ctx: IngestContext) => ctx.signal?.aborted === true;

/**
 * Removes a copy that no row will name, and records `evidence.discarded` for it as the next run's
 * sweep would; an Err (the copy or the log) stops the run.
 */
export async function discardCopy(ctx: IngestContext, blobId: BlobId): Promise<Result<void>> {
  const removed = await ctx.store.removeEvidence(blobId);
  if (!removed.ok) return removed;
  const audited = await ctx.log.append("system", {
    action: "evidence.discarded",
    payload: { blobId },
  });
  return audited.ok ? ok(undefined) : audited;
}

/**
 * Records that this run left the file `key` for the next one (`MAX_INGEST_ATTEMPTS`); an Err (the
 * store) stops the run.
 */
async function recordAttempt(
  ctx: IngestContext,
  file: Pick<EvidenceFile, "originalPath" | "sha256">,
  parseFailure: ParseFailure,
): Promise<Result<void>> {
  const attempt = { id: IngestAttemptId.generate(), ...file, parseFailure };
  const inserted = await ctx.store.insertAll([tableRecord(INGEST_ATTEMPTS_TABLE, attempt)]);
  if (!inserted.ok) return inserted;
  const key = knownKey(file);
  ctx.attempts.set(key, (ctx.attempts.get(key) ?? 0) + 1);
  return ok(undefined);
}

/**
 * A file small enough to parse: read once, hashed, copied, then parsed from the same bytes. Not
 * parsed if the run was stopped during the read or the copy. Writes the copy only: what becomes of
 * it is settled in file order (`settle`).
 */
async function takeWhole(
  ctx: IngestContext,
  file: FoundFile,
  original: Original,
): Promise<Result<Taken | FileOutcome>> {
  const read = await readWhole(original, ctx.parse.maxInputBytes);
  if (!read.ok) return ok(notStored(read.error));
  const { bytes, sha256 } = read.value;
  if (ctx.known.has(knownKey({ originalPath: file.storedPath, sha256 }))) return ok(UNCHANGED);
  const blobId = BlobId.generate();
  const written = await ctx.store.writeEvidence(blobId, sourceOf(bytes));
  if (!written.ok) return written;
  const declared = ctx.claim(file.storedPath) ?? NO_CLAIM;
  // Stopped during the read or the copy: no parse is started only to be thrown away.
  const parsed = stopping(ctx) ? undefined : await ctx.parse({ mediaType: declared, bytes });
  const originalPath = file.storedPath;
  return ok({
    kind: "taken",
    blobId,
    originalPath,
    sha256,
    sizeBytes: bytes.byteLength,
    declared,
    parsed,
  });
}

/**
 * A file over the parse limit (BUILD-SPEC, Parser isolation: 200 MB): hashed and copied as a
 * stream, never held whole, and recorded as failed with `input_too_large`, as the sandbox
 * would refuse it.
 */
async function takeStreamed(
  ctx: IngestContext,
  file: FoundFile,
  original: Original,
): Promise<Result<Taken | FileOutcome>> {
  const hashed = await hashStream(original);
  if (!hashed.ok) return ok(notStored(hashed.error));
  const sha256 = hashed.value;
  if (ctx.known.has(knownKey({ originalPath: file.storedPath, sha256 }))) return ok(UNCHANGED);
  const blobId = BlobId.generate();
  const copied = await copyStream(ctx.store, blobId, original, sha256);
  if (copied.kind === "store_failed") return err(copied.error);
  if (copied.kind === "source_failed") return ok(notStored(copied.reason));
  const declared = ctx.claim(file.storedPath) ?? NO_CLAIM;
  const parsed = err(SANDBOX_ERRORS.input_too_large);
  const originalPath = file.storedPath;
  return ok({
    kind: "taken",
    blobId,
    originalPath,
    sha256,
    sizeBytes: copied.sizeBytes,
    declared,
    parsed,
  });
}

/** The parse result as stored: status, why it failed, media type, inventory and chunks. */
function parsedParts(taken: Taken & { parsed: Result<ParseOutput> }) {
  if (!taken.parsed.ok) {
    const failure = failureOf(taken.parsed.error);
    const mediaType = taken.declared;
    return { status: "failed" as const, failure, mediaType, entries: undefined, drafts: [] };
  }
  const output = taken.parsed.value;
  const drafts: ChunkDraft[] = chunkSegments(output.segments);
  for (const entry of output.entries ?? [])
    drafts.push(...chunkSegments(entry.segments, entry.path));
  return {
    status: output.status === "needs_ocr" ? ("needs_ocr" as const) : ("parsed" as const),
    failure: undefined,
    mediaType: output.mediaType,
    entries: output.entries?.map(({ segments: _segments, ...entry }) => entry),
    drafts,
  };
}

/**
 * Audits, then commits, one taken file. The audit entry comes first so that a stored file is
 * never left unaudited: if the commit then fails, or the process ends before it, the copy is
 * removed (now, or by the next run's sweep) and `evidence.discarded` recorded for it.
 */
async function record(
  ctx: IngestContext,
  taken: Taken & { parsed: Result<ParseOutput> },
): Promise<Result<FileOutcome>> {
  const { status, failure, mediaType, entries, drafts } = parsedParts(taken);
  const evidence: EvidenceFile = {
    id: EvidenceFileId.generate(),
    blobId: taken.blobId,
    sha256: taken.sha256,
    originalPath: taken.originalPath,
    mediaType,
    sizeBytes: taken.sizeBytes,
    ingestedAt: ctx.clock.now().toString(),
    parseStatus: status,
    label: ctx.label,
    ...(ctx.suppliedBy === undefined ? {} : { suppliedBy: ctx.suppliedBy }),
    ...(failure === undefined ? {} : { parseFailure: failure }),
    ...(entries === undefined ? {} : { entries }),
  };
  const chunks = drafts.map((draft) => ({ id: ChunkId.generate(), fileId: evidence.id, ...draft }));
  const { ingestedAt: _ingestedAt, entries: _entries, ...fields } = evidence;
  const payload = { ...fields, chunks: chunks.length, entries: entries?.length ?? 0 };
  const audited = await ctx.log.append("assessor", { action: "evidence.ingested", payload });
  if (!audited.ok) {
    await ctx.store.removeEvidence(taken.blobId);
    return audited;
  }
  const committed = await ctx.store.insertAll([
    tableRecord(EVIDENCE_FILES_TABLE, evidence),
    ...chunks.map((chunk) => tableRecord(CHUNKS_TABLE, chunk)),
  ]);
  if (!committed.ok) {
    const discarded = await discardCopy(ctx, taken.blobId);
    return discarded.ok ? committed : discarded;
  }
  ctx.known.add(knownKey(evidence));
  return ok({ kind: "stored", status, failure, chunks: chunks.length, sizeBytes: taken.sizeBytes });
}

/**
 * Opens the original once (source.ts) and takes it through that handle: whole if the walk found
 * it small enough to parse, else as a stream. Several files may be taken at once (#270): taking
 * writes only the file's own encrypted copy, never the audit log or a row.
 */
export async function takeFile(
  ctx: IngestContext,
  file: FoundFile,
): Promise<Result<Taken | FileOutcome>> {
  if (stopping(ctx)) return ok(STOPPED);
  const opened = await openOriginal(file, ctx.exact);
  if (!opened.ok) return ok(notStored(opened.error));
  try {
    return file.sizeBytes > ctx.parse.maxInputBytes
      ? await takeStreamed(ctx, file, opened.value)
      : await takeWhole(ctx, file, opened.value);
  } finally {
    await opened.value.handle.close().catch(() => undefined);
  }
}

/**
 * Settles one taken file, in file order, so the audit log and the rows are those of a serial run
 * (#270). A parse that fails because the run was stopped (Ctrl-C kills the parse child), or was
 * not started because it was stopped first, leaves the file for the next run. One that fails for
 * a reason of the machine's (`TRANSIENT_PARSE_FAILURES`) is not the file's verdict either, so its
 * copy is discarded and the file left for the next run, up to `MAX_INGEST_ATTEMPTS` runs: the
 * last of them stores it as failed with that reason. Anything else is audited and committed.
 * An Err stops the whole run.
 */
export async function settle(
  ctx: IngestContext,
  taken: Result<Taken | FileOutcome>,
): Promise<Result<FileOutcome>> {
  if (!taken.ok || taken.value.kind !== "taken") return taken as Result<FileOutcome>;
  const { parsed, blobId, originalPath, sha256 } = taken.value;
  if (parsed === undefined) {
    const discarded = await discardCopy(ctx, blobId);
    return discarded.ok ? ok(STOPPED) : discarded;
  }
  if (!parsed.ok) {
    const failure = failureOf(parsed.error);
    const stopped = stopping(ctx);
    const found = { originalPath, sha256 };
    const retried = (ctx.attempts.get(knownKey(found)) ?? 0) + 1 < MAX_INGEST_ATTEMPTS;
    if (stopped || (TRANSIENT_PARSE_FAILURES.has(failure) && retried)) {
      const discarded = await discardCopy(ctx, blobId);
      if (!discarded.ok) return discarded;
      if (stopped) return ok(STOPPED);
      const recorded = await recordAttempt(ctx, found, failure);
      return recorded.ok ? ok(notStored(failure)) : recorded;
    }
  }
  return record(ctx, { ...taken.value, parsed });
}
