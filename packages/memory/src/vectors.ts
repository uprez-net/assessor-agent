import {
  createLimiter,
  type Embedder,
  type Limiter,
  MAX_EMBED_TEXTS,
  type MemoryItem,
  type MemoryItemId,
  type MemoryVector,
  ok,
  type Result,
  sharedPer,
  type VectorIndexHeader,
} from "@aa/core";
import { embedDocuments, int8Similarity, sameHeader, unitVector } from "@aa/search";
import { type EngagementStore, MEMORY_VECTORS_TABLE } from "@aa/store";

/** Every item's int8 embedding, by item id, and how many were embedded just now. */
export interface MemoryVectors {
  readonly vectors: ReadonlyMap<MemoryItemId, Int8Array>;
  readonly embedded: number;
}

const int8 = (base64: string) => new Int8Array(Buffer.from(base64, "base64"));
const base64 = (vector: Int8Array) =>
  Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength).toString("base64");

/** Stores an item's new embedding over its old one. */
async function store(target: EngagementStore, vector: MemoryVector): Promise<Result<void>> {
  const updated = await target.update(MEMORY_VECTORS_TABLE, vector);
  if (!updated.ok) return updated;
  if (updated.value) return ok(undefined);
  const inserted = await target.insert(MEMORY_VECTORS_TABLE, vector);
  return inserted.ok ? ok(undefined) : inserted;
}

const syncTurns = sharedPer<EngagementStore, Limiter>(createLimiter);

/**
 * The embedding of every item in `items`, made with the model `expected` describes. An item with
 * no stored embedding, or one of an older revision or another model, is embedded now (a batch
 * of up to 64 texts at a time; each call's audit entry names the items it sent) and its embedding
 * stored, sealed. So memory needs no rebuild when the model changes: each search heals it.
 * One sync at a time per store, so searches side by side embed an item once (#302).
 */
export const syncMemoryVectors = (
  ...args: Parameters<typeof syncInTurn>
): Promise<Result<MemoryVectors>> => syncTurns(args[0]).run(() => syncInTurn(...args));

async function syncInTurn(
  target: EngagementStore,
  embedder: Embedder,
  expected: VectorIndexHeader,
  items: readonly MemoryItem[],
): Promise<Result<MemoryVectors>> {
  const stored = await target.list(MEMORY_VECTORS_TABLE);
  if (!stored.ok) return stored;
  const byId = new Map(stored.value.map((vector) => [vector.id, vector]));
  const vectors = new Map<MemoryItemId, Int8Array>();
  const stale: MemoryItem[] = [];
  for (const item of items) {
    const found = byId.get(item.id);
    const current =
      found !== undefined && found.revision === item.revision && sameHeader(found.header, expected);
    if (current) vectors.set(item.id, int8(found.vector));
    else stale.push(item);
  }
  for (let at = 0; at < stale.length; at += MAX_EMBED_TEXTS) {
    const batch = stale.slice(at, at + MAX_EMBED_TEXTS);
    const memoryItemIds = batch.map((item) => item.id);
    const embedded = await embedDocuments(embedder, expected, {
      texts: batch.map((item) => item.text),
      context: { memoryItemIds },
    });
    if (!embedded.ok) return embedded;
    for (const [i, item] of batch.entries()) {
      const vector = embedded.value[i] as Int8Array;
      const record = { id: item.id, revision: item.revision, header: expected };
      const written = await store(target, { ...record, vector: base64(vector) });
      if (!written.ok) return written;
      vectors.set(item.id, vector);
    }
  }
  return ok({ vectors, embedded: stale.length });
}

/**
 * The vector leg over memory: every item with an embedding, by cosine similarity to the query's
 * raw `embedding`, best first; equal scores keep the items' order.
 */
export function rankByVector(
  items: readonly MemoryItem[],
  vectors: ReadonlyMap<MemoryItemId, Int8Array>,
  embedding: Float32Array,
  dimensions: number,
): { item: MemoryItem; score: number }[] {
  const unit = unitVector(embedding, dimensions);
  const scored: { item: MemoryItem; score: number }[] = [];
  for (const item of items) {
    const vector = vectors.get(item.id);
    if (vector !== undefined) scored.push({ item, score: int8Similarity(unit, vector) });
  }
  return scored.sort((a, b) => b.score - a.score);
}
