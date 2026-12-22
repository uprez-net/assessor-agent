import type { Database } from "bun:sqlite";
import { aaError, ChunkId, err, type Result, VECTOR_SHARD_CAPACITY } from "@aa/core";
import { run } from "#src/rows.ts";

/** Where a vector is: its shard and its slot in the shard. */
export interface VectorLocation {
  readonly shard: number;
  readonly slot: number;
}

/** A shard's sealed sign codes and how many vectors it holds. */
export interface StoredSignCodes {
  readonly shard: number;
  readonly count: number;
  readonly signCodes: Uint8Array<ArrayBuffer>;
}

/**
 * One shard written whole: its sealed parts (`@aa/crypto` `sealVectorShard`), its vector count,
 * and the chunks of the slots this write adds (slots already in the shard keep their chunks).
 */
export interface ShardWrite {
  readonly shard: number;
  readonly count: number;
  readonly vectors: Uint8Array<ArrayBuffer>;
  readonly signCodes: Uint8Array<ArrayBuffer>;
  readonly added: readonly { readonly chunkId: ChunkId; readonly slot: number }[];
}

/**
 * The engagement's vector index (P3-T2): sealed shards in, sealed shards out. It never sees a
 * vector in clear; `@aa/vector` seals, opens and scores them. Every method fails while the store
 * is closed or its session locked.
 */
export interface VectorIndexStore {
  /** The sealed index header, or null for an empty index. */
  header(): Result<Uint8Array<ArrayBuffer> | null>;
  /** Up to `limit` ids of chunks with no vector yet, in id order, after `after` when given. */
  unembeddedChunks(after: ChunkId | null, limit: number): Result<ChunkId[]>;
  /** How many chunks have no vector yet: the total a progress line counts up to. */
  unembeddedCount(): Result<number>;
  /** Every shard's sealed sign codes, in shard order. */
  signCodes(): Result<StoredSignCodes[]>;
  /** The sealed vectors of `shard`, or null when there is no such shard. */
  vectors(shard: number): Result<Uint8Array<ArrayBuffer> | null>;
  /** The chunk at each location, or null where the slot's chunk was deleted (or never was). */
  chunksAt(locations: readonly VectorLocation[]): Result<(ChunkId | null)[]>;
  /** Writes the sealed header and one shard, and the chunks of its new slots, in one transaction. */
  write(header: Uint8Array<ArrayBuffer>, shard: ShardWrite): Result<void>;
  /** Empties the index: header, shards and entries (`aa index rebuild`). */
  clear(): Result<void>;
}

const HEADER_KEY = "header";
const BAD_WRITE = aaError("INTERNAL_UNEXPECTED", "A vector shard write is out of range");

const isSlot = (slot: number) =>
  Number.isSafeInteger(slot) && slot >= 0 && slot < VECTOR_SHARD_CAPACITY;
const isShard = (shard: number) => Number.isSafeInteger(shard) && shard >= 0;

function validWrite(write: ShardWrite): boolean {
  return (
    isShard(write.shard) &&
    Number.isSafeInteger(write.count) &&
    write.count > 0 &&
    write.count <= VECTOR_SHARD_CAPACITY &&
    write.added.every(({ slot }) => isSlot(slot) && slot < write.count)
  );
}

const bytes = (value: unknown) => new Uint8Array(value as Uint8Array<ArrayBuffer>);

function writeShard(db: Database, header: Uint8Array<ArrayBuffer>, write: ShardWrite): void {
  const meta = db.query(
    `INSERT INTO vector_meta (key, value) VALUES ($key, $value)
      ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
  );
  // An upsert, never a replace: a replace would delete the shard and, by cascade, its entries.
  const shard = db.query(
    `INSERT INTO vector_shards (shard, count, vectors, sign_codes)
      VALUES ($shard, $count, $vectors, $signs)
      ON CONFLICT (shard) DO UPDATE SET
        count = excluded.count, vectors = excluded.vectors, sign_codes = excluded.sign_codes`,
  );
  const entry = db.query(
    "INSERT INTO vector_entries (chunk_id, shard, slot) VALUES ($chunk, $shard, $slot)",
  );
  db.transaction(() => {
    meta.run({ key: HEADER_KEY, value: header });
    shard.run({
      shard: write.shard,
      count: write.count,
      vectors: write.vectors,
      signs: write.signCodes,
    });
    for (const { chunkId, slot } of write.added) {
      entry.run({ chunk: chunkId, shard: write.shard, slot });
    }
  })();
}

/** The vector index of an open store; `usable` is the store's check that it is open and unlocked. */
export function vectorIndexStore(db: Database, usable: () => Result<void>): VectorIndexStore {
  const guarded =
    <A extends unknown[], T>(body: (...args: A) => Result<T>) =>
    (...args: A): Result<T> => {
      const open = usable();
      return open.ok ? body(...args) : open;
    };
  return {
    header: guarded(() =>
      run(() => {
        const row = db.query("SELECT value FROM vector_meta WHERE key = $key").get({
          key: HEADER_KEY,
        }) as { value: unknown } | null;
        return row === null ? null : bytes(row.value);
      }),
    ),
    unembeddedChunks: guarded((after: ChunkId | null, limit: number) => {
      const sql = `SELECT c.id FROM chunks c LEFT JOIN vector_entries e ON e.chunk_id = c.id
        WHERE e.chunk_id IS NULL AND c.id > $after ORDER BY c.id LIMIT $limit`;
      return run(() =>
        db
          .query(sql)
          .values({ after: after ?? "", limit })
          .map(([id]) => ChunkId.parse(id)),
      );
    }),
    unembeddedCount: guarded(() => {
      const sql = `SELECT count(*) FROM chunks c LEFT JOIN vector_entries e ON e.chunk_id = c.id
        WHERE e.chunk_id IS NULL`;
      return run(() => Number(db.query(sql).values()[0]?.[0] ?? 0));
    }),
    signCodes: guarded(() =>
      run(() =>
        (
          db
            .query("SELECT shard, count, sign_codes AS signs FROM vector_shards ORDER BY shard")
            .all() as { shard: number; count: number; signs: unknown }[]
        ).map(({ shard, count, signs }) => ({ shard, count, signCodes: bytes(signs) })),
      ),
    ),
    vectors: guarded((shard: number) =>
      run(() => {
        const row = db.query("SELECT vectors FROM vector_shards WHERE shard = $shard").get({
          shard,
        }) as { vectors: unknown } | null;
        return row === null ? null : bytes(row.vectors);
      }),
    ),
    chunksAt: guarded((locations: readonly VectorLocation[]) => {
      const sql = `SELECT e.chunk_id AS chunkId FROM json_each($at) AS q
        LEFT JOIN vector_entries e ON e.shard = json_extract(q.value, '$[0]')
          AND e.slot = json_extract(q.value, '$[1]')
        ORDER BY q.key`;
      const at = JSON.stringify(locations.map(({ shard, slot }) => [shard, slot]));
      return run(() =>
        (db.query(sql).all({ at }) as { chunkId: string | null }[]).map(({ chunkId }) =>
          chunkId === null ? null : ChunkId.parse(chunkId),
        ),
      );
    }),
    write: guarded((header: Uint8Array<ArrayBuffer>, write: ShardWrite) =>
      validWrite(write) ? run(() => writeShard(db, header, write)) : err(BAD_WRITE),
    ),
    clear: guarded(() =>
      run(() =>
        db.transaction(() => {
          db.run("DELETE FROM vector_entries");
          db.run("DELETE FROM vector_shards");
          db.run("DELETE FROM vector_meta");
        })(),
      ),
    ),
  };
}
