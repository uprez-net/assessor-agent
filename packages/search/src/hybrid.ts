import {
  aaError,
  type ChunkId,
  type EvidenceFileId,
  err,
  MAX_SEARCH_HITS,
  ok,
  type Result,
} from "@aa/core";
import { CHUNKS_TABLE, type EngagementStore } from "@aa/store";
import { contextsOf, weightedScore, withContext } from "#src/contexts.ts";
import type { KeywordHit, KeywordIndex, KeywordSearchOptions } from "#src/keyword-index.ts";
import type { KeywordQuery } from "#src/query.ts";
import { fuseRanks } from "#src/rrf.ts";
import { matchText } from "#src/spans.ts";
import {
  keywordInstead,
  type NoVectorLeg,
  type ReadyVectorLeg,
  type VectorLeg,
} from "#src/vector-leg.ts";

const DEFAULT_LIMIT = 10;
/** Vector candidates read when a file filter applies (the spec's prefilter top 1,000). */
const FILTERED_CANDIDATES = 1000;
const BAD_LIMIT = aaError(
  "USER_INVALID_ARGUMENT",
  `The number of hits must be 1 to ${MAX_SEARCH_HITS}`,
);

/**
 * Hybrid search (BUILD-SPEC search pipeline steps 2 to 4): the keyword leg's top 100 (by bm25,
 * `match` as given) and the vector leg's top 100 (prefilter and exact rescore), fused with
 * reciprocal rank fusion (k = 60), each fused score weighted for quoted email text (#271), then
 * the top `limit`. The file filter applies to both legs
 * before fusion: the keyword leg filters in its query, and the vector leg reads up to 1,000
 * candidates and keeps the top 100 in the files asked for, so a filtered search still fills
 * `limit` when the files hold enough chunks. A hit's score is its fused score; its spans are
 * where the query's words are in its text, so a chunk the vector leg alone found may have none.
 */
export async function hybridSearch(
  store: EngagementStore,
  keyword: KeywordIndex,
  vector: ReadyVectorLeg,
  query: KeywordQuery,
  options: KeywordSearchOptions = {},
): Promise<Result<KeywordHit[]>> {
  const limit = options.limit ?? DEFAULT_LIMIT;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SEARCH_HITS) return err(BAD_LIMIT);
  const keywordHits = await keyword.search(query, { ...options, limit: MAX_SEARCH_HITS });
  if (!keywordHits.ok) return keywordHits;
  const vectorIds = await vectorChunks(store, vector, options.fileIds);
  if (!vectorIds.ok) return vectorIds;
  const known = new Map(keywordHits.value.map((hit) => [hit.chunk.id, hit]));
  const fused = fuseRanks([keywordHits.value.map((hit) => hit.chunk.id), vectorIds.value]);
  // Every fused candidate is weighted before the top `limit` are taken (#271).
  const rows = await contextsOf(
    store,
    fused.map((candidate) => candidate.id),
  );
  if (!rows.ok) return rows;
  const ranked = fused
    .map((candidate) => ({
      ...candidate,
      weighted: weightedScore(candidate.score, rows.value.get(candidate.id)),
    }))
    .sort((a, b) => b.weighted - a.weighted);
  const hits: KeywordHit[] = [];
  for (const { id: chunkId, score } of ranked) {
    if (hits.length === limit) break;
    const hit = await materialise(store, known, chunkId, query);
    if (!hit.ok) return hit;
    if (hit.value !== null)
      hits.push(withContext({ ...hit.value, score }, rows.value.get(chunkId)));
  }
  return ok(hits);
}

/** What a search found, and the leg as it turned out: as given, or why it was not used. */
export interface LegsFound<L> {
  readonly hits: KeywordHit[];
  readonly leg: L | NoVectorLeg;
}

/**
 * Searches with the vector leg when `leg` is ready, else (null: no embedding
 * model) with the keyword leg alone; also with
 * the keyword leg alone when an ingest or a rebuild took the index over since `leg` was made
 * ready (#302). The leg returned says which it was.
 */
export async function searchLegs<L extends VectorLeg | null>(
  store: EngagementStore,
  keyword: KeywordIndex,
  leg: L,
  query: KeywordQuery,
  options: KeywordSearchOptions = {},
): Promise<Result<LegsFound<L>>> {
  let used: L | NoVectorLeg = leg;
  if (leg?.ready) {
    const hits = await hybridSearch(store, keyword, leg, query, options);
    if (hits.ok) return ok({ hits: hits.value, leg });
    const instead = keywordInstead(hits.error, leg.embedded);
    if (!instead.ok) return instead;
    used = instead.value;
  }
  const hits = await keyword.search(query, options);
  return hits.ok ? ok({ hits: hits.value, leg: used }) : hits;
}

/**
 * The vector leg's top 100 chunk ids, nearest first; with `fileIds`, the top 100 of the 1,000
 * nearest that are in those files (only each chunk's file id is read, never its text).
 */
async function vectorChunks(
  store: EngagementStore,
  vector: ReadyVectorLeg,
  fileIds: readonly EvidenceFileId[] | undefined,
): Promise<Result<ChunkId[]>> {
  const limit = fileIds === undefined ? MAX_SEARCH_HITS : FILTERED_CANDIDATES;
  const found = await vector.index.search(vector.embedding, { limit, expected: vector.expected });
  if (!found.ok) return found;
  if (fileIds === undefined) return ok(found.value.map((hit) => hit.chunkId));
  const files = new Set<string>(fileIds);
  const chunks = await store.listFields(CHUNKS_TABLE, ["id", "fileId"]);
  if (!chunks.ok) return chunks;
  const inFiles = new Set(chunks.value.filter((c) => files.has(c.fileId)).map((c) => c.id));
  const kept = found.value.filter((hit) => inFiles.has(hit.chunkId));
  return ok(kept.slice(0, MAX_SEARCH_HITS).map((hit) => hit.chunkId));
}

/** The chunk as the keyword leg found it, or decrypted now with the query's words marked. */
async function materialise(
  store: EngagementStore,
  known: ReadonlyMap<ChunkId, KeywordHit>,
  chunkId: ChunkId,
  query: KeywordQuery,
): Promise<Result<KeywordHit | null>> {
  const found = known.get(chunkId);
  if (found !== undefined) return ok(found);
  const chunk = await store.get(CHUNKS_TABLE, chunkId);
  if (!chunk.ok) return chunk;
  if (chunk.value === null) return ok(null);
  const { spans } = matchText(chunk.value.text, query, "any");
  return ok({ chunk: chunk.value, score: 0, spans });
}
