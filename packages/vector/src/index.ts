/**
 * @aa/vector: encrypted vector shards, prefilter, rescore (P3-T2). `openVectorIndex` embeds an
 * engagement's chunks through the configured embedding model (`Embedder`, from `@aa/llm`),
 * stores them as int8 vectors in shards sealed under the vector key, and searches them: a 1-bit
 * Hamming prefilter over the sign codes held in memory, then an exact rescore of the candidates'
 * int8 vectors, decrypting only the shards that hold one.
 */
export {
  embedDocuments,
  headerFor,
  INDEX_MISMATCH,
  INDEX_UPDATING,
  int8Similarity,
  sameHeader,
} from "#src/embed.ts";
export { unitVector } from "#src/quantise.ts";
export {
  openVectorIndex,
  type SyncOptions,
  type VectorHit,
  type VectorIndex,
  type VectorSearchOptions,
} from "#src/vector-index.ts";
