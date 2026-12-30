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
import {
  type EngagementStore,
  MEMORY_ITEMS_TABLE,
  MEMORY_VECTORS_TABLE,
  tableRecord,
} from "@aa/store";

/** Every item's int8 embedding, by item id, and how many were embedded just now. */
export interface MemoryVectors {
  readonly vectors: ReadonlyMap<MemoryItemId, Int8Array>;
  readonly embedded: number;
}

const int8 = (base64: string) => new Int8Array(Buffer.from(base64, "base64"));
const base64 = (vector: Int8Array) =>
  Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength).toString("base64");

/** Stores a batch's new embeddings, each over its old one; the first ones go in together. */
async function store(
  target: EngagementStore,
  vectors: readonly MemoryVector[],
): Promise<Result<void>> {
  const added: MemoryVector[] = [];
  for (const vector of vectors) {
    const updated = await target.update(MEMORY_VECTORS_TABLE, vector);
    if (!updated.ok) return updated;
    if (!updated.value) added.push(vector);
  }
  return target.insertAll(added.map((vector) => tableRecord(MEMORY_VECTORS_TABLE, vector)));
}

/** The `items` still stored at the revision they were listed at. */
async function unchanged(
  target: EngagementStore,
  items: readonly MemoryItem[],
): Promise<Result<MemoryItem[]>> {
  const now = await target.listFields(MEMORY_ITEMS_TABLE, ["id", "revision"]);
  if (!now.ok) return now;
  const revisions = new Map(now.value.map(({ id, revision }) => [id, revision]));
  return ok(items.filter((item) => revisions.get(item.id) === item.revision));
}

const syncTurns = sharedPer<EngagementStore, Limiter>(createLimiter);

/**
 * The embedding of every item in `items`, made with the model `expected` describes. An item with
 * no stored embedding, or one of an older revision or another model, is embedded now (a batch
 * of up to 64 texts at a time; each call's audit entry names the items it sent) and its embedding
 * stored, sealed. So memory needs no rebuild when the model changes: each search heals it.
 * One sync at a time per store, so searches side by side embed an item once (#302). An item
 * edited or deleted since the search listed it gets no vector here: the next search embeds it.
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
  let embeddedCount = 0;
  for (let at = 0; at < stale.length; at += MAX_EMBED_TEXTS) {
    const asListed = await unchanged(target, stale.slice(at, at + MAX_EMBED_TEXTS));
    if (!asListed.ok) return asListed;
    const batch = asListed.value;
    if (batch.length === 0) continue;
    const memoryItemIds = batch.map((item) => item.id);
    const embedded = await embedDocuments(embedder, expected, {
      texts: batch.map((item) => item.text),
      context: { memoryItemIds },
    });
    if (!embedded.ok) return embedded;
    // Checked again: the embedding call takes long enough for an edit or a delete.
    const still = await unchanged(target, batch);
    if (!still.ok) return still;
    const kept = new Set(still.value);
    const made = batch
      .map((item, i) => ({ item, vector: embedded.value[i] as Int8Array }))
      .filter(({ item }) => kept.has(item));
    const records = made.map(({ item: { id, revision }, vector }) => ({
      id,
      revision,
      header: expected,
      vector: base64(vector),
    }));
    const written = await store(target, records);
    if (!written.ok) return written;
    for (const { item, vector } of made) vectors.set(item.id, vector);
    embeddedCount += made.length;
  }
  return ok({ vectors, embedded: embeddedCount });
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
