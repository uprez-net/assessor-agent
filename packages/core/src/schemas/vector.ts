import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { decodedLength } from "#src/base64.ts";
import { EmbeddingProfileId } from "#src/embedding-profiles.ts";
import { MemoryItemId } from "#src/ids.ts";
import { ModelServerText } from "#src/schemas/audit-model-call.ts";
import { ModelName } from "#src/schemas/model-provider.ts";
import { Count } from "#src/schemas/records.ts";
import { MAX_STORED_DIMENSIONS } from "#src/search-index.ts";

/**
 * The vector index header (BUILD-SPEC, Vector store): which embedding model built the index, the
 * model name the server reported, the stored dimensions, the quantisation, the embedding profile
 * (prefixes and shortening, decision 0011) and the chunk-context version. Sealed under the vector
 * key with the shards. When any of them changes, search refuses the vector leg until
 * `aa index rebuild` re-embeds. An index built before v0.5.0 has no profile and never matches.
 */
export const VectorIndexHeader = z.strictObject({
  model: ModelName,
  serverModel: ModelServerText.nullable(),
  dimensions: z.int().positive().multipleOf(8).max(MAX_STORED_DIMENSIONS),
  quantisation: z.literal("int8"),
  profile: EmbeddingProfileId.optional(),
  chunkContext: z.int().nonnegative().optional(),
});
export type VectorIndexHeader = z.infer<typeof VectorIndexHeader>;

/**
 * The embedding of one revision of a memory item: int8 components as base64, of the model and
 * size `header` names. Sealed like the item; a vector of another revision or model is embedded
 * again at the next search.
 */
export const MemoryVector = z
  .strictObject({
    id: plaintextAtRest(MemoryItemId),
    revision: Count.positive(),
    header: VectorIndexHeader,
    vector: z.base64(),
  })
  .refine(
    (stored) => decodedLength(stored.vector) === stored.header.dimensions,
    "the vector has the header's dimensions",
  );
export type MemoryVector = z.infer<typeof MemoryVector>;
