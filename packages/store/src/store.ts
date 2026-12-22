import type { Database } from "bun:sqlite";
import { rm } from "node:fs/promises";
import {
  aaError,
  type BlobId,
  type EngagementId,
  type EvidenceFile,
  type ExportName,
  err,
  ok,
  type RecordOf,
  type RecordSchema,
  type Result,
  type SearchBackend,
} from "@aa/core";
import type { EngagementSession } from "@aa/crypto";
import {
  decodedColumns,
  decodeRow,
  encodeRow,
  rowIdOf,
  type SealedRow,
  type TableCodec,
} from "#src/codec.ts";
import { checkpoint, openDatabase } from "#src/database.ts";
import { type PlaintextSink, writeEncryptedFile } from "#src/encrypted-file.ts";
import { readVerifiedEvidence, removeUnreferencedEvidence } from "#src/evidence.ts";
import { readExports, type StoredExport, writeExport } from "#src/exports.ts";
import { ioError } from "#src/io-error.ts";
import { type StoreKeys, storeKeys } from "#src/keys.ts";
import { type EngagementPaths, engagementPaths, ensureFolders, evidencePath } from "#src/layout.ts";
import { migrate } from "#src/migrate.ts";
import { MIGRATIONS } from "#src/migrations.ts";
import { insertSql, run, selectSealedRows, updateSql, visitSealedRows } from "#src/rows.ts";
import { readSealFile, writeSealFile } from "#src/seal-file.ts";
import { prepareSearchIndex } from "#src/search-backend.ts";
import { type SearchIndexStore, searchIndexStore } from "#src/search-index.ts";
import { ENGAGEMENT_TABLE, isOwnTable, NOT_OUR_TABLE } from "#src/tables.ts";
import { clearTempFolder, newTempFile, type TempFile } from "#src/temp-file.ts";
import { type VectorIndexStore, vectorIndexStore } from "#src/vector-index.ts";

/** One record and its table, for `insertAll`; `tableRecord` checks that the two match. */
export interface TableRecord {
  readonly table: TableCodec<RecordSchema>;
  readonly record: RecordOf<RecordSchema>;
}

export const tableRecord = <S extends RecordSchema>(
  table: TableCodec<S>,
  record: RecordOf<S>,
): TableRecord => ({ table, record });

/** One unlocked engagement's folder and database; every sensitive byte goes through `@aa/crypto`. */
export interface EngagementStore {
  readonly engagementId: EngagementId;
  readonly paths: EngagementPaths;
  /** The keyword index of blinded tokens (P3-T1); `@aa/search` fills and queries it. */
  readonly searchIndex: SearchIndexStore;
  /** The vector index of sealed shards (P3-T2); `@aa/vector` fills and queries it. */
  readonly vectorIndex: VectorIndexStore;
  /** Validates, seals and inserts a record; returns the row as stored. */
  insert<S extends RecordSchema>(
    table: TableCodec<S>,
    record: RecordOf<S>,
  ): Promise<Result<SealedRow>>;
  /**
   * Validates and seals a record and writes it over the stored row with its id, in place; false
   * when there is no such row. The audit log refuses it (append-only).
   */
  update<S extends RecordSchema>(
    table: TableCodec<S>,
    record: RecordOf<S>,
  ): Promise<Result<boolean>>;
  /**
   * Validates and seals every record, then inserts them all in one transaction: all are stored
   * or, on any failure, none.
   */
  insertAll(records: readonly TableRecord[]): Promise<Result<void>>;
  /** The record with this id, or null when there is none. */
  get<S extends RecordSchema>(
    table: TableCodec<S>,
    id: string,
  ): Promise<Result<RecordOf<S> | null>>;
  /**
   * The records with these ids, read in one query, decrypted and checked, in the ids' order; an
   * id with no record is left out. For a batch to embed (#269): at most `MAX_GET_MANY` ids.
   */
  getMany<S extends RecordSchema>(
    table: TableCodec<S>,
    ids: readonly string[],
  ): Promise<Result<RecordOf<S>[]>>;
  /**
   * Every record of `table`, decrypted and checked, in id order (creation order). It holds them
   * all in memory: for small tables such as `evidence_files`, not for `chunks`.
   */
  list<S extends RecordSchema>(table: TableCodec<S>): Promise<Result<RecordOf<S>[]>>;
  /**
   * `fields` (and the fields kept in clear) of every record of `table`, in id order, checked as
   * `list` checks them; the encrypted columns of every other field are neither read nor opened,
   * so a table whose rows hold large fields can be read for a few small ones.
   */
  listFields<S extends RecordSchema, K extends keyof RecordOf<S> & string>(
    table: TableCodec<S>,
    fields: readonly K[],
  ): Promise<Result<Pick<RecordOf<S>, K>[]>>;
  /**
   * Every row of `table` as stored, sealed and unauthenticated, ordered by the clear column
   * `orderBy` (rows.ts): only for hashing into the signed audit chain.
   */
  sealedRows<S extends RecordSchema>(table: TableCodec<S>, orderBy: string): Result<SealedRow[]>;
  /**
   * `sealedRows` one row at a time, for a digest of a large table (issue #102); returns how many
   * rows `visit` saw.
   */
  eachSealedRow<S extends RecordSchema>(
    table: TableCodec<S>,
    orderBy: string,
    visit: (row: SealedRow) => void,
  ): Result<number>;
  /** The text of `audit/seal.json`, or null when there is none. (`@aa/store/audit` writes it.) */
  readSeal(): Promise<Result<string | null>>;
  /** True when a row was deleted. */
  remove<S extends RecordSchema>(table: TableCodec<S>, id: string): Result<boolean>;
  /** Encrypts `source` to `evidence/<blob-id>.enc` under HKDF(DK, `file/<blob-id>`). */
  writeEvidence(blobId: BlobId, source: AsyncIterable<Uint8Array>): Promise<Result<void>>;
  /**
   * Decrypts the evidence copy of `file` into `sink`. Ok only when the last chunk verified and the
   * content's SHA-256 is `file.sha256`; a copy of other content is SECURITY_TAMPER_DETECTED.
   */
  readEvidence(
    file: Pick<EvidenceFile, "blobId" | "sha256">,
    sink: PlaintextSink,
  ): Promise<Result<void>>;
  removeEvidence(blobId: BlobId): Promise<Result<void>>;
  /**
   * Removes what an interrupted write left in `evidence/`: `.partial` files and copies that no
   * evidence file row names. Returns the ids of the copies removed, for the caller to audit.
   * Only one process may write an engagement at a time (issue #103): a sweep would remove the
   * copy another process is about to commit.
   */
  sweepEvidence(): Promise<Result<BlobId[]>>;
  /**
   * Encrypts `bytes` as the export `name` into `exports/`, replacing its earlier version
   * (exports.ts). Plaintext never reaches the disk; `aa export --out` writes the clear copy.
   */
  writeExport(name: ExportName, bytes: Uint8Array): Promise<Result<void>>;
  /** The newest export of each name, decrypted, sorted by name. */
  readExports(): Promise<Result<StoredExport[]>>;
  /** A new encrypted temp file (BUILD-SPEC, Architecture, boundary 3). */
  tempFile(): TempFile;
  /** Copies the WAL into the database file and truncates it; INTERNAL_IO if a reader blocks it. */
  checkpoint(): Result<void>;
  /**
   * Drops the cached keys, checkpoints, closes the database and empties `tmp/`. Idempotent once it
   * succeeds; after a failure it can be called again, and redoes only the steps that failed.
   */
  close(): Promise<Result<void>>;
}

const BAD_ID = aaError("USER_INVALID_ARGUMENT", "Row id is invalid");
/** The most ids one `getMany` reads: a batch of chunks to embed, well inside SQLite's limits. */
export const MAX_GET_MANY = 256;
const TOO_MANY_IDS = aaError(
  "USER_INVALID_ARGUMENT",
  `At most ${MAX_GET_MANY} rows are read at once`,
);
const OTHER_ENGAGEMENT = aaError(
  "USER_INVALID_ARGUMENT",
  "The engagement row must be the open engagement's",
);
const FOREIGN_ROW = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The engagement row belongs to another engagement",
);
const removeFailed = ioError("Removing an evidence file failed");

type SealWriter = (text: string) => Promise<Result<void>>;

/**
 * Each open store's seal writer, kept off the `EngagementStore` interface so that only
 * `@aa/store/audit` (audit.ts) can reach it.
 */
const sealWriters = new WeakMap<EngagementStore, SealWriter>();

/** The seal writer of a store `openStore` made; undefined for any other object. */
export const sealWriterOf = (store: EngagementStore): SealWriter | undefined =>
  sealWriters.get(store);

/**
 * Every method checks the store first: after close it is INTERNAL_UNEXPECTED and while the
 * session is locked USER_ENGAGEMENT_LOCKED (BUILD-SPEC, Runtime rules), removal included.
 */
function engagementStore(
  db: Database,
  paths: EngagementPaths,
  keys: StoreKeys,
  engagementId: EngagementId,
  backend: SearchBackend,
): EngagementStore {
  let closing: Promise<Result<void>> | undefined;
  let dbClosed = false;
  const blob = async (blobId: BlobId) => {
    const path = evidencePath(paths, blobId);
    if (!path.ok) return path;
    const key = await keys.fileKey(blobId);
    return key.ok ? ok({ path: path.value, key: key.value }) : key;
  };
  const isEngagement = (table: TableCodec<RecordSchema>) => table === ENGAGEMENT_TABLE;
  /** The SQL row for a record of one of the store's own tables, the engagement row this one's. */
  const sealRow = async <S extends RecordSchema>(
    table: TableCodec<S>,
    record: RecordOf<S>,
  ): Promise<Result<SealedRow>> => {
    if (!isOwnTable(table)) return err(NOT_OUR_TABLE);
    const key = await keys.rowKey(table.table);
    if (!key.ok) return key;
    if (isEngagement(table) && (record as { id?: unknown }).id !== engagementId) {
      return err(OTHER_ENGAGEMENT);
    }
    return encodeRow(table, key.value, record);
  };
  /** Removes the rows of `table` with this id, once the store is known to be open and unlocked. */
  const removeRow = (table: TableCodec<RecordSchema>, rowId: string) => {
    const sql = `DELETE FROM ${table.table} WHERE id = $id`;
    return run(() => db.query(sql).run({ id: rowId }).changes > 0);
  };
  /** Every row of `table` decoded, or only the fields `only` names (`listFields`). */
  const listRows = async <S extends RecordSchema>(
    table: TableCodec<S>,
    only: ReadonlySet<string> | undefined,
  ): Promise<Result<RecordOf<S>[]>> => {
    if (!isOwnTable(table)) return err(NOT_OUR_TABLE);
    const key = await keys.rowKey(table.table);
    if (!key.ok) return key;
    const columns = decodedColumns(table, only).map((column) => column.name);
    const sql = `SELECT ${columns.join(", ")} FROM ${table.table} ORDER BY id`;
    const rows = run(() => db.query(sql).all() as Record<string, unknown>[]);
    if (!rows.ok) return rows;
    const records: RecordOf<S>[] = [];
    for (const row of rows.value) {
      const decoded = await decodeRow(table, key.value, row, only);
      if (!decoded.ok) return decoded;
      if (isEngagement(table) && decoded.value.id !== engagementId) return err(FOREIGN_ROW);
      records.push(decoded.value);
    }
    return ok(records);
  };
  const store: EngagementStore = {
    engagementId,
    paths,
    searchIndex: searchIndexStore(db, backend, () => keys.usable()),
    vectorIndex: vectorIndexStore(db, () => keys.usable()),
    async insert(table, record) {
      const row = await sealRow(table, record);
      if (!row.ok) return row;
      return run(() => {
        db.query(insertSql(table)).run(row.value);
        return row.value;
      });
    },
    async update(table, record) {
      const row = await sealRow(table, record);
      if (!row.ok) return row;
      return run(() => db.query(updateSql(table)).run(row.value).changes > 0);
    },
    async insertAll(records) {
      const rows: [TableCodec<RecordSchema>, SealedRow][] = [];
      for (const { table, record } of records) {
        const row = await sealRow(table, record);
        if (!row.ok) return row;
        rows.push([table, row.value]);
      }
      return run(() =>
        db.transaction(() => {
          for (const [table, row] of rows) db.query(insertSql(table)).run(row);
        })(),
      );
    },
    async get(table, id) {
      if (!isOwnTable(table)) return err(NOT_OUR_TABLE);
      const rowId = rowIdOf(table, id);
      if (rowId === null) return err(BAD_ID);
      const key = await keys.rowKey(table.table);
      if (!key.ok) return key;
      const sql = `SELECT * FROM ${table.table} WHERE id = $id`;
      const row = run(() => db.query(sql).get({ id: rowId }) as Record<string, unknown> | null);
      if (!row.ok || row.value === null) return row.ok ? ok(null) : row;
      const decoded = await decodeRow(table, key.value, row.value);
      if (decoded.ok && isEngagement(table) && rowId !== engagementId) return err(FOREIGN_ROW);
      return decoded;
    },
    async getMany(table, ids) {
      if (!isOwnTable(table)) return err(NOT_OUR_TABLE);
      if (ids.length > MAX_GET_MANY) return err(TOO_MANY_IDS);
      const rowIds = ids.map((id) => rowIdOf(table, id));
      if (rowIds.some((rowId) => rowId === null)) return err(BAD_ID);
      if (rowIds.length === 0) return ok([]);
      const key = await keys.rowKey(table.table);
      if (!key.ok) return key;
      const marks = rowIds.map(() => "?").join(", ");
      const sql = `SELECT * FROM ${table.table} WHERE id IN (${marks})`;
      const rows = run(
        () => db.query(sql).all(...(rowIds as string[])) as Record<string, unknown>[],
      );
      if (!rows.ok) return rows;
      const byId = new Map(rows.value.map((row) => [row.id, row]));
      const records: RecordOf<typeof table.schema>[] = [];
      for (const rowId of rowIds) {
        const row = byId.get(rowId);
        if (row === undefined) continue;
        const decoded = await decodeRow(table, key.value, row);
        if (!decoded.ok) return decoded;
        if (isEngagement(table) && rowId !== engagementId) return err(FOREIGN_ROW);
        records.push(decoded.value);
      }
      return ok(records);
    },
    list: (table) => listRows(table, undefined),
    listFields: (table, fields) => listRows(table, new Set(fields)),
    sealedRows(table, orderBy) {
      const usable = keys.usable();
      return usable.ok ? selectSealedRows(db, table, orderBy) : usable;
    },
    eachSealedRow(table, orderBy, visit) {
      const usable = keys.usable();
      return usable.ok ? visitSealedRows(db, table, orderBy, visit) : usable;
    },
    async readSeal() {
      const usable = keys.usable();
      return usable.ok ? readSealFile(paths.seal) : usable;
    },
    remove(table, id) {
      if (!isOwnTable(table)) return err(NOT_OUR_TABLE);
      const rowId = rowIdOf(table, id);
      if (rowId === null) return err(BAD_ID);
      const usable = keys.usable();
      return usable.ok ? removeRow(table, rowId) : usable;
    },
    async writeEvidence(blobId, source) {
      const target = await blob(blobId);
      return target.ok ? writeEncryptedFile(target.value.path, target.value.key, source) : target;
    },
    async readEvidence(file, sink) {
      const target = await blob(file.blobId);
      if (!target.ok) return target;
      return readVerifiedEvidence(target.value.path, target.value.key, file.sha256, sink);
    },
    async removeEvidence(blobId) {
      const path = evidencePath(paths, blobId);
      if (!path.ok) return path;
      const usable = keys.usable();
      if (!usable.ok) return usable;
      return rm(path.value, { force: true }).then(
        () => ok(undefined),
        (cause: unknown) => err(removeFailed(cause)),
      );
    },
    async sweepEvidence() {
      const usable = keys.usable();
      if (!usable.ok) return usable;
      const named = run(() => db.query("SELECT blob_id FROM evidence_files").values());
      if (!named.ok) return named;
      return removeUnreferencedEvidence(paths.evidence, new Set(named.value.map(String)));
    },
    writeExport: (name, bytes) => writeExport(paths.exports, keys, name, bytes),
    readExports: () => readExports(paths.exports, keys),
    tempFile: () => newTempFile(paths.temp, keys),
    checkpoint() {
      const usable = keys.usable();
      return usable.ok ? checkpoint(db) : usable;
    },
    close() {
      closing ??= (async () => {
        keys.dispose();
        const steps: Result<void>[] = [];
        if (!dbClosed) {
          steps.push(checkpoint(db));
          const shut = run(() => db.close(true));
          dbClosed = shut.ok;
          steps.push(shut);
        }
        steps.push(await clearTempFolder(paths.temp));
        const failed = steps.find((result) => !result.ok);
        if (failed === undefined) return ok(undefined);
        closing = undefined;
        return failed;
      })();
      return closing;
    },
  };
  sealWriters.set(store, async (text) => {
    const usable = keys.usable();
    return usable.ok ? writeSealFile(paths.seal, text) : usable;
  });
  return store;
}

/** How to open a store; every field has a default for the product. */
export interface StoreOptions {
  /** The keyword index's backend; by default FTS5 when SQLite has it (search-backend.ts). */
  readonly searchBackend?: SearchBackend | undefined;
}

/**
 * Opens the store of the engagement `session` unlocked, under `dataRoot`: creates any missing
 * folder of the layout and makes every folder private to the user, empties `tmp/`, opens the
 * database (made private too, with its side files) with the required settings, migrates it to
 * the newest schema and sets up the keyword index (the FTS5 check).
 */
export async function openStore(
  dataRoot: string,
  session: EngagementSession,
  options: StoreOptions = {},
): Promise<Result<EngagementStore>> {
  const unlocked = session.rootKey();
  if (!unlocked.ok) return unlocked;
  const paths = engagementPaths(dataRoot, session.engagementId);
  if (!paths.ok) return paths;
  const folders = await ensureFolders(paths.value);
  if (!folders.ok) return folders;
  const cleared = await clearTempFolder(paths.value.temp);
  if (!cleared.ok) return cleared;
  const db = openDatabase(paths.value.database);
  if (!db.ok) return db;
  const migrated = migrate(db.value, MIGRATIONS);
  const backend = migrated.ok ? prepareSearchIndex(db.value, options.searchBackend) : migrated;
  if (!backend.ok) {
    db.value.close();
    return backend;
  }
  const keys = storeKeys(session);
  return ok(engagementStore(db.value, paths.value, keys, session.engagementId, backend.value));
}
