/**
 * @aa/ingest: walks folders, hashes, encrypts copies, calls sandbox, chunks text, writes store
 * (P2-T6). `ingestEvidence` is the whole of `aa ingest` below the command line.
 */
export {
  CHUNK_TOKENS,
  type ChunkDraft,
  chunkSegments,
  countTokens,
  OVERLAP_TOKENS,
} from "#src/chunk.ts";
export {
  type CollectedDocument,
  type CollectedInput,
  type CollectedReport,
  ingestCollected,
  type LeftOut,
} from "#src/collected.ts";
export type { FolderIdentity, WalkHooks } from "#src/folders.ts";
export {
  type CheckedOptions,
  checkIngestOptions,
  type IngestInput,
  type IngestOptions,
  type IngestProgress,
  ingestEvidence,
} from "#src/ingest.ts";
export {
  type EvidenceParser,
  evidenceParser,
  FILE_PEAK_BYTES,
  failureOf,
  INGEST_MEMORY_BYTES,
  INGEST_OUTPUT_BYTES,
  MAX_PARSE_WORKERS,
  type MediaTypeClaim,
  parseWorkersOf,
  sandboxParser,
} from "#src/parser.ts";
export {
  checkEvidencePath,
  type FolderProblem,
  type FoundFile,
  type WalkResult,
  type WalkTesting,
  walkEvidence,
} from "#src/walk.ts";
