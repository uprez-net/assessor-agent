import { z } from "zod";
import { ModelFacts } from "#src/schemas/model-facts.ts";
import { ModelName, type ModelRole } from "#src/schemas/model-provider.ts";
import { terminalText } from "#src/terminal-text.ts";

/**
 * What a model server or hosted provider says about one of its models (#264, #265), so a picker
 * can offer only the models that fit a role and the client can respect a model's own limits.
 * Nothing here is client data: it is the provider's catalogue, read through `packages/llm`.
 */

/**
 * A name or label from a provider's list, made safe to print: control, format and line-breaking
 * characters and line breaks folded to single spaces, and capped. A provider is not trusted to
 * send printable text.
 */
export const CatalogueText = z
  .string()
  .transform((text) => terminalText(text).replace(/\s+/g, " ").trim().slice(0, 120))
  .pipe(z.string().min(1));
export type CatalogueText = z.infer<typeof CatalogueText>;

/** What a model is for, as the provider says or as its id shows. */
export const ModelKind = z.enum([
  "chat",
  "reasoning",
  "embedding",
  "rerank",
  "image",
  "audio",
  "moderation",
  "other",
]);
export type ModelKind = z.infer<typeof ModelKind>;

/** The kinds each role accepts: a chat model may reason; embeddings need an embedding model. */
export const ROLE_KINDS: Readonly<Record<ModelRole, readonly ModelKind[]>> = Object.freeze({
  chat: ["chat", "reasoning"],
  embeddings: ["embedding"],
});

/**
 * One model of a provider's list. `source` is `listed` when the provider gave the kind itself and
 * `inferred` when it was classified from the id. `loaded` is a local server's own report of
 * whether the model is in memory now (llama-server's router mode, Ollama's `/api/ps`).
 * `released` is a Unix time in seconds, used only to sort newer models first.
 */
/** The facts a list gives per model; a server's slots are the catalogue's, not a model's. */
const ListedFacts = ModelFacts.omit({ serverSlots: true });

export const ModelInfo = z.strictObject({
  id: ModelName,
  displayName: CatalogueText.optional(),
  kind: ModelKind,
  source: z.enum(["listed", "inferred"]),
  ...ListedFacts.shape,
  loaded: z.boolean().optional(),
  parameters: CatalogueText.optional(),
  quantisation: CatalogueText.optional(),
  sizeBytes: z.int().nonnegative().optional(),
  released: z.int().nonnegative().optional(),
});
export type ModelInfo = z.infer<typeof ModelInfo>;

/** A provider's list: its models, and the parallel request slots a local server reports. */
export const ModelCatalogue = z.strictObject({
  models: z.array(ModelInfo),
  slots: z.int().positive().max(1024).optional(),
});
export type ModelCatalogue = z.infer<typeof ModelCatalogue>;

/** True when `model` is of a kind `role` accepts. */
export const fitsRole = (model: Pick<ModelInfo, "kind">, role: ModelRole): boolean =>
  ROLE_KINDS[role].includes(model.kind);

/** The models of `catalogue` that fit `role`, in the catalogue's order. */
export const modelsForRole = (models: readonly ModelInfo[], role: ModelRole): ModelInfo[] =>
  models.filter((model) => fitsRole(model, role));

/**
 * The facts of `model` worth recording with the endpoint, with the parallel slots its server
 * reports, or undefined when there are none.
 */
export function factsOf(model: ModelInfo, serverSlots?: number): ModelFacts | undefined {
  const facts = ModelFacts.parse({
    ...Object.fromEntries(
      Object.keys(ListedFacts.shape).flatMap((key) => {
        const value = model[key as keyof typeof ListedFacts.shape];
        return value === undefined ? [] : [[key, value]];
      }),
    ),
    ...(serverSlots !== undefined && { serverSlots }),
  });
  return Object.keys(facts).length === 0 ? undefined : facts;
}
