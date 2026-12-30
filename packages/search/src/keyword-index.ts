import {
  aaError,
  type Chunk,
  type ChunkId,
  contextualText,
  createLimiter,
  type EvidenceFileId,
  err,
  type Limiter,
  MAX_SEARCH_HITS,
  ok,
  type Result,
  type SearchBackend,
  type SearchMatch,
  sharedPer,
  type TextSpan,
} from "@aa/core";
import {
  type BlindedToken,
  blindToken,
  deriveIndexKey,
  type EngagementSession,
  heldUntilLock,
  type IndexKey,
} from "@aa/crypto";
import {
  CHUNK_CONTEXTS_TABLE,
  CHUNKS_TABLE,
  type EngagementStore,
  type IndexEntry,
} from "@aa/store";
import { contextsOf, topSettled, weightedScore, withContexts } from "#src/contexts.ts";
import { type KeywordQuery, queryTokens } from "#src/query.ts";
import { matchText } from "#src/spans.ts";
import { tokenise } from "#src/tokenise.ts";

/**
 * One keyword hit: the chunk (its text decrypted), its bm25 score, the matched spans in its text,
 * and its context header when it has one (#272), which the model reads as span metadata.
 */
export interface KeywordHit {
  readonly chunk: Chunk;
  readonly score: number;
  readonly spans: readonly TextSpan[];
  readonly context?: string | undefined;
}

export interface KeywordSearchOptions {
  /** How many hits: 1 to `MAX_SEARCH_HITS`, 10 by default. */
  readonly limit?: number | undefined;
  /** `all` (default) or `any` of the query's terms and phrases. */
  readonly match?: SearchMatch | undefined;
  /** Only chunks of these evidence files. */
  readonly fileIds?: readonly EvidenceFileId[] | undefined;
}

export interface SyncOptions {
  /** Chunks decrypted and indexed per transaction; 64 by default (BUILD-SPEC batch size). */
  readonly batchSize?: number | undefined;
}

/**
 * The keyword leg of search over one unlocked engagement (P3-T1). Holds the engagement's index
 * key, HKDF(DK, `index/tokens`), until the session that opened it locks: the key is dropped then,
 * and every call is USER_ENGAGEMENT_LOCKED.
 */
export interface KeywordIndex {
  readonly backend: SearchBackend;
  /**
   * Indexes every chunk not yet in the index (ingested since the last sync, or all of them after
   * the backend changed), a batch at a time: each chunk is decrypted, tokenised and its tokens
   * blinded, and only the blinded tokens are stored. Returns how many chunks it indexed.
   */
  sync(options?: SyncOptions): Promise<Result<number>>;
  /**
   * The best chunks for `query`, by bm25, with the matched spans in each. Phrases are checked in
   * the decrypted text (the index keeps no positions), reading further down the ranking until
   * `limit` hits are found or the index has no more candidates, so a phrase of common words never
   * loses a real hit below a cut-off (#127).
   */
  search(query: KeywordQuery, options?: KeywordSearchOptions): Promise<Result<KeywordHit[]>>;
}

const DEFAULT_LIMIT = 10;
const DEFAULT_BATCH = 64;
/** Candidates read per page when phrases must be checked in the text (the spec's top 100). */
const PHRASE_PAGE = 100;
/** Blinded tokens kept per sync, so a word is blinded once; cleared when full. */
const BLIND_CACHE_SIZE = 65_536;

const BAD_LIMIT = aaError(
  "USER_INVALID_ARGUMENT",
  `The number of hits must be 1 to ${MAX_SEARCH_HITS}`,
);
const BAD_BATCH = aaError("USER_INVALID_ARGUMENT", "The batch size must be a positive integer");

/** One sync at a time per store: two would both index the same new chunks (#302). */
const syncTurns = sharedPer<EngagementStore, Limiter>(createLimiter);

/** Blinds tokens with `key`, remembering each word's blinded form. */
function blinder(key: IndexKey) {
  const cache = new Map<string, BlindedToken>();
  return async (token: string): Promise<Result<BlindedToken>> => {
    const cached = cache.get(token);
    if (cached !== undefined) return ok(cached);
    const blinded = await blindToken(key, token);
    if (!blinded.ok) return blinded;
    if (cache.size >= BLIND_CACHE_SIZE) cache.clear();
    cache.set(token, blinded.value);
    return blinded;
  };
}

async function blindAll(
  blind: ReturnType<typeof blinder>,
  tokens: readonly string[],
): Promise<Result<BlindedToken[]>> {
  const out: BlindedToken[] = [];
  for (const token of tokens) {
    const blinded = await blind(token);
    if (!blinded.ok) return blinded;
    out.push(blinded.value);
  }
  return ok(out);
}

async function indexBatch(
  store: EngagementStore,
  blind: ReturnType<typeof blinder>,
  ids: readonly ChunkId[],
): Promise<Result<number>> {
  const entries: IndexEntry[] = [];
  const contexts = await contextsOf(store, ids);
  if (!contexts.ok) return contexts;
  for (const id of ids) {
    const chunk = await store.get(CHUNKS_TABLE, id);
    if (!chunk.ok) return chunk;
    if (chunk.value === null) continue;
    const text = contextualText(chunk.value.text, contexts.value.get(id)?.context);
    const tokens = await blindAll(
      blind,
      tokenise(text).map((token) => token.text),
    );
    if (!tokens.ok) return tokens;
    entries.push({ chunkId: id, tokens: tokens.value });
  }
  const added = store.searchIndex.add(entries);
  return added.ok ? ok(entries.length) : added;
}

async function sync(store: EngagementStore, key: IndexKey, options: SyncOptions = {}) {
  const batch = options.batchSize ?? DEFAULT_BATCH;
  if (!Number.isSafeInteger(batch) || batch < 1) return err(BAD_BATCH);
  const blind = blinder(key);
  let after: ChunkId | null = null;
  let indexed = 0;
  for (;;) {
    const ids = store.searchIndex.unindexedChunks(after, batch);
    if (!ids.ok) return ids;
    if (ids.value.length === 0) return ok(indexed);
    const added = await indexBatch(store, blind, ids.value);
    if (!added.ok) return added;
    indexed += added.value;
    after = ids.value.at(-1) ?? null;
  }
}

async function search(
  store: EngagementStore,
  key: IndexKey,
  query: KeywordQuery,
  options: KeywordSearchOptions = {},
): Promise<Result<KeywordHit[]>> {
  const limit = options.limit ?? DEFAULT_LIMIT;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SEARCH_HITS) return err(BAD_LIMIT);
  const match = options.match ?? "all";
  const tokens = await blindAll(blinder(key), queryTokens(query));
  if (!tokens.ok) return tokens;
  const page = query.phrases.length > 0 ? Math.max(limit, PHRASE_PAGE) : limit;
  // Candidates are read past `limit` until the quoted weight can no longer change the top
  // `limit` (or `MAX_SEARCH_HITS` more were read), and cut only after weighting (#271).
  const hits: KeywordHit[] = [];
  const weighted: number[] = [];
  let settled = false;
  for (let offset = 0; !settled; offset += page) {
    const ranked = store.searchIndex.query({
      tokens: tokens.value,
      match,
      limit: page,
      offset,
      fileIds: options.fileIds,
    });
    if (!ranked.ok) return ranked;
    for (const { chunkId, score } of ranked.value) {
      settled = hits.length >= limit + MAX_SEARCH_HITS || topSettled(weighted, limit, score);
      if (settled) break;
      const chunk = await store.get(CHUNKS_TABLE, chunkId);
      if (!chunk.ok) return chunk;
      if (chunk.value === null) continue;
      const context = await store.get(CHUNK_CONTEXTS_TABLE, chunkId);
      if (!context.ok) return context;
      const found = matchText(chunk.value.text, query, match, context.value?.context);
      if (!found.hit) continue;
      hits.push({ chunk: chunk.value, score, spans: found.spans });
      weighted.push(weightedScore(score, context.value));
    }
    if (ranked.value.length < page) break;
  }
  const ranked = await withContexts(store, hits);
  return ranked.ok ? ok(ranked.value.slice(0, limit)) : ranked;
}

/** The keyword index of `store`, whose engagement `session` has unlocked. */
export async function openKeywordIndex(
  store: EngagementStore,
  session: EngagementSession,
): Promise<Result<KeywordIndex>> {
  const root = session.rootKey();
  if (!root.ok) return root;
  const derived = await deriveIndexKey(root.value);
  if (!derived.ok) return derived;
  const indexKey = heldUntilLock(session, derived.value);
  return ok({
    backend: store.searchIndex.backend,
    sync: (options) =>
      syncTurns(store).run(async () => {
        const key = indexKey();
        return key.ok ? sync(store, key.value, options) : key;
      }),
    async search(query, options) {
      const key = indexKey();
      return key.ok ? search(store, key.value, query, options) : key;
    },
  });
}
