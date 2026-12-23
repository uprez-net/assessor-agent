import { z } from "zod";
import type { ModelProvider } from "#src/constants.ts";
import type { ModelName } from "#src/schemas/model-provider.ts";

/**
 * Embedding profiles (#268, decision 0011): how each embedding model family wants its text, and
 * whether its vectors may be shortened. A query and a document are embedded with the family's own
 * prefixes (a wrong one measurably hurts recall); only a Matryoshka-trained model is cut to
 * `EMBEDDING_DIMENSIONS`, any other is stored whole. The profile id goes in the vector index
 * header, so a change of family or prefix is noticed and the index rebuilt, never mixed.
 */

export const EmbeddingProfileId = z.enum([
  "qwen3-embedding",
  "bge-en",
  "nomic-embed",
  "e5",
  "e5-instruct",
  "openai-text-embedding-3",
  "gemini-embedding",
  "generic",
]);
export type EmbeddingProfileId = z.infer<typeof EmbeddingProfileId>;

export interface EmbeddingProfile {
  readonly id: EmbeddingProfileId;
  /** Put before a search query. */
  readonly queryPrefix: string;
  /** Put before each document chunk. */
  readonly documentPrefix: string;
  /** Trained so that its first components alone are a good, shorter embedding. */
  readonly matryoshka: boolean;
  /**
   * The model takes the OpenAI `dimensions` request field, so a provider that forwards it
   * (`embeddingDimensions` in the provider registry) returns the shortened vector itself.
   */
  readonly dimensionsField: boolean;
}

/**
 * The task instruction an instruction-tuned model (Qwen3-Embedding, the E5 `-instruct` models)
 * expects before a query; their documents go as they are.
 */
const INSTRUCT_QUERY =
  "Instruct: Given a question about an IRAP assessment, retrieve the evidence passages that answer it\nQuery: ";

const profile = (
  id: EmbeddingProfileId,
  queryPrefix: string,
  documentPrefix: string,
  matryoshka: boolean,
  dimensionsField = false,
): EmbeddingProfile =>
  Object.freeze({ id, queryPrefix, documentPrefix, matryoshka, dimensionsField });

export const EMBEDDING_PROFILES: Readonly<Record<EmbeddingProfileId, EmbeddingProfile>> =
  Object.freeze({
    "qwen3-embedding": profile("qwen3-embedding", INSTRUCT_QUERY, "", true, true),
    // bge v1.5 English models; bge-m3 takes no instruction and is generic.
    "bge-en": profile(
      "bge-en",
      "Represent this sentence for searching relevant passages: ",
      "",
      false,
    ),
    // nomic-embed-text: v1.5 is Matryoshka-trained but v1 is not, so both are stored whole.
    "nomic-embed": profile("nomic-embed", "search_query: ", "search_document: ", false),
    e5: profile("e5", "query: ", "passage: ", false),
    // multilingual-e5-large-instruct and e5-mistral-7b-instruct: an instruction, no `passage: `.
    "e5-instruct": profile("e5-instruct", INSTRUCT_QUERY, "", false),
    "openai-text-embedding-3": profile("openai-text-embedding-3", "", "", true, true),
    // Gemini takes no prefix; its task type is not part of the OpenAI-compatible request.
    "gemini-embedding": profile("gemini-embedding", "", "", true, true),
    generic: profile("generic", "", "", false),
  });

/** Which family a model id belongs to, provider prefix and case aside; the first match wins. */
const FAMILIES: readonly (readonly [RegExp, EmbeddingProfileId])[] = [
  [/qwen3[-_]?embedding/i, "qwen3-embedding"],
  [/(^|[/:-])bge-(small|base|large)-en/i, "bge-en"],
  [/nomic-embed-text/i, "nomic-embed"],
  [/(^|[/:-])(multilingual-)?e5-[\w.-]*instruct/i, "e5-instruct"],
  [/(^|[/:-])(multilingual-)?e5-/i, "e5"],
  [/text-embedding-3-(small|large)/i, "openai-text-embedding-3"],
  [/gemini-embedding/i, "gemini-embedding"],
];

/** The profile of an embedding model, by its id; `generic` (no prefix, stored whole) if unknown. */
export function embeddingProfileFor(model: string): EmbeddingProfile {
  const id = FAMILIES.find(([pattern]) => pattern.test(model))?.[1] ?? "generic";
  return EMBEDDING_PROFILES[id];
}

/**
 * The embeddings model offered first for each hosted provider that serves embeddings (#267):
 * the one the setup questions pick unless the assessor chooses another from the provider's list.
 * Local servers have none: they offer what they have loaded. Anthropic serves no embeddings.
 */
export const DEFAULT_EMBEDDING_MODEL: Readonly<Partial<Record<ModelProvider, ModelName>>> =
  Object.freeze({
    openai: "text-embedding-3-small",
    gemini: "gemini-embedding-001",
    openrouter: "openai/text-embedding-3-small",
    "vercel-gateway": "openai/text-embedding-3-small",
  });
