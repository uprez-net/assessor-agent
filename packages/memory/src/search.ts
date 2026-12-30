import {
  aaError,
  type Embedder,
  err,
  type KeywordOnlyReason,
  MAX_SEARCH_HITS,
  type MemoryHit,
  type ModelName,
  ok,
  type Result,
  type SearchMatch,
  type SearchMode,
} from "@aa/core";
import { embedQuery, fuseRanks, type KeywordQuery, keywordReason, matchText } from "@aa/search";
import type { EngagementStore } from "@aa/store";
import { listMemory, type MemoryFilter } from "#src/items.ts";
import { rankByKeyword } from "#src/keyword.ts";
import { rankByVector, syncMemoryVectors } from "#src/vectors.ts";

/** The embedding model to search with, or why there is none (said in the output). */
export type MemoryEmbedding =
  | { readonly embedder: Embedder; readonly model: ModelName }
  | { readonly reason: KeywordOnlyReason };

export interface MemorySearchRequest {
  readonly query: KeywordQuery;
  /** The text to embed for the vector leg: what the assessor typed, or a control's statement. */
  readonly text: string;
  readonly limit?: number | undefined;
  readonly match?: SearchMatch | undefined;
  readonly filter?: MemoryFilter | undefined;
}

/** Which legs ran (and, keyword alone, why), how many items were embedded, and the hits. */
export interface MemorySearchResult {
  readonly mode: SearchMode;
  readonly keywordOnly?: KeywordOnlyReason;
  readonly embedded: number;
  readonly hits: MemoryHit[];
}

const DEFAULT_LIMIT = 10;
const BAD_LIMIT = aaError(
  "USER_INVALID_ARGUMENT",
  `The number of hits must be 1 to ${MAX_SEARCH_HITS}`,
);

const keywordOnly = (reason: KeywordOnlyReason, hits: MemoryHit[]): MemorySearchResult => ({
  mode: "keyword",
  keywordOnly: reason,
  embedded: 0,
  hits,
});

/**
 * Searches the engagement's memory (BUILD-SPEC search pipeline, for memory items): the keyword
 * leg's bm25 ranking and, with an embedding model, the vector leg's cosine ranking of every
 * item, fused with RRF (k = 60), then the top `limit`. Items new or edited since the last search
 * are embedded first. An embedding model that cannot be reached, or that changed during the
 * search, leaves the keyword leg alone, and the result says why; any other error fails.
 */
export async function searchMemory(
  store: EngagementStore,
  embedding: MemoryEmbedding,
  request: MemorySearchRequest,
): Promise<Result<MemorySearchResult>> {
  const limit = request.limit ?? DEFAULT_LIMIT;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SEARCH_HITS) return err(BAD_LIMIT);
  const match = request.match ?? "all";
  const items = await listMemory(store, request.filter);
  if (!items.ok) return items;
  const keyword = rankByKeyword(items.value, request.query, match);
  const top = keyword.slice(0, limit).map(({ item, score, spans }) => ({
    item,
    score,
    spans: [...spans],
  }));
  if ("reason" in embedding) return ok(keywordOnly(embedding.reason, top));
  const asked = await embedQuery(embedding.embedder, embedding.model, request.text);
  if (!asked.ok) {
    const reason = keywordReason(asked.error);
    return reason === null ? asked : ok(keywordOnly(reason, top));
  }
  const { embedding: vector, expected } = asked.value;
  const synced = await syncMemoryVectors(store, embedding.embedder, expected, items.value);
  if (!synced.ok) {
    const reason = keywordReason(synced.error);
    return reason === null ? synced : ok(keywordOnly(reason, top));
  }
  const byVector = rankByVector(items.value, synced.value.vectors, vector, expected.dimensions);
  const known = new Map(items.value.map((item) => [item.id, item]));
  const fused = fuseRanks([
    keyword.slice(0, MAX_SEARCH_HITS).map(({ item }) => item.id),
    byVector.slice(0, MAX_SEARCH_HITS).map(({ item }) => item.id),
  ]);
  const hits: MemoryHit[] = [];
  for (const { id, score } of fused.slice(0, limit)) {
    const item = known.get(id);
    if (item !== undefined) {
      hits.push({ item, score, spans: matchText(item.text, request.query, "any").spans });
    }
  }
  return ok({ mode: "hybrid", embedded: synced.value.embedded, hits });
}
