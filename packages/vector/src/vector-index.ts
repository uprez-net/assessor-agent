import {
  aaError,
  type ChunkId,
  contextualText,
  type Embedder,
  err,
  isCancelled,
  isSecurity,
  MAX_EMBED_TEXTS,
  mapInOrder,
  ok,
  parallelOf,
  type Result,
  VECTOR_SHARD_CAPACITY,
  VectorIndexHeader,
} from "@aa/core";
import {
  type AeadKey,
  aeadKeyLabel,
  deriveAeadKey,
  type EngagementSession,
  heldUntilLock,
  openSignCodes,
  signCodesOf,
} from "@aa/crypto";
import { CHUNK_CONTEXTS_TABLE, CHUNKS_TABLE, type EngagementStore } from "@aa/store";
import {
  appendToShard,
  type NewVector,
  type OpenShard,
  release,
  shardToFill,
} from "#src/append.ts";
import {
  embedDocuments,
  INDEX_MISMATCH,
  INDEX_UPDATING,
  profileOf,
  sameHeader,
} from "#src/embed.ts";
import { openHeader } from "#src/header.ts";
import { nearestBySignCodes } from "#src/prefilter.ts";
import { quantise, storedDimensions, unitVector } from "#src/quantise.ts";
import { type Candidate, rescore } from "#src/rescore.ts";
import { sharedIndex } from "#src/shared-index.ts";
import { locationOf, type SignTable, signTable } from "#src/sign-table.ts";

/** A vector hit: the chunk and its cosine similarity to the query (int8), -1 to 1. */
export interface VectorHit {
  readonly chunkId: ChunkId;
  readonly score: number;
}

export interface SyncOptions {
  /** Embedding calls at once (`--parallel N`, BUILD-SPEC Concurrency); 1 by default. */
  readonly parallel?: number | undefined;
  /** After each batch is stored: chunks embedded so far, and how many there were to embed. */
  readonly onProgress?: ((embedded: number, total: number) => void) | undefined;
  /** Once aborted, calls in hand are cancelled and none starts; the batches stored stay. */
  readonly signal?: AbortSignal | undefined;
  /** Empties the index first, whatever its header (`aa index rebuild`). */
  readonly fromEmpty?: boolean | undefined;
  /**
   * True for a search's own sync: beside an ingest or a rebuild it embeds nothing and does not
   * wait, and is refused with INDEX_UPDATING while chunks are left to embed (#302).
   */
  readonly forSearch?: boolean | undefined;
}

export interface VectorSearchOptions {
  /** Hits returned: 1 to `candidates`; 100 by default (the spec's top 100). */
  readonly limit?: number | undefined;
  /** Prefilter candidates rescored exactly; 1,000 by default (the spec's top 1,000). */
  readonly candidates?: number | undefined;
  /**
   * The header of the model that embedded the query. Given it, the search is refused when the
   * index is no longer that model's (INDEX_MISMATCH), or has chunks left to embed because of an
   * ingest or a rebuild (INDEX_UPDATING): either may have begun, and a rebuild even have failed,
   * since this index's own sync (#302).
   */
  readonly expected?: VectorIndexHeader | undefined;
}

/**
 * The vector leg of search over one unlocked engagement (P3-T2). Holds the vector key,
 * HKDF(DK, `index/vectors`), and every vector's sign codes, decrypted at open; the int8 vectors
 * stay sealed until a search rescores them. When the session locks, the key is dropped, the sign
 * codes are zeroised and `sync` and `search` are USER_ENGAGEMENT_LOCKED. Several may be open on
 * one store at once (#302): their syncs run one at a time, and each loads what another stored
 * before it reads or writes.
 */
export interface VectorIndex {
  /** The index header, or null while the index is empty. */
  readonly header: VectorIndexHeader | null;
  /** Vectors stored when last loaded (a deleted chunk's stays until the index is rebuilt). */
  readonly size: number;
  /**
   * Embeds every chunk with no vector yet, in batches of up to 64, up to `parallel` batches at
   * once (their texts are the only plaintext held), and stores them under `expected`, the header
   * the caller's model gives, in chunk order. Refuses with INDEX_MISMATCH when the index, or a
   * reply, has another header. A failure part-way keeps the batches stored before it; the next
   * sync embeds the rest. Returns how many chunks it embedded.
   */
  sync(
    embedder: Embedder,
    expected: VectorIndexHeader,
    options?: SyncOptions,
  ): Promise<Result<number>>;
  /** The chunks nearest `embedding` (the query's raw embedding, of the header's model). */
  search(embedding: Float32Array, options?: VectorSearchOptions): Promise<Result<VectorHit[]>>;
}

const MALFORMED = aaError("INTERNAL_PARSE_FAILED", "The vector index is malformed");
const TOO_SHORT = aaError(
  "INTERNAL_MODEL_REPLY_INVALID",
  "The embedding model's vectors are too short to store",
);
const BAD_OPTIONS = aaError("USER_INVALID_ARGUMENT", "The vector search options are not valid");

const DEFAULT_LIMIT = 100;
const DEFAULT_CANDIDATES = 1000;

/** Every shard's sign codes, opened into one table; the shards must be full but the last. */
async function loadSigns(
  store: EngagementStore,
  key: AeadKey,
  dimensions: number,
): Promise<Result<SignTable>> {
  const stored = store.vectorIndex.signCodes();
  if (!stored.ok) return stored;
  const table = signTable(dimensions / 8);
  for (const [index, { shard, count, signCodes }] of stored.value.entries()) {
    const last = index === stored.value.length - 1;
    if (shard !== index || (!last && count !== VECTOR_SHARD_CAPACITY)) return err(MALFORMED);
    const opened = await openSignCodes(key, shard, signCodes);
    if (!opened.ok) return opened;
    if (opened.value.count !== count || opened.value.dimensions !== dimensions) {
      return err(MALFORMED);
    }
    table.append(opened.value.codes, count);
  }
  return ok(table);
}

/**
 * What is embedded for each chunk that still exists, with its id: its context header and its
 * text (`contextualText`, #272). Two queries for the whole batch.
 */
async function texts(store: EngagementStore, ids: readonly ChunkId[]) {
  const chunks = await store.getMany(CHUNKS_TABLE, ids);
  if (!chunks.ok) return chunks;
  const contexts = await store.getMany(CHUNK_CONTEXTS_TABLE, ids);
  if (!contexts.ok) return contexts;
  const byId = new Map(contexts.value.map((row) => [row.id, row.context]));
  return ok(
    chunks.value.map((chunk) => ({
      chunkId: chunk.id,
      text: contextualText(chunk.text, byId.get(chunk.id)),
    })),
  );
}

/** The stored index, opened: its header and every vector's sign codes. */
async function loadIndex(store: EngagementStore, key: AeadKey) {
  const sealed = store.vectorIndex.header();
  if (!sealed.ok) return sealed;
  if (sealed.value === null) return ok({ header: null, table: signTable(1) });
  const header = await openHeader(key, sealed.value);
  if (!header.ok) return header;
  const table = await loadSigns(store, key, header.value.dimensions);
  return table.ok ? ok({ header: header.value, table: table.value }) : table;
}

/** The vector index of `store`, whose engagement `session` has unlocked. */
export async function openVectorIndex(
  store: EngagementStore,
  session: EngagementSession,
): Promise<Result<VectorIndex>> {
  const root = session.rootKey();
  if (!root.ok) return root;
  const derived = await deriveAeadKey(root.value, aeadKeyLabel.vectors);
  if (!derived.ok) return derived;
  const vectorKey = heldUntilLock(session, derived.value);
  const shared = sharedIndex(store);
  let header: VectorIndexHeader | null = null;
  let table = signTable(1);
  let loaded: number | null = null;
  /** `shared.emptied` at this index's own last sync, which left no chunk to embed. */
  let syncedAt: number | null = null;
  // The decrypted sign codes are plaintext derived from DK: zeroised when the session locks.
  session.onLock(() => table.clear());

  /** Loads the stored index unless this one is up to date. Only within a turn. */
  async function refresh(): Promise<Result<void>> {
    if (loaded === shared.version) return ok(undefined);
    const key = vectorKey();
    if (!key.ok) return key;
    const stored = await loadIndex(store, key.value);
    if (!stored.ok) return stored;
    // The session may have locked meanwhile, after `onLock` cleared the table this one replaces.
    const unlocked = vectorKey();
    if (!unlocked.ok) {
      stored.value.table.clear();
      return unlocked;
    }
    table.clear();
    ({ header, table } = stored.value);
    loaded = shared.version;
    return ok(undefined);
  }

  /** Records that this index just wrote, so every other one open on the store loads again. */
  const wrote = () => {
    shared.version += 1;
    loaded = shared.version;
  };

  async function embedBatch(
    embedder: Embedder,
    expected: VectorIndexHeader,
    ids: readonly ChunkId[],
    signal: AbortSignal | undefined,
  ): Promise<Result<NewVector[]>> {
    const batch = await texts(store, ids);
    if (!batch.ok) return batch;
    if (batch.value.length === 0) return ok([]);
    const chunkIds = batch.value.map(({ chunkId }) => chunkId);
    const vectors = await embedDocuments(embedder, expected, {
      texts: batch.value.map(({ text }) => text),
      context: { chunkIds },
      ...(signal !== undefined && { signal }),
    });
    if (!vectors.ok) return vectors;
    return ok(vectors.value.map((vector, i) => ({ chunkId: chunkIds[i] as ChunkId, vector })));
  }

  /** The next wave: up to `count` batches of ids still to embed, after `after`. */
  function nextWave(after: ChunkId | null, count: number): Result<ChunkId[][]> {
    const wave: ChunkId[][] = [];
    let from = after;
    while (wave.length < count) {
      const ids = store.vectorIndex.unembeddedChunks(from, MAX_EMBED_TEXTS);
      if (!ids.ok) return ids;
      if (ids.value.length === 0) break;
      wave.push(ids.value);
      from = ids.value.at(-1) ?? null;
    }
    return ok(wave);
  }

  /**
   * Checks the stored index has the header `expected`, or none, once emptied if asked to be. False
   * when a stop came first: it is looked for just before the index is emptied, which is then left.
   */
  async function prepare(
    expected: VectorIndexHeader,
    options: SyncOptions,
  ): Promise<Result<boolean>> {
    const fresh = await refresh();
    if (!fresh.ok) return fresh;
    if (options.signal?.aborted === true) return ok(false);
    if (options.fromEmpty === true) {
      const cleared = store.vectorIndex.clear();
      if (!cleared.ok) return cleared;
      shared.emptied += 1;
      wrote();
      header = null;
      table.clear();
    }
    return header !== null && !sameHeader(header, expected) ? err(INDEX_MISMATCH) : ok(true);
  }

  /** Whether a search whose query `expected` describes may use the index loaded just now. */
  function usable(expected: VectorIndexHeader): Result<void> {
    if (header !== null && !sameHeader(header, expected)) return err(INDEX_MISMATCH);
    if (shared.bulk === 0 && syncedAt === shared.emptied) return ok(undefined);
    const missing = store.vectorIndex.unembeddedCount();
    if (!missing.ok) return missing;
    return missing.value === 0 ? ok(undefined) : err(INDEX_UPDATING);
  }

  async function sync(
    embedder: Embedder,
    expected: VectorIndexHeader,
    options: SyncOptions = {},
  ): Promise<Result<number>> {
    if (!VectorIndexHeader.safeParse(expected).success) return err(TOO_SHORT);
    const inTurn = () =>
      shared.syncs.run(() => syncInTurn(embedder, expected, options), {
        cancel: { signal: options.signal, result: () => ok(0) },
      });
    if (options.forSearch === true) {
      if (shared.bulk === 0) return inTurn();
      const checked = await shared.turns.run(async () => {
        const fresh = await refresh();
        return fresh.ok ? usable(expected) : fresh;
      });
      return checked.ok ? ok(0) : checked;
    }
    shared.bulk += 1;
    try {
      return await inTurn();
    } finally {
      shared.bulk -= 1;
    }
  }

  /** The sync in hand: until it ends, no other writes to the index. */
  async function syncInTurn(
    embedder: Embedder,
    expected: VectorIndexHeader,
    options: SyncOptions,
  ): Promise<Result<number>> {
    const held = vectorKey();
    if (!held.ok) return held;
    const key = held.value;
    const ready = await shared.turns.run(() => prepare(expected, options));
    if (!ready.ok) return ready;
    if (!ready.value) return ok(0);
    if (header === null) table = signTable(expected.dimensions / 8);
    const total = store.vectorIndex.unembeddedCount();
    if (!total.ok) return total;
    const parallel = parallelOf(options.parallel);
    let open: OpenShard | null = null;
    let after: ChunkId | null = null;
    let embedded = 0;
    /** Stores one batch's vectors in the shards, filling the last one first. */
    async function append(vectors: readonly NewVector[]): Promise<Result<void>> {
      let rest = vectors;
      while (rest.length > 0) {
        if (open === null || open.count === VECTOR_SHARD_CAPACITY) {
          release(open);
          open = null;
          const next = await shardToFill(store, key, table, expected.dimensions);
          if (!next.ok) return next;
          open = next.value;
        }
        const fits = rest.slice(0, VECTOR_SHARD_CAPACITY - open.count);
        const appended = await appendToShard(store, key, expected, table, open, fits);
        if (!appended.ok) return appended;
        wrote();
        header = expected;
        embedded += fits.length;
        rest = rest.slice(fits.length);
      }
      return ok(undefined);
    }
    try {
      for (;;) {
        if (options.signal?.aborted === true) return ok(embedded);
        const wave = nextWave(after, parallel);
        if (!wave.ok) return wave;
        if (wave.value.length === 0) {
          syncedAt = shared.emptied;
          return ok(embedded);
        }
        after = wave.value.at(-1)?.at(-1) ?? null;
        // Up to `parallel` embedding calls at once; their vectors are stored in chunk order, and
        // a failure keeps the batches before it.
        const batches = await mapInOrder(wave.value, parallel, (ids) =>
          embedBatch(embedder, expected, ids, options.signal),
        );
        let cancelled = false;
        for (const vectors of batches) {
          // A stop cancels only the calls still running: the batches that finished are stored. Any
          // other error is the result, a security refusal anywhere in the wave before the rest.
          if (!vectors.ok && isCancelled(vectors.error)) {
            cancelled = true;
            continue;
          }
          if (!vectors.ok) {
            const refused = batches.find((batch) => !batch.ok && isSecurity(batch.error));
            return refused !== undefined && !refused.ok ? refused : vectors;
          }
          const stored = await shared.turns.run(() => append(vectors.value));
          if (!stored.ok) return stored;
          options.onProgress?.(embedded, total.value);
        }
        if (cancelled) return ok(embedded);
      }
    } finally {
      release(open);
    }
  }

  async function search(
    embedding: Float32Array,
    options: VectorSearchOptions = {},
  ): Promise<Result<VectorHit[]>> {
    const fresh = await refresh();
    if (!fresh.ok) return fresh;
    const held = vectorKey();
    if (!held.ok) return held;
    const key = held.value;
    const candidates = options.candidates ?? DEFAULT_CANDIDATES;
    const limit = options.limit ?? DEFAULT_LIMIT;
    const valid = [candidates, limit].every((n) => Number.isSafeInteger(n) && n > 0);
    if (!valid || limit > candidates) return err(BAD_OPTIONS);
    const checked = options.expected === undefined ? ok(undefined) : usable(options.expected);
    if (!checked.ok) return checked;
    if (header === null || table.count === 0) return ok([]);
    const profile = profileOf(header);
    if (profile === null) return err(INDEX_MISMATCH);
    if (storedDimensions(embedding.length, profile.matryoshka) !== header.dimensions) {
      return err(INDEX_MISMATCH);
    }
    const { dimensions } = header;
    const unit = unitVector(embedding, dimensions);
    const query = signCodesOf({ dimensions, count: 1, vectors: quantise(embedding, dimensions) });
    const nearest = nearestBySignCodes(table.codes, table.count, query.codes, candidates);
    const locations = [...nearest].map((position) => ({ position, ...locationOf(position) }));
    const chunks = store.vectorIndex.chunksAt(locations);
    if (!chunks.ok) return chunks;
    const live: Candidate[] = [];
    locations.forEach((location, i) => {
      const chunkId = chunks.value[i];
      if (chunkId !== null && chunkId !== undefined) live.push({ ...location, chunkId });
    });
    const scored = await rescore(store, key, unit, table.count, live);
    if (!scored.ok) return scored;
    return ok(scored.value.slice(0, limit).map(({ chunkId, score }) => ({ chunkId, score })));
  }

  const opened = await shared.turns.run(refresh);
  if (!opened.ok) return opened;
  return ok({
    get header() {
      return header;
    },
    get size() {
      return table.count;
    },
    sync,
    search: (embedding, options) => shared.turns.run(() => search(embedding, options)),
  });
}
