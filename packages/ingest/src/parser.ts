import { availableParallelism } from "node:os";
import {
  type AaError,
  MB,
  type MediaType,
  MiB,
  type ParseFailure,
  type ParseOutput,
  type Result,
} from "@aa/core";
import {
  DEFAULT_SANDBOX_LIMITS,
  type ParseJob,
  parseInSandbox,
  type SandboxOptions,
  sandboxFailureOf,
} from "@aa/sandbox";

/** Parses one file's bytes; in the product always `sandboxParser` (BUILD-SPEC, Parser isolation). */
export interface EvidenceParser {
  (job: ParseJob): Promise<Result<ParseOutput>>;
  /**
   * The largest file it takes, in bytes. Ingest never sends it a larger one: a larger file is
   * copied and hashed as a stream and recorded as failed with `input_too_large`.
   */
  readonly maxInputBytes: number;
}

/** `parse` as an `EvidenceParser` that takes files of up to `maxInputBytes`. */
export const evidenceParser = (
  parse: (job: ParseJob) => Promise<Result<ParseOutput>>,
  maxInputBytes: number,
): EvidenceParser => Object.assign(parse, { maxInputBytes });

/** The media type a file name claims, or undefined (in the product, `mediaTypeForName`). */
export type MediaTypeClaim = (name: string) => MediaType | undefined;

/** What a file with no claim is sent as: no claim at all, so its bytes alone decide. */
export const NO_CLAIM: MediaType = "application/octet-stream";

/**
 * The most text one file may send back from the parse child. The sandbox's own cap is 256 MiB,
 * but the parent holds a reply several times over while it decodes, checks, chunks and seals it
 * (about 4 MB of memory for each MB of text, measured), on top of the 130 MB an unlock leaves
 * behind (Argon2id), so 32 MiB keeps one file's peak near 350 MB with its parse child, inside
 * ingest's 600 MB budget (principle P6; #86, #89). A file with more text fails with
 * `output_limit` and is recorded as failed; its encrypted copy is kept.
 */
export const INGEST_OUTPUT_BYTES = 32 * MiB;

/** Ingest's memory budget with its parse children (principle P6). */
export const INGEST_MEMORY_BYTES = 600 * MB;
/** One file's peak with its parse child, as measured for `INGEST_OUTPUT_BYTES` above. */
export const FILE_PEAK_BYTES = 350 * MB;
/** The most files read and parsed at once (#270). */
export const MAX_PARSE_WORKERS = 8;

/**
 * How many files ingest reads and parses at once (#270): `n` when given, else as many as the
 * memory budget holds; never more than the machine's CPUs or `MAX_PARSE_WORKERS`, never fewer
 * than one. At today's figures the budget holds one file, so parsing in parallel is asked for with
 * `--parse-workers`, each worker past the first adding up to `FILE_PEAK_BYTES` (decision 0011).
 */
export function parseWorkersOf(n: number | undefined, cpus = availableParallelism()): number {
  const fits = Math.floor(INGEST_MEMORY_BYTES / FILE_PEAK_BYTES);
  const wanted = n !== undefined && Number.isSafeInteger(n) ? n : fits;
  return Math.max(1, Math.min(wanted, cpus, MAX_PARSE_WORKERS));
}

/**
 * The parser ingest uses: each file in its own sandbox child, with ingest's output cap. Its input
 * limit is the sandbox's own, so ingest streams exactly the files the sandbox would refuse.
 */
export function sandboxParser(options: SandboxOptions): EvidenceParser {
  const limits = {
    ...DEFAULT_SANDBOX_LIMITS,
    maxOutputBytes: INGEST_OUTPUT_BYTES,
    ...options.limits,
  };
  return evidenceParser((job) => parseInSandbox(job, { ...options, limits }), limits.maxInputBytes);
}

/** The closed reason for a failed parse; an error the sandbox does not name is `unexpected`. */
export const failureOf = (error: AaError): ParseFailure => sandboxFailureOf(error) ?? "unexpected";
