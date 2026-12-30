import {
  aaError,
  CHUNK_CONTEXT_VERSION,
  EMBEDDING_PROFILES,
  type Embedder,
  type EmbeddingProfile,
  type EmbedRequest,
  embeddingProfileFor,
  err,
  MAX_STORED_DIMENSIONS,
  ok,
  type Result,
  type VectorIndexHeader,
} from "@aa/core";
import { INT8_SCALE, quantise, storedDimensions } from "#src/quantise.ts";

/** The index (or a reply) belongs to another embedding model, size or profile: rebuild it. */
export const INDEX_MISMATCH = aaError(
  "USER_CONFLICT",
  "The vector index was built with another embedding model or profile; run aa index rebuild",
);

/** An ingest or a rebuild beside a search has chunks left to embed (#302). */
export const INDEX_UPDATING = aaError(
  "USER_CONFLICT",
  "The vector index is being updated by an ingest or a rebuild",
);

/** A vector too wide to store whole, of a model that cannot be shortened safely. */
const tooWide = (model: string, length: number) =>
  aaError(
    "USER_INVALID_ARGUMENT",
    `The embeddings model ${model} gives ${length}-dimension vectors and is not known to be Matryoshka-trained, so they cannot be shortened without losing meaning, and the index stores at most ${MAX_STORED_DIMENSIONS}; choose another embeddings model (aa model set embeddings)`,
  );

/**
 * The header an embedding of this length from `model` (as configured) and `serverModel` (as the
 * server reported) gives: the model's embedding profile decides the stored dimensions, and is
 * recorded with the chunk-context version, so a change of either is noticed.
 */
export function headerFor(
  model: string,
  serverModel: string | null,
  length: number,
): Result<VectorIndexHeader> {
  const profile = embeddingProfileFor(model);
  const dimensions = storedDimensions(length, profile.matryoshka);
  if (dimensions === null) return err(tooWide(model, length));
  return ok({
    model,
    serverModel,
    dimensions,
    quantisation: "int8",
    profile: profile.id,
    chunkContext: CHUNK_CONTEXT_VERSION,
  });
}

/** True when two headers describe the same model, server model, size, profile and context. */
export const sameHeader = (a: VectorIndexHeader, b: VectorIndexHeader): boolean =>
  a.model === b.model &&
  a.serverModel === b.serverModel &&
  a.dimensions === b.dimensions &&
  a.quantisation === b.quantisation &&
  a.profile === b.profile &&
  a.chunkContext === b.chunkContext;

/** The profile a header was built with; an index from before profiles has none. */
export const profileOf = (header: VectorIndexHeader): EmbeddingProfile | null =>
  header.profile === undefined ? null : EMBEDDING_PROFILES[header.profile];

/**
 * Embeds documents with the profile's document prefix (none for most models; BUILD-SPEC search
 * pipeline step 3, decision 0011), up to `MAX_EMBED_TEXTS` at once, and quantises each to the
 * stored form of `expected`. A reply of another model, size or profile is INDEX_MISMATCH.
 */
export async function embedDocuments(
  embedder: Embedder,
  expected: VectorIndexHeader,
  request: EmbedRequest,
): Promise<Result<Int8Array<ArrayBuffer>[]>> {
  const profile = profileOf(expected);
  if (profile === null) return err(INDEX_MISMATCH);
  const texts = request.texts.map((text) => `${profile.documentPrefix}${text}`);
  const reply = await embedder.embed({ ...request, texts });
  if (!reply.ok) return reply;
  const length = reply.value.vectors[0]?.length ?? 0;
  const got = headerFor(expected.model, reply.value.serverModel, length);
  if (!got.ok) return got;
  if (!sameHeader(got.value, expected)) return err(INDEX_MISMATCH);
  return ok(reply.value.vectors.map((vector) => quantise(vector, expected.dimensions)));
}

/**
 * The cosine similarity, -1 to 1, of a unit query vector (`unitVector`) and the int8 vector of
 * `unit.length` components that starts at `at` in `vectors`.
 */
export function int8Similarity(unit: Float32Array, vectors: Int8Array, at = 0): number {
  let dot = 0;
  for (let d = 0; d < unit.length; d += 1) dot += (unit[d] ?? 0) * (vectors[at + d] ?? 0);
  return dot / INT8_SCALE;
}
