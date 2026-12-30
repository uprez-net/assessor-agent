import {
  BlobId,
  type IngestFailure,
  type IngestReport,
  maskSecrets,
  ok,
  type ParseOutput,
  REDACTED,
  type Result,
} from "@aa/core";
import { isRecoveryCode, sha256Of } from "@aa/crypto";
import { type IngestRun, ingestBatch } from "#src/ingest.ts";
import {
  type FileOutcome,
  type IngestContext,
  knownKey,
  notStored,
  STOPPED,
  stopping,
  type Taken,
  UNCHANGED,
} from "#src/ingest-file.ts";
import { failureOf, NO_CLAIM } from "#src/parser.ts";
import { sourceOf } from "#src/source.ts";
import { NONE_SKIPPED } from "#src/walk.ts";

/** Why one document of a collection is not stored, when the rest still can be. */
export interface LeftOut {
  readonly leftOut: IngestFailure;
}

/** A document a connector collects (Amendment A8): fetched when its turn comes, into memory only. */
export interface CollectedDocument {
  /** The path the store keeps: where it came from, then its path there. */
  readonly path: string;
  /** Its bytes, or why this one is left out; an Err ends the run, and what is done is kept. */
  readonly read: () => Promise<Result<Uint8Array | LeftOut>>;
}

export interface CollectedInput extends IngestRun {
  readonly documents: readonly CollectedDocument[];
}

export interface CollectedReport {
  readonly report: IngestReport;
  /** Values that looked like secrets and were masked before the document was stored. */
  readonly masked: number;
}

const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** `bytes` as text when they are plain UTF-8 text, else null: only text can be masked in place. */
function textOf(bytes: Uint8Array): string | null {
  try {
    const text = strictUtf8.decode(bytes);
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

const mask = (text: string) => maskSecrets(text, isRecoveryCode);
const marksIn = (text: string) => text.split(REDACTED).length - 1;

/** True when any text the parser found, archive entries included, holds what looks like a secret. */
const holdsSecret = ({ segments, entries = [] }: ParseOutput): boolean =>
  [segments, ...entries.map((entry) => entry.segments)].some((found) => {
    const text = found.map((segment) => segment.text).join("\n");
    return mask(text) !== text;
  });

/** True when the parser gave some text and read every file inside, so all of it can be checked. */
const wasRead = ({ status, segments, entries = [] }: ParseOutput): boolean =>
  status === undefined &&
  entries.every((entry) => entry.status === "parsed") &&
  [segments, ...entries.map((entry) => entry.segments)].some((found) => found.length > 0);

/**
 * One collected document: fetched, then masked if it is text. One that is not text is parsed
 * first, and left out if its text holds a secret or could not all be read, since it could not be
 * masked without rewriting it. Only then is the encrypted copy written, so no secret found is ever stored.
 */
async function takeCollected(
  ctx: IngestContext,
  document: CollectedDocument,
  onMasked: (count: number) => void,
): Promise<Result<Taken | FileOutcome>> {
  if (stopping(ctx)) return ok(STOPPED);
  const read = await document.read();
  if (!read.ok) return ok(STOPPED);
  if ("leftOut" in read.value) return ok(notStored(read.value.leftOut));
  if (read.value.byteLength > ctx.parse.maxInputBytes) return ok(notStored("input_too_large"));
  const text = textOf(read.value);
  const masked = text === null ? null : mask(text);
  const bytes = masked === text ? read.value : new TextEncoder().encode(masked ?? "");
  const originalPath = document.path;
  const sha256 = sha256Of(bytes).toHex();
  if (ctx.known.has(knownKey({ originalPath, sha256 }))) return ok(UNCHANGED);
  const declared = ctx.claim(originalPath) ?? NO_CLAIM;
  const parsed = stopping(ctx) ? undefined : await ctx.parse({ mediaType: declared, bytes });
  if (parsed === undefined) return ok(STOPPED);
  if (text === null) {
    if (!parsed.ok) return ok(stopping(ctx) ? STOPPED : notStored(failureOf(parsed.error)));
    if (!wasRead(parsed.value)) return ok(notStored("not_checked"));
    if (holdsSecret(parsed.value)) return ok(notStored("holds_secret"));
  }
  const blobId = BlobId.generate();
  const written = await ctx.store.writeEvidence(blobId, sourceOf(bytes));
  if (!written.ok) return written;
  if (text !== null && masked !== null) onMasked(marksIn(masked) - marksIn(text));
  const sizeBytes = bytes.byteLength;
  return ok({ kind: "taken", blobId, originalPath, sha256, sizeBytes, declared, parsed });
}

/**
 * Takes documents a connector collects through the same ingest as `ingestEvidence`: hashed, sealed,
 * parsed in the sandbox, chunked and audited, one at a time and in order. Nothing is written to
 * disk but the encrypted copy. The hash is of what is stored, after masking.
 */
export async function ingestCollected(input: CollectedInput): Promise<Result<CollectedReport>> {
  let masked = 0;
  const report = await ingestBatch<CollectedDocument>(input, async () =>
    ok({
      files: input.documents,
      pathOf: (document) => document.path,
      take: (ctx, document) =>
        takeCollected(ctx, document, (count) => {
          masked += count;
        }),
      skipped: NONE_SKIPPED,
      folderProblems: [],
      exact: false,
    }),
  );
  return report.ok ? ok({ report: report.value, masked }) : report;
}
