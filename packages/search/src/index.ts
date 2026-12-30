/**
 * @aa/search: tokeniser, blinded FTS, hybrid search, RRF fusion.
 *
 * P3-T3 re-exports the vector helpers engagement memory embeds and scores its items with.
 * P3-T2 adds the vector leg (`prepareVectorLeg`: embed the query, check and sync the vector
 * index of `@aa/vector`) and `hybridSearch`, which fuses the two legs with RRF; with no vector
 * leg, search runs the keyword leg alone and says why. P3-T1 gives the keyword leg. `tokenise` is the one tokeniser for indexing and querying;
 * `parseQuery` turns what the assessor typed into terms and phrases; `openKeywordIndex` indexes an
 * engagement's chunks as HMAC-blinded tokens (through `@aa/store`'s FTS5 or postings index) and
 * searches them, returning each hit's chunk, bm25 score and matched spans; `matchText` finds a
 * query's spans in any text; `excerptOf` makes a terminal-safe one-line excerpt of a hit, and `searchHit` the hit as
 * `aa search` reports it.
 */

// The vector helpers engagement memory needs (`@aa/memory` reaches `@aa/vector` through search).
export {
  embedDocuments,
  INDEX_MISMATCH,
  int8Similarity,
  sameHeader,
  unitVector,
} from "@aa/vector";
export { type EvidenceEmbedding, evidenceSearch, type SearchEvidence } from "#src/evidence.ts";
export { EXCERPT_CONTEXT, excerptOf } from "#src/excerpt.ts";
export { hybridSearch, searchLegs } from "#src/hybrid.ts";
export {
  type KeywordHit,
  type KeywordIndex,
  type KeywordSearchOptions,
  openKeywordIndex,
  type SyncOptions,
} from "#src/keyword-index.ts";
export { anyWordQuery, type KeywordQuery, parseQuery, queryTokens } from "#src/query.ts";
export { searchHit } from "#src/report.ts";
export { type Fused, fuseRanks, RRF_K } from "#src/rrf.ts";
export { matchText, type TextMatch } from "#src/spans.ts";
export { MAX_TOKEN_CHARS, type Token, tokenise } from "#src/tokenise.ts";
export {
  type EmbedOutcome,
  embedQuery,
  keywordReason,
  type NoVectorLeg,
  prepareVectorLeg,
  type ReadyVectorLeg,
  rebuildVectorIndex,
  syncVectorIndex,
  type VectorLeg,
} from "#src/vector-leg.ts";
