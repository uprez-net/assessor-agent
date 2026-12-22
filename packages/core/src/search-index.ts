/**
 * Shared facts about the encrypted search index (BUILD-SPEC, Local index, memory and embedding
 * store): used by `crypto` to blind tokens and seal vector shards, and by `search` and `vector`.
 */

/** Vectors per encrypted shard (BUILD-SPEC, Encryption formats, Vectors). */
export const VECTOR_SHARD_CAPACITY = 4096;

/**
 * Dimensions a Matryoshka-trained embedding is shortened to before it is stored (its embedding
 * profile says whether it is; decision 0011). Any other embedding is stored whole.
 */
export const EMBEDDING_DIMENSIONS = 512;

/** The widest vector the index stores: a longer one that cannot be shortened is refused. */
export const MAX_STORED_DIMENSIONS = 4096;

/**
 * The version of the context put before each chunk's text when it is embedded (#272). Recorded in
 * the vector index header: a change re-embeds rather than mixing vectors of both forms. 1: the
 * chunk's context header (`ChunkContext`), a blank line, then its text.
 */
export const CHUNK_CONTEXT_VERSION = 1;

/**
 * What search and embeddings read for a chunk (#272): its context header, a blank line, then its
 * text; the text alone when it has no header. Quotes are checked against the text only.
 */
export const contextualText = (text: string, context: string | undefined): string =>
  context === undefined || context === "" ? text : `${context}\n\n${text}`;

/**
 * The one normal form of a search token, used both when indexing and when querying, so the same
 * word always blinds to the same value: lone surrogates become U+FFFD, then Unicode NFKC, then
 * lowercase, then NFKC again so the result is in NFKC whatever lowercasing did. Idempotent.
 * Splitting text into tokens is the tokeniser's job (`packages/search`), not this function's.
 * It lowercases but does not case-fold (German ß, Greek final sigma): decision 0006 keeps every
 * index written since v0.1.0 valid, since changing the form means re-indexing every engagement.
 */
export function normaliseToken(token: string): string {
  return token.toWellFormed().normalize("NFKC").toLowerCase().normalize("NFKC");
}

/** bm25's parameters, as FTS5 fixes them: every keyword ranking in the repo uses these. */
export const BM25_K1 = 1.2;
export const BM25_B = 0.75;
/** FTS5's floor for the idf of a token in over half the documents. */
const BM25_MIN_IDF = 1e-6;

/** bm25's idf as FTS5 computes it, for a token in `df` of `n` documents. */
export const bm25Idf = (n: number, df: number): number =>
  Math.max(Math.log((n - df + 0.5) / (df + 0.5)), BM25_MIN_IDF);

/** One token's bm25 term: `tf` times in a document of `length` tokens, average `avgLength`. */
export const bm25Term = (idf: number, tf: number, length: number, avgLength: number): number =>
  (idf * tf * (BM25_K1 + 1)) / (tf + BM25_K1 * (1 - BM25_B + (BM25_B * length) / avgLength));
