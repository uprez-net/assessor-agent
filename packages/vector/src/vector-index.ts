import {
  aaError,
  type ChunkId,
  contextualText,
  type Embedder,
  err,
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
import { embedDocuments, INDEX_MISMATCH, profileOf, sameHeader } from "#src/embed.ts";
import { openHeader } from "#src/header.ts";
import { nearestBySignCodes } from "#src/prefilter.ts";
import { quantise, storedDimensions, unitVector } from "#src/quantise.ts";
import { type Candidate, rescore } from "#src/rescore.ts";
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
  /** Once aborted, no new wave of batches starts; the batches already stored stay. */
  readonly signal?: AbortSignal | undefined;
}

export interface VectorSearchOptions {
  /** Hits returned: 1 to `candidates`; 100 by default (the spec's top 100). */
  readonly limit?: number | undefined;
  /** Prefilter candidates rescored exactly; 1,000 by default (the spec's top 1,000). */
  readonly candidates?: number | undefined;
}

/**
 * The vector leg of search over one unlocked engagement (P3-T2). Holds the vector key,
 * HKDF(DK, `index/vectors`), and every vector's sign codes, decrypted at open; the int8 vectors
 * stay sealed until a search rescores them. When the session locks, the key is dropped, the sign
 * codes are zeroised and `sync` and `search` are USER_ENGAGEMENT_LOCKED.
 */
export interface VectorIndex {
  /** The index header, or null while the index is empty. */
  readonly header: VectorIndexHeader | null;
  /** Vectors stored (a deleted chunk's vector stays until the index is rebuilt). */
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
  /** Empties the index (`aa index rebuild`). */
  clear(): Result<void>;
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

/** The vector index of `store`, whose engagement `session` has unlocked. */
export async function openVectorIndex(
  store: EngagementStore,
  session: EngagementSession,
): Promise<Result<VectorIndex>> {
  const root = session.rootKey();
  if (!root.ok) return root;
  const derived = await deriveAeadKey(root.value, aeadKeyLabel.vectors);
  if (!derived.ok) return derived;
  const opening = derived.value;
  const vectorKey = heldUntilLock(session, opening);
  const sealed = store.vectorIndex.header();
  if (!sealed.ok) return sealed;
  let header: VectorIndexHeader | null = null;
  let table = signTable(1);
  if (sealed.value !== null) {
    const opened = await openHeader(opening, sealed.value);
    if (!opened.ok) return opened;
    const loaded = await loadSigns(store, opening, opened.value.dimensions);
    if (!loaded.ok) return loaded;
    header = opened.value;
    table = loaded.value;
  }

  async function embedBatch(
    embedder: Embedder,
    expected: VectorIndexHeader,
    ids: readonly ChunkId[],
  ): Promise<Result<NewVector[]>> {
    const batch = await texts(store, ids);
    if (!batch.ok) return batch;
    if (batch.value.length === 0) return ok([]);
    const chunkIds = batch.value.map(({ chunkId }) => chunkId);
    const vectors = await embedDocuments(embedder, expected, {
      texts: batch.value.map(({ text }) => text),
      context: { chunkIds },
    });
    if (!vectors.ok) return vectors;
    return ok(vectors.value.map((vector, i) => ({ chunkId: chunkIds[i] as ChunkId, vector })));
  }

  // The decrypted sign codes are plaintext derived from DK: zeroised when the session locks.
  session.onLock(() => table.clear());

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

  async function sync(
    embedder: Embedder,
    expected: VectorIndexHeader,
    options: SyncOptions = {},
  ): Promise<Result<number>> {
    const held = vectorKey();
    if (!held.ok) return held;
    const key = held.value;
    if (!VectorIndexHeader.safeParse(expected).success) return err(TOO_SHORT);
    if (header !== null && !sameHeader(header, expected)) return err(INDEX_MISMATCH);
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
        if (wave.value.length === 0) return ok(embedded);
        after = wave.value.at(-1)?.at(-1) ?? null;
        // Up to `parallel` embedding calls at once; their vectors are stored in chunk order, and
        // a failure keeps the batches before it.
        const batches = await mapInOrder(wave.value, parallel, (ids) =>
          embedBatch(embedder, expected, ids),
        );
        for (const vectors of batches) {
          if (!vectors.ok) return vectors;
          const stored = await append(vectors.value);
          if (!stored.ok) return stored;
          options.onProgress?.(embedded, total.value);
        }
      }
    } finally {
      release(open);
    }
  }

  async function search(
    embedding: Float32Array,
    options: VectorSearchOptions = {},
  ): Promise<Result<VectorHit[]>> {
    const held = vectorKey();
    if (!held.ok) return held;
    const key = held.value;
    const candidates = options.candidates ?? DEFAULT_CANDIDATES;
    const limit = options.limit ?? DEFAULT_LIMIT;
    const valid = [candidates, limit].every((n) => Number.isSafeInteger(n) && n > 0);
    if (!valid || limit > candidates) return err(BAD_OPTIONS);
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

  return ok({
    get header() {
      return header;
    },
    get size() {
      return table.count;
    },
    sync,
    search,
    clear() {
      const cleared = store.vectorIndex.clear();
      if (!cleared.ok) return cleared;
      header = null;
      table.clear();
      return ok(undefined);
    },
  });
}
