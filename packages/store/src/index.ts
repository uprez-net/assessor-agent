/**
 * @aa/store: the only SQL in the repo; migrations; encrypted row codecs; engagement folder layout.
 * Records are stored through table codecs derived from the core schemas: every field not marked
 * `plaintextAtRest` is sealed with `@aa/crypto`. Evidence and temp files are STREAM-encrypted.
 */
export type { Column, SealedRow, TableCodec } from "#src/codec.ts";
export type { PlaintextSink } from "#src/encrypted-file.ts";
export {
  readDestructionRecord,
  readManifest,
  removeDestructionRecord,
  removeEngagementFolder,
  setAsideManifest,
  shredManifest,
  writeDestructionRecord,
  writeManifest,
} from "#src/engagement-files.ts";
export { listEngagementIds } from "#src/engagement-list.ts";
export type { StoredExport } from "#src/exports.ts";
export {
  isWiderThanPrivate,
  type NarrowedPaths,
  narrowWidePaths,
  probeSqlite,
  type SqliteProbe,
  widePaths,
} from "#src/host-check.ts";
export {
  type InstanceLock,
  instanceLockPath,
  lockEngagementInstance,
} from "#src/instance-lock.ts";
export {
  destructionRecordPath,
  type EngagementPaths,
  engagementPaths,
  FILE_MODE,
  FOLDER_MODE,
} from "#src/layout.ts";
export { MIGRATIONS, SEARCH_INDEX_TABLES, VECTOR_INDEX_TABLES } from "#src/migrations.ts";
export { openSealedReader, type SealedReader } from "#src/sealed-reader.ts";
export {
  type IndexEntry,
  type IndexHit,
  type IndexQuery,
  MAX_QUERY_LIMIT,
  MAX_QUERY_TOKENS,
  type SearchIndexStore,
} from "#src/search-index.ts";
export {
  type EngagementStore,
  MAX_GET_MANY,
  openStore,
  type StoreOptions,
  type TableRecord,
  tableRecord,
} from "#src/store.ts";
// The audit table and the seal writer are under `@aa/store/audit`, for `@aa/audit` only.
export {
  CHUNK_CONTEXTS_TABLE,
  CHUNKS_TABLE,
  CONTROL_DETAILS_TABLE,
  DECISIONS_TABLE,
  ENGAGEMENT_TABLE,
  EVIDENCE_FILES_TABLE,
  INGEST_ATTEMPTS_TABLE,
  MEMORY_ITEMS_TABLE,
  MEMORY_VECTORS_TABLE,
  PROPOSALS_TABLE,
  RFIS_TABLE,
  RULE_SETTINGS_TABLE,
  SCOPE_MARKS_TABLE,
} from "#src/tables.ts";
export type { TempFile } from "#src/temp-file.ts";
export type {
  ShardWrite,
  StoredSignCodes,
  VectorIndexStore,
  VectorLocation,
} from "#src/vector-index.ts";
