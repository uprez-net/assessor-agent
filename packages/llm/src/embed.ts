import {
  aaError,
  EMBEDDING_DIMENSIONS,
  type EmbedReply,
  type EmbedRequest,
  embeddingProfileFor,
  err,
  MAX_EMBED_TEXTS,
  type ModelEndpoint,
  ModelServerText,
  ok,
  type Result,
} from "@aa/core";
import type { OpenAI } from "openai/client";
import { z } from "zod";
import type { Observed } from "#src/call.ts";
import { ReplyShapeError } from "#src/failure.ts";
import { providerProfile } from "#src/provider-registry.ts";

/**
 * The OpenAI `/v1/embeddings` wire format: the request for an `EmbedRequest`, and the reply
 * checked with zod before any field is read, since a model server is not trusted to send the
 * shape its types promise.
 */

/** The longest vector a reply may carry; larger is a reply we refuse to hold. */
export const MAX_EMBEDDING_LENGTH = 8192;

const BAD_TEXTS = aaError(
  "USER_INVALID_ARGUMENT",
  `An embedding request has 1 to ${MAX_EMBED_TEXTS} texts, none of them empty`,
);

/** Ok when `request` has 1 to `MAX_EMBED_TEXTS` non-empty texts. */
export function checkEmbedRequest(request: EmbedRequest): Result<void> {
  const { texts } = request;
  const valid =
    Array.isArray(texts) &&
    texts.length > 0 &&
    texts.length <= MAX_EMBED_TEXTS &&
    texts.every((text) => typeof text === "string" && text.length > 0);
  return valid ? ok(undefined) : err(BAD_TEXTS);
}

/**
 * The reply as servers send it. `model` and `usage` may be missing (Gemini's OpenAI-compatible
 * endpoint sends neither), and so may `index`: the vectors are then taken in the order they came,
 * which is the order of the texts.
 */
const WireEmbeddings = z.object({
  model: z.unknown().optional(),
  data: z
    .array(
      z.object({
        index: z.int().nonnegative().optional(),
        embedding: z.array(z.number().refine(Number.isFinite)).min(1).max(MAX_EMBEDDING_LENGTH),
      }),
    )
    .min(1),
  usage: z.object({ prompt_tokens: z.int().nonnegative() }).nullish().catch(null),
});
type WireEmbeddings = z.infer<typeof WireEmbeddings>;

/** One vector per text, in the request's order, all of one length; else throws why not. */
function orderedVectors(wire: WireEmbeddings, count: number): Float32Array[] {
  if (wire.data.length !== count) {
    throw new ReplyShapeError(`${wire.data.length} embeddings came back for ${count} texts`);
  }
  const vectors = new Array<Float32Array | undefined>(count);
  for (const [position, { index = position, embedding }] of wire.data.entries()) {
    if (index >= count || vectors[index] !== undefined) {
      throw new ReplyShapeError("an embedding index is repeated or out of range");
    }
    vectors[index] = Float32Array.from(embedding);
  }
  const length = vectors[0]?.length;
  if (!vectors.every((vector) => vector !== undefined && vector.length === length)) {
    throw new ReplyShapeError("the embeddings are not all of one length");
  }
  return vectors as Float32Array[];
}

/**
 * The `dimensions` an embeddings request asks for (#268, decision 0011): the stored length, for a
 * Matryoshka model whose profile takes the field, at a provider that forwards it; else none, and
 * the server's full vector is shortened (or kept whole) when it is stored.
 */
export function dimensionsFor(
  endpoint: Pick<ModelEndpoint, "provider" | "model">,
): number | undefined {
  const profile = embeddingProfileFor(endpoint.model);
  const asks = profile.matryoshka && profile.dimensionsField;
  return asks && providerProfile(endpoint.provider).embeddingDimensions
    ? EMBEDDING_DIMENSIONS
    : undefined;
}

export interface Embedded extends Observed {
  readonly reply: EmbedReply;
}

/**
 * One embeddings attempt. Floats are asked for explicitly (the openai client otherwise asks for
 * base64 and decodes it itself). A reply that is not one finite vector per text, all of one
 * length, throws why, so the call records it as `invalid_reply` and its error says what was wrong.
 */
export async function embedAttempt(
  client: OpenAI,
  endpoint: Pick<ModelEndpoint, "provider" | "model">,
  texts: readonly string[],
  signal: AbortSignal,
): Promise<Embedded> {
  const { model } = endpoint;
  const dimensions = dimensionsFor(endpoint);
  const raw = await client.embeddings.create(
    {
      model,
      input: [...texts],
      encoding_format: "float",
      ...(dimensions !== undefined && { dimensions }),
    },
    { signal },
  );
  const wire = WireEmbeddings.parse(raw);
  const vectors = orderedVectors(wire, texts.length);
  const serverModel = ModelServerText.safeParse(wire.model).data ?? null;
  const promptTokens = wire.usage?.prompt_tokens ?? null;
  return {
    reply: { vectors, serverModel, promptTokens },
    report: { serverModel, serverVersion: null, promptTokens, completionTokens: null },
    outcome: "ok",
  };
}
