import {
  type AaError,
  type AaErrorCode,
  aaError,
  type Embedder,
  embeddingProfileFor,
  err,
  isCancelled,
  type KeywordOnlyReason,
  type ModelName,
  ok,
  type Result,
  type VectorIndexHeader,
} from "@aa/core";
import type { EngagementSession } from "@aa/crypto";
import type { EngagementStore } from "@aa/store";
import {
  headerFor,
  INDEX_MISMATCH,
  INDEX_UPDATING,
  openVectorIndex,
  type SyncOptions,
  type VectorIndex,
} from "@aa/vector";

/** The vector leg, ready: the synced index and the query's embedding. */
export interface ReadyVectorLeg {
  readonly ready: true;
  readonly index: VectorIndex;
  readonly embedding: Float32Array;
  /** The header the query's embedding goes with, checked again when the index is searched. */
  readonly expected: VectorIndexHeader;
  /** Chunks embedded before the search. */
  readonly embedded: number;
}

/** No vector leg this time, and why (said in the output, as the spec asks). */
export interface NoVectorLeg {
  readonly ready: false;
  readonly reason: KeywordOnlyReason;
  readonly embedded: number;
}

export type VectorLeg = ReadyVectorLeg | NoVectorLeg;

/**
 * Errors that mean the embedding model is not there to use (a server that is down, slow, rate
 * limited, or serves no embeddings or no such model): the search runs the keyword leg alone.
 * Every other error, a security refusal above all, fails the search.
 */
const UNAVAILABLE: ReadonlySet<AaErrorCode> = new Set([
  "INTERNAL_MODEL_UNAVAILABLE",
  "USER_NOT_FOUND",
]);

/** Why the keyword leg can run alone after `error`, or null when the search must fail. */
export function keywordReason(error: AaError): KeywordOnlyReason | null {
  if (error === INDEX_MISMATCH) return "index_mismatch";
  if (error === INDEX_UPDATING) return "index_updating";
  return UNAVAILABLE.has(error.code) ? "model_unavailable" : null;
}

/** The keyword leg alone, saying why, after an `error` that allows it; the error otherwise. */
export function keywordInstead(error: AaError, embedded = 0): Result<NoVectorLeg> {
  const reason = keywordReason(error);
  return reason === null ? err(error) : ok({ ready: false, reason, embedded });
}

/**
 * `text` embedded as a query, with the query prefix of the model's embedding profile (Qwen3's
 * instruction, bge's, nomic's `search_query: `, e5's `query: `, or none; decision 0011), and the
 * index header that this model's reply gives.
 */
export async function embedQuery(
  embedder: Embedder,
  model: ModelName,
  text: string,
  signal?: AbortSignal,
): Promise<Result<{ embedding: Float32Array; expected: VectorIndexHeader }>> {
  const { queryPrefix } = embeddingProfileFor(model);
  const texts = [`${queryPrefix}${text}`];
  const reply = await embedder.embed({ texts, ...(signal !== undefined && { signal }) });
  if (!reply.ok) return reply;
  const embedding = reply.value.vectors[0] ?? new Float32Array(0);
  const expected = headerFor(model, reply.value.serverModel, embedding.length);
  return expected.ok ? ok({ embedding, expected: expected.value }) : expected;
}

/** `index.sync`, and how many chunks it stored: a failure part-way keeps those before it. */
async function countedSync(
  index: VectorIndex,
  embedder: Embedder,
  expected: VectorIndexHeader,
  options: SyncOptions,
): Promise<{ synced: Result<number>; stored: number }> {
  let stored = 0;
  const onProgress = (done: number, total: number) => {
    stored = done;
    options.onProgress?.(done, total);
  };
  const synced = await index.sync(embedder, expected, { ...options, onProgress });
  return { synced, stored };
}

/**
 * Gets the vector leg ready for `query`: embeds the query (with the instruction prefix), checks
 * the index was built with this model (`model` as configured, and the model name and size the
 * server reports now), then embeds every chunk not yet in the index. The query is embedded first,
 * so an unreachable model costs one call, and an index of another model none of its chunks. Beside
 * an ingest or a rebuild with chunks left to embed, the keyword leg runs alone (#302).
 */
export async function prepareVectorLeg(
  store: EngagementStore,
  session: EngagementSession,
  embedder: Embedder,
  model: ModelName,
  query: string,
): Promise<Result<VectorLeg>> {
  const index = await openVectorIndex(store, session);
  if (!index.ok) return index;
  const embedded = await embedQuery(embedder, model, query);
  if (!embedded.ok) return keywordInstead(embedded.error);
  const { embedding, expected } = embedded.value;
  const { synced, stored } = await countedSync(index.value, embedder, expected, {
    forSearch: true,
  });
  // The batches stored before a failure stay, and the report counts them.
  if (!synced.ok) return keywordInstead(synced.error, stored);
  return ok({ ready: true, index: index.value, embedding, expected, embedded: synced.value });
}

/** A fixed, synthetic query that tells the model's reply shape for a rebuild; no client text. */
const PROBE = "rebuild";

const NOT_STARTED = aaError(
  "USER_CANCELLED",
  "The rebuild was stopped before it began, so the index is as it was",
);

/** A rebuild that failed after the index was emptied: the error, saying the index is partial. */
const partial = (error: AaError, embedded: number): AaError =>
  aaError(
    error.code,
    `${error.message}. The rebuild stopped after embedding ${embedded} chunks, so the vector index is partial; the next aa search or aa index rebuild embeds the rest`,
    error.cause,
  );

/**
 * `aa index rebuild`: empties the vector index and embeds every chunk again with the configured
 * model, up to `--parallel` batches at once. The model is asked first, so an unreachable model
 * leaves the index as it was. A failure after that leaves a partial index (consistent: search
 * embeds the rest, or runs keyword only), and the error says so with the count. Returns how many
 * chunks it embedded; stopped part way by `options.signal`, those it had embedded.
 */
export async function rebuildVectorIndex(
  store: EngagementStore,
  session: EngagementSession,
  embedder: Embedder,
  model: ModelName,
  options: SyncOptions = {},
): Promise<Result<number>> {
  const index = await openVectorIndex(store, session);
  if (!index.ok) return index;
  const probed = await embedQuery(embedder, model, PROBE, options.signal);
  if (!probed.ok) return isCancelled(probed.error) ? err(NOT_STARTED) : probed;
  const { synced, stored } = await countedSync(index.value, embedder, probed.value.expected, {
    ...options,
    fromEmpty: true,
  });
  // Still holding a header with nothing embedded, the index was never emptied.
  const emptied = index.value.header === null || stored > 0;
  if (synced.ok) return emptied || options.signal?.aborted !== true ? synced : err(NOT_STARTED);
  return emptied ? err(partial(synced.error, stored)) : synced;
}

/** What embedding the new chunks at ingest did: how many, and why it stopped short, if it did. */
export interface EmbedOutcome {
  readonly embedded: number;
  readonly keywordOnly?: KeywordOnlyReason;
}

/** What an ingest reports when embedding stopped at `error`, or the error when it must fail. */
function notEmbedded(error: AaError, embedded: number): Result<EmbedOutcome> {
  const keywordOnly = keywordReason(error);
  return keywordOnly === null ? err(error) : ok({ embedded, keywordOnly });
}

/**
 * Embeds every chunk not yet in the vector index (`aa ingest`, #269), so the first question does
 * not embed the corpus. The model is probed first (a fixed synthetic text) for its reply shape.
 * When the model cannot be reached, or the index belongs to another model or profile, nothing
 * fails: the outcome says why, and search keeps to the keyword leg until it is put right. A
 * failure part-way keeps the batches stored; the next ingest or search embeds the rest.
 */
export async function syncVectorIndex(
  store: EngagementStore,
  session: EngagementSession,
  embedder: Embedder,
  model: ModelName,
  options: SyncOptions = {},
): Promise<Result<EmbedOutcome>> {
  const index = await openVectorIndex(store, session);
  if (!index.ok) return index;
  const probed = await embedQuery(embedder, model, PROBE, options.signal);
  if (!probed.ok) {
    return isCancelled(probed.error) ? ok({ embedded: 0 }) : notEmbedded(probed.error, 0);
  }
  const { synced, stored } = await countedSync(
    index.value,
    embedder,
    probed.value.expected,
    options,
  );
  return synced.ok ? ok({ embedded: synced.value }) : notEmbedded(synced.error, stored);
}
