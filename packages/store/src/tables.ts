import {
  AuditEntry,
  aaError,
  Chunk,
  ChunkContext,
  ControlDetails,
  Decision,
  Engagement,
  EvidenceFile,
  IngestAttempt,
  MemoryItem,
  MemoryVector,
  Proposal,
  type RecordSchema,
  Rfi,
  RuleSettings,
  ScopeMark,
} from "@aa/core";
import { defineTable, type TableCodec } from "#src/codec.ts";

/**
 * Every media type seals to one size: the longest `MediaType` allows is 191 characters, 193 bytes
 * of JSON, so a 256-byte class holds them all and the stored size tells nothing about the type.
 */
const MEDIA_TYPE_PAD_FLOOR = 256;

/** The tables of the schema (migrations.ts), each storing one core record schema. */
export const ENGAGEMENT_TABLE = defineTable("engagement", 1, Engagement);
export const EVIDENCE_FILES_TABLE = defineTable("evidence_files", 1, EvidenceFile, {
  padFloor: { mediaType: MEDIA_TYPE_PAD_FLOOR },
});
export const CHUNKS_TABLE = defineTable("chunks", 1, Chunk);

/** Schema version 2: the audit log. Only its id, sequence number and chain link are in clear. */
export const AUDIT_TABLE = defineTable("audit_log", 1, AuditEntry);

/** Schema version 4: runs of ingest that left a file for the next run (`MAX_INGEST_ATTEMPTS`). */
export const INGEST_ATTEMPTS_TABLE = defineTable("ingest_attempts", 1, IngestAttempt);

/** Schema version 7: engagement memory (P3-T3). Only the item id is in clear. */
export const MEMORY_ITEMS_TABLE = defineTable("memory_items", 1, MemoryItem);
/** Schema version 7: each memory item's embedding, sealed like the item, gone with it. */
export const MEMORY_VECTORS_TABLE = defineTable("memory_vectors", 1, MemoryVector);
/** Schema version 8: the rule settings (one row) and the RFI log (P3-T5); only ids in clear. */
export const RULE_SETTINGS_TABLE = defineTable("rule_settings", 1, RuleSettings);
export const RFIS_TABLE = defineTable("rfis", 1, Rfi);
/** Schema version 9: the assessor's scope marks on the pinned ISM release (FR-4). */
export const SCOPE_MARKS_TABLE = defineTable("scope_marks", 1, ScopeMark);
/** Schema version 10: the agent loop's proposals (P5-T3). Only the id is in clear. */
export const PROPOSALS_TABLE = defineTable("proposals", 1, Proposal);
/** Schema version 11: assessors' decisions (P5-T5), only added. Only the id is in clear. */
export const DECISIONS_TABLE = defineTable("decisions", 1, Decision);
/** Schema version 12: assessors' control details (#172, #173), only added. Only the id is in clear. */
export const CONTROL_DETAILS_TABLE = defineTable("control_details", 1, ControlDetails);
/** Schema version 13: a chunk's context header and quoted flag (#271, #272), gone with it. */
export const CHUNK_CONTEXTS_TABLE = defineTable("chunk_contexts", 1, ChunkContext);

export const TABLES = [
  ENGAGEMENT_TABLE,
  EVIDENCE_FILES_TABLE,
  CHUNKS_TABLE,
  AUDIT_TABLE,
  INGEST_ATTEMPTS_TABLE,
  MEMORY_ITEMS_TABLE,
  MEMORY_VECTORS_TABLE,
  RULE_SETTINGS_TABLE,
  RFIS_TABLE,
  SCOPE_MARKS_TABLE,
  PROPOSALS_TABLE,
  DECISIONS_TABLE,
  CONTROL_DETAILS_TABLE,
  CHUNK_CONTEXTS_TABLE,
] as const;

export const NOT_OUR_TABLE = aaError(
  "INTERNAL_UNEXPECTED",
  "The table is not one of the store's own",
);

const OWN_TABLES: ReadonlySet<TableCodec<RecordSchema>> = new Set(TABLES);

/**
 * True only for the table objects above. A codec of the same shape built by hand is refused, so
 * no package can write or read a table, the audit log included, without the object its entry
 * point gives out (`@aa/store/audit` for the audit log).
 */
export const isOwnTable = (table: TableCodec<RecordSchema>): boolean => OWN_TABLES.has(table);
