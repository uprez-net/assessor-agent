import type { Migration } from "#src/migrate.ts";

/** The columns `evidence_files` has had since version 1. */
const EVIDENCE_FILE_COLUMNS = `id TEXT PRIMARY KEY,
        blob_id TEXT NOT NULL UNIQUE,
        sha256 BLOB NOT NULL,
        original_path BLOB NOT NULL,
        media_type BLOB NOT NULL,
        size_bytes BLOB NOT NULL,
        ingested_at TEXT NOT NULL,
        parse_status TEXT NOT NULL`;

/** `chunks`, with `extra` (version 3's `entry_path`) after its file id. */
const chunksTable = (extra = "") => `CREATE TABLE chunks (
        id TEXT PRIMARY KEY,
        file_id TEXT NOT NULL REFERENCES evidence_files (id) ON DELETE CASCADE,${extra}
        text BLOB NOT NULL,
        page BLOB NOT NULL,
        line_start BLOB NOT NULL,
        line_end BLOB NOT NULL,
        cell_range BLOB NOT NULL,
        tokens BLOB NOT NULL
      ) STRICT`;

/**
 * Fails the migration step it is in when `evidence_files` or `chunks` holds a row: the count goes
 * into a temporary table whose CHECK takes only zero.
 */
const EMPTY_GUARD = [
  "CREATE TEMP TABLE migration_guard (rows INTEGER NOT NULL CHECK (rows = 0))",
  `INSERT INTO temp.migration_guard
    SELECT (SELECT count(*) FROM evidence_files) + (SELECT count(*) FROM chunks)`,
  "DROP TABLE temp.migration_guard",
];

/**
 * The engagement database's schema history. Never edit a released migration: add the next one.
 * Encrypted columns are `BLOB NOT NULL`: even an absent value is sealed, padded to the same size
 * class as a short present value (cell.ts), so absence does not show in the stored length.
 * Plaintext columns are ids, our timestamps and our states (see `plaintextAtRest` in core); every
 * encrypted cell seals a binding of them, so they cannot be changed on disk unnoticed. The
 * table codecs (tables.ts) derive the same columns from the core schemas, and a test checks that
 * the two agree.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    up: [
      `CREATE TABLE engagement (
        id TEXT PRIMARY KEY,
        name BLOB NOT NULL,
        classification TEXT NOT NULL,
        ism_version TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE evidence_files (
        ${EVIDENCE_FILE_COLUMNS}
      ) STRICT`,
      chunksTable(),
      "CREATE INDEX chunks_by_file ON chunks (file_id)",
    ],
    down: ["DROP TABLE chunks", "DROP TABLE evidence_files", "DROP TABLE engagement"],
  },
  {
    version: 2,
    // The audit log (P1-T5). Append-only: the triggers refuse every update and delete, so no
    // code path can rewrite history by mistake. Someone who edits the file can drop them; the
    // signed hash chain (`@aa/audit`) is what detects that. Only the id, the sequence number and
    // the chain link are in clear, so the chain can be checked with no key; when, who and what
    // are sealed with the payload (issue #101).
    up: [
      `CREATE TABLE audit_log (
        id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL UNIQUE CHECK (seq >= 0),
        prev_hash TEXT NOT NULL,
        at BLOB NOT NULL,
        actor BLOB NOT NULL,
        action BLOB NOT NULL,
        payload BLOB NOT NULL
      ) STRICT`,
      `CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
        BEGIN SELECT RAISE(ABORT, 'the audit log is append-only'); END`,
      `CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
        BEGIN SELECT RAISE(ABORT, 'the audit log is append-only'); END`,
    ],
    down: ["DROP TABLE audit_log"],
  },
  {
    version: 3,
    // Ingest (P2-T6): each evidence file's label, supplier, parse failure and inventory of the
    // files inside it, and the inner file each chunk came from. Every encrypted cell seals a
    // binding of its row's clear columns, so a sealed column cannot be added to rows that exist;
    // the two tables are rebuilt instead, and only while they are empty (ingest is their first
    // writer): the guard row fails its CHECK, and the whole step rolls back, if either holds a row.
    up: [
      ...EMPTY_GUARD,
      "DROP TABLE chunks",
      "DROP TABLE evidence_files",
      `CREATE TABLE evidence_files (
        ${EVIDENCE_FILE_COLUMNS},
        label BLOB NOT NULL,
        supplied_by BLOB NOT NULL,
        parse_failure BLOB NOT NULL,
        entries BLOB NOT NULL
      ) STRICT`,
      chunksTable("\n        entry_path BLOB NOT NULL,"),
      "CREATE INDEX chunks_by_file ON chunks (file_id)",
    ],
    down: [
      ...EMPTY_GUARD,
      "DROP TABLE chunks",
      "DROP TABLE evidence_files",
      `CREATE TABLE evidence_files (
        ${EVIDENCE_FILE_COLUMNS}
      ) STRICT`,
      chunksTable(),
      "CREATE INDEX chunks_by_file ON chunks (file_id)",
    ],
  },
  {
    version: 4,
    // Ingest's retry cap (P2-T6): each run that left a file for the next because its parse
    // failed for a reason of the machine's. A new table, so no row that exists is touched.
    up: [
      `CREATE TABLE ingest_attempts (
        id TEXT PRIMARY KEY,
        original_path BLOB NOT NULL,
        sha256 BLOB NOT NULL,
        parse_failure BLOB NOT NULL
      ) STRICT`,
    ],
    down: ["DROP TABLE ingest_attempts"],
  },
  {
    version: 5,
    // The keyword index (P3-T1): HMAC-blinded tokens only, never a word of the text. Each indexed
    // chunk has a `search_docs` row (its token count, the document length bm25 needs) that goes
    // with its chunk. The tokens are in `search_postings` (per token and chunk, how often), or in
    // the FTS5 table that search-backend.ts makes at open when SQLite has FTS5. Neither keeps
    // where in the chunk a token was, so the stored index is a bag of blinded words per chunk:
    // the spec's accepted leakage (how often a token appears, and document lengths).
    up: [
      `CREATE TABLE search_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE search_docs (
        doc INTEGER PRIMARY KEY,
        chunk_id TEXT NOT NULL UNIQUE REFERENCES chunks (id) ON DELETE CASCADE,
        length INTEGER NOT NULL CHECK (length >= 0)
      ) STRICT`,
      `CREATE TABLE search_postings (
        token TEXT NOT NULL,
        doc INTEGER NOT NULL REFERENCES search_docs (doc) ON DELETE CASCADE,
        tf INTEGER NOT NULL CHECK (tf > 0),
        PRIMARY KEY (token, doc)
      ) STRICT, WITHOUT ROWID`,
      "CREATE INDEX search_postings_by_doc ON search_postings (doc)",
    ],
    down: [
      "DROP TABLE IF EXISTS search_fts",
      "DROP TABLE search_postings",
      "DROP TABLE search_docs",
      "DROP TABLE search_meta",
    ],
  },
  {
    version: 6,
    // The vector index (P3-T2). `vector_shards` holds shards of up to 4,096 int8 vectors and their
    // sign codes, each part sealed by `@aa/crypto` under the vector key (HKDF(DK, `index/vectors`))
    // and bound to its shard number. `vector_entries` says which chunk each slot of a shard holds
    // (ids only, as `chunks` itself keeps them in clear); deleting a chunk deletes its entry, and
    // search skips a slot with none. `vector_meta` keeps the sealed index header.
    up: [
      `CREATE TABLE vector_meta (
        key TEXT PRIMARY KEY,
        value BLOB NOT NULL
      ) STRICT`,
      `CREATE TABLE vector_shards (
        shard INTEGER PRIMARY KEY CHECK (shard >= 0),
        count INTEGER NOT NULL CHECK (count > 0 AND count <= 4096),
        vectors BLOB NOT NULL,
        sign_codes BLOB NOT NULL
      ) STRICT`,
      `CREATE TABLE vector_entries (
        chunk_id TEXT PRIMARY KEY REFERENCES chunks (id) ON DELETE CASCADE,
        shard INTEGER NOT NULL REFERENCES vector_shards (shard) ON DELETE CASCADE,
        slot INTEGER NOT NULL CHECK (slot >= 0 AND slot < 4096),
        UNIQUE (shard, slot)
      ) STRICT`,
    ],
    down: ["DROP TABLE vector_entries", "DROP TABLE vector_shards", "DROP TABLE vector_meta"],
  },
  {
    version: 7,
    // Engagement memory (P3-T3): notes, decisions' reasons, house style and RFI answers. Every
    // column but the id is sealed, times included. Each item's embedding is a row of its own,
    // sealed under its own row key and deleted with its item; it records the item's revision, so
    // an edit leaves a stale vector that the next search embeds again.
    up: [
      `CREATE TABLE memory_items (
        id TEXT PRIMARY KEY,
        kind BLOB NOT NULL,
        text BLOB NOT NULL,
        ism_ids BLOB NOT NULL,
        spans BLOB NOT NULL,
        decision BLOB NOT NULL,
        created_at BLOB NOT NULL,
        updated_at BLOB NOT NULL,
        revision BLOB NOT NULL
      ) STRICT`,
      `CREATE TABLE memory_vectors (
        id TEXT PRIMARY KEY REFERENCES memory_items (id) ON DELETE CASCADE,
        revision BLOB NOT NULL,
        header BLOB NOT NULL,
        vector BLOB NOT NULL
      ) STRICT`,
    ],
    down: ["DROP TABLE memory_vectors", "DROP TABLE memory_items"],
  },
  {
    version: 8,
    // The rule settings and the RFI log (P3-T5). New tables, so no row that exists is touched.
    // Only the ids are in clear: the settings, and every field of a request (its status and
    // dates included), are sealed.
    up: [
      `CREATE TABLE rule_settings (
        id TEXT PRIMARY KEY,
        assessment_date BLOB NOT NULL,
        expected_documents BLOB NOT NULL,
        scope BLOB NOT NULL,
        column_mappings BLOB NOT NULL,
        lint_rules BLOB NOT NULL,
        house_style BLOB NOT NULL,
        interviews BLOB NOT NULL,
        justifications BLOB NOT NULL
      ) STRICT`,
      `CREATE TABLE rfis (
        id TEXT PRIMARY KEY,
        ism_ids BLOB NOT NULL,
        question BLOB NOT NULL,
        status BLOB NOT NULL,
        answer BLOB NOT NULL,
        raised_at BLOB NOT NULL,
        due BLOB NOT NULL,
        closed_at BLOB NOT NULL
      ) STRICT`,
    ],
    down: ["DROP TABLE rfis", "DROP TABLE rule_settings"],
  },
  {
    version: 9,
    // Scope marks (FR-4): a control of the pinned ISM release marked in or out of scope, with
    // the assessor's reason. Only added, never changed; all but the id are sealed.
    up: [
      `CREATE TABLE scope_marks (
        id TEXT PRIMARY KEY,
        ism_id BLOB NOT NULL,
        in_scope BLOB NOT NULL,
        reason BLOB NOT NULL
      ) STRICT`,
    ],
    down: ["DROP TABLE scope_marks"],
  },
  {
    version: 10,
    // The agent loop's records (P5-T3): one proposal per control and run, never an outcome.
    // Only the id is in clear: the control, the model's words, the cited spans, the guards'
    // verdicts and even the status are sealed.
    up: [
      `CREATE TABLE proposals (
        id TEXT PRIMARY KEY,
        ism_id BLOB NOT NULL,
        status BLOB NOT NULL,
        outcome BLOB NOT NULL,
        evidence_quality BLOB NOT NULL,
        rationale BLOB NOT NULL,
        citations BLOB NOT NULL,
        guards BLOB NOT NULL,
        tools BLOB NOT NULL,
        memory_item_ids BLOB NOT NULL,
        model BLOB NOT NULL,
        prompt_version BLOB NOT NULL,
        created_at BLOB NOT NULL
      ) STRICT`,
    ],
    down: ["DROP TABLE proposals"],
  },
  {
    version: 11,
    // Assessors' decisions (P5-T5, FR-30, FR-31): only added, the newest per control counts.
    // Only the id is in clear: the control, the proposal acted on, the action, the outcome, the
    // reason, who decided and when are all sealed.
    up: [
      `CREATE TABLE decisions (
        id TEXT PRIMARY KEY,
        proposal_id BLOB NOT NULL,
        ism_id BLOB NOT NULL,
        action BLOB NOT NULL,
        outcome BLOB NOT NULL,
        rationale BLOB NOT NULL,
        assessor BLOB NOT NULL,
        at BLOB NOT NULL
      ) STRICT`,
    ],
    down: ["DROP TABLE decisions"],
  },
  {
    version: 12,
    // Assessors' control details (#172, #173): implementation, responsibility, assessment
    // methods, and the business-decision rationale or remediation the report's control overview
    // needs. Only added, the newest per control counts; only the id is in clear.
    up: [
      `CREATE TABLE control_details (
        id TEXT PRIMARY KEY,
        ism_id BLOB NOT NULL,
        implementation BLOB NOT NULL,
        responsibility BLOB NOT NULL,
        provider BLOB NOT NULL,
        methods BLOB NOT NULL,
        business_decision BLOB NOT NULL,
        remediation BLOB NOT NULL,
        remediation_due BLOB NOT NULL,
        assessor BLOB NOT NULL,
        at BLOB NOT NULL
      ) STRICT`,
    ],
    down: ["DROP TABLE control_details"],
  },
  {
    version: 13,
    // What a chunk keeps beside its text (#271, #272): its context header and whether it is
    // quoted email text. A table of its own, so chunks ingested before stay as they are and the
    // text quotes are verified against is never touched; gone with its chunk. Only the id is in
    // clear.
    up: [
      `CREATE TABLE chunk_contexts (
        id TEXT PRIMARY KEY REFERENCES chunks (id) ON DELETE CASCADE,
        context BLOB NOT NULL,
        quoted BLOB NOT NULL
      ) STRICT`,
    ],
    down: ["DROP TABLE chunk_contexts"],
  },
];

/** Schema version 5's keyword index tables, which hold no record of a core schema. */
export const SEARCH_INDEX_TABLES = ["search_docs", "search_meta", "search_postings"] as const;

/** Schema version 6's vector index tables, which hold no record of a core schema either. */
export const VECTOR_INDEX_TABLES = ["vector_entries", "vector_meta", "vector_shards"] as const;
