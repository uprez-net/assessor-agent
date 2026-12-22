import type { ModelProvider } from "#src/constants.ts";
import type { ModelName } from "#src/schemas/model-provider.ts";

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
