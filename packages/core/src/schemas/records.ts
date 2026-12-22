import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { BlobId, ChunkId, EngagementId, EvidenceFileId, IngestAttemptId } from "#src/ids.ts";
import {
  EntryPath,
  EvidenceEntry,
  LINES_IN_ORDER,
  MediaType,
  ParseFailure,
  SegmentFields,
} from "#src/parse.ts";
import { PARSE_LIMITS } from "#src/parse-limits.ts";
import { Classification, IsmVersion } from "#src/schemas/ism.ts";

/**
 * Records the engagement store keeps (BUILD-SPEC Appendix A). The store encrypts every field not
 * marked `plaintextAtRest` (at-rest.ts). Fields in clear are only ids, our own timestamps and
 * states we set, and the engagement metadata the spec lists as plaintext on disk.
 */

/** An instant as UTC ISO 8601 text, as `Temporal.Instant#toString()` writes it. */
export const IsoInstant = z.iso.datetime();
export type IsoInstant = z.infer<typeof IsoInstant>;

/** A calendar date, `YYYY-MM-DD`. */
export const PlainDate = z.iso.date();
export type PlainDate = z.infer<typeof PlainDate>;

/** The UTC calendar date of an instant. */
export const utcDate = (instant: Temporal.Instant): PlainDate =>
  instant.toZonedDateTimeISO("UTC").toPlainDate().toString();

/** A SHA-256 digest as 64 lowercase hex characters. */
export const Sha256Hex = z.string().regex(/^[0-9a-f]{64}$/, "must be a lowercase SHA-256 digest");

/**
 * The engagement's own row. Its name is the client's, so it is encrypted. The model endpoint and
 * the wrapped keys are configuration and live in `engagement.toml`, not here.
 */
export const Engagement = z.strictObject({
  id: plaintextAtRest(EngagementId),
  name: z.string().min(1).max(200),
  classification: plaintextAtRest(Classification),
  ismVersion: plaintextAtRest(IsmVersion),
  createdAt: plaintextAtRest(IsoInstant),
});
export type Engagement = z.infer<typeof Engagement>;

/** A count or size: a whole number, zero or more. */
export const Count = z.int().nonnegative();

/** Where an evidence file is in ingest (`needs_ocr`: an image with no OCR pack installed). */
export const ParseStatus = z.enum(["pending", "parsed", "failed", "needs_ocr"]);
export type ParseStatus = z.infer<typeof ParseStatus>;

/**
 * Controls that could change how a line shows when the text is shown: C0 and C1 controls (ESC
 * starts terminal sequences), line and paragraph separators, and the bidi embeddings, overrides,
 * isolates and marks. Other format characters (the zero-width joiners some scripts need) stay.
 */
const LINE_CONTROLS = /[\p{Cc}\p{Zl}\p{Zp}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

/** One line of text as a person typed it, trimmed, with no controls, as it will be shown. */
export const oneLineText = (maxLength: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxLength)
    .refine((text) => !LINE_CONTROLS.test(text), "must hold no control characters");

/** Who supplied evidence, as the assessor typed it (FR-12): the client's words, so encrypted. */
export const SuppliedBy = oneLineText(200);

/**
 * One ingested evidence file. Its encrypted copy is `evidence/<blobId>.enc`; the blob id is random,
 * never the hash. Hash, path, media type and size come from the client's file, so all are encrypted.
 * `label` is the file's classification and `suppliedBy` who handed it over (FR-12). `parseFailure`
 * says why a `failed` file has no text, and is given only then. `entries` lists the files inside
 * an archive or email (their text is in the file's chunks), given only for such a file.
 */
const EvidenceFileFields = z.strictObject({
  id: plaintextAtRest(EvidenceFileId),
  blobId: plaintextAtRest(BlobId),
  sha256: Sha256Hex,
  originalPath: z.string().min(1),
  mediaType: MediaType,
  sizeBytes: Count,
  ingestedAt: plaintextAtRest(IsoInstant),
  parseStatus: plaintextAtRest(ParseStatus),
  label: Classification,
  suppliedBy: SuppliedBy.optional(),
  parseFailure: ParseFailure.optional(),
  entries: z.array(EvidenceEntry).max(PARSE_LIMITS.maxEntries).optional(),
});

/** The field schemas of `EvidenceFile`, for a schema that records some of them (audit). */
export const EVIDENCE_FILE_FIELDS = EvidenceFileFields.shape;

export const EvidenceFile = EvidenceFileFields.refine(
  (file) => (file.parseFailure !== undefined) === (file.parseStatus === "failed"),
  "a failed file says why, and only a failed file",
);
export type EvidenceFile = z.infer<typeof EvidenceFile>;

/**
 * How many runs of `aa ingest` take a file whose parse fails for a reason of the machine's
 * (`TRANSIENT_PARSE_FAILURES`) before it is stored as failed with that reason: the runs before
 * leave it `not_stored`, for the next run, and record an `IngestAttempt`. A file that hits a time
 * or memory limit on every run (such as a decompression bomb under the ratio) is thus settled,
 * rather than parsed again up to the limit by every run.
 */
export const MAX_INGEST_ATTEMPTS = 3;

/**
 * One run that took an evidence file and did not store it because its parse failed for a reason
 * of the machine's. Counted by path and SHA-256 (a changed file starts again); the client's path
 * and hash, and the failure, are encrypted.
 */
export const IngestAttempt = z.strictObject({
  id: plaintextAtRest(IngestAttemptId),
  originalPath: EVIDENCE_FILE_FIELDS.originalPath,
  sha256: EVIDENCE_FILE_FIELDS.sha256,
  parseFailure: ParseFailure,
});
export type IngestAttempt = z.infer<typeof IngestAttempt>;

/**
 * One searchable piece of an evidence file: parsed text plus its ids and token count. `entryPath`
 * names the file inside an archive or email the text came from (`ParsedEntry.path`); absent for
 * text of the evidence file itself.
 */
export const Chunk = z
  .strictObject({
    id: plaintextAtRest(ChunkId),
    fileId: plaintextAtRest(EvidenceFileId),
    entryPath: EntryPath.optional(),
    ...SegmentFields,
    tokens: z.int().nonnegative(),
  })
  .refine(...LINES_IN_ORDER);
export type Chunk = z.infer<typeof Chunk>;

/** The longest context header a chunk keeps (#272). */
export const MAX_CHUNK_CONTEXT_CHARS = 600;

/**
 * What a chunk keeps beside its text, in a table of its own (#271, #272), so the text that quotes
 * are verified against is never touched: the one-line context header code built for it (file,
 * document title, heading path, sheet and header row, or an email's subject, sender, date and
 * thread), which search and embeddings read with the text but no quote is checked against; and
 * whether the chunk is text an email quotes from an earlier message, which search ranks below
 * the message's own. A chunk with neither has no row; one ingested before v0.5.0 never has one.
 */
export const ChunkContext = z.strictObject({
  id: plaintextAtRest(ChunkId),
  context: z.string().max(MAX_CHUNK_CONTEXT_CHARS),
  quoted: z.boolean(),
});
export type ChunkContext = z.infer<typeof ChunkContext>;
