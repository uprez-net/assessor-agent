import {
  type ApiKey,
  ModelCatalogue,
  type ModelEndpoint,
  ModelInfo,
  type ModelProvider,
  ok,
  type Result,
} from "@aa/core";
import { allowEndpoint } from "#src/allow-list.ts";
import {
  readAnthropic,
  readGemini,
  readOpenRouter,
  readVercelGateway,
} from "#src/catalogue/hosted-lists.ts";
import { readLlamaServer, readOllama } from "#src/catalogue/local-servers.ts";
import { type Draft, type DraftModel, readOpenAiList } from "#src/catalogue/openai-list.ts";
import { type CatalogueReader, catalogueReader } from "#src/catalogue/reader.ts";
import { PROBE_TIMEOUT_MS, type ProbeOptions } from "#src/probe.ts";
import { providerProfile } from "#src/provider-registry.ts";

/** The most models one listing returns; a provider offering more is cut after sorting. */
export const MAX_LISTED_MODELS = 500;

/** How long a listing may take: a few requests, some per model on Ollama. */
const CATALOGUE_TIMEOUT_MS = 2 * PROBE_TIMEOUT_MS;

export interface ListModelsOptions extends ProbeOptions {
  /** The key the provider wants for its listing, or null (local servers need none). */
  readonly apiKey: ApiKey | null;
}

/** One adapter per provider; the registry's providers all have one. */
const ADAPTERS: Readonly<
  Record<ModelProvider, (reader: CatalogueReader) => Promise<Result<Draft>>>
> = {
  "llama-cpp": readLlamaServer,
  ollama: readOllama,
  vllm: readOpenAiList,
  openai: readOpenAiList,
  anthropic: readAnthropic,
  gemini: readGemini,
  openrouter: readOpenRouter,
  "vercel-gateway": readVercelGateway,
  "openai-compatible": readOpenAiList,
};

/** Chat models first, then embeddings, then the rest, which no role takes. */
const KIND_RANK: Readonly<Record<ModelInfo["kind"], number>> = {
  chat: 0,
  reasoning: 0,
  embedding: 1,
  rerank: 2,
  image: 2,
  audio: 2,
  moderation: 2,
  other: 2,
};

/**
 * The order a picker shows: by kind, then a loaded local model first, then newer, then larger
 * context, then by id, so the most useful choices lead.
 */
export function compareModels(a: ModelInfo, b: ModelInfo): number {
  return (
    KIND_RANK[a.kind] - KIND_RANK[b.kind] ||
    Number(b.loaded === true) - Number(a.loaded === true) ||
    (b.released ?? 0) - (a.released ?? 0) ||
    (b.contextWindow ?? 0) - (a.contextWindow ?? 0) ||
    a.id.localeCompare(b.id)
  );
}

/** Drops undefined fields, so an absent value never fails the strict schema. */
const defined = (model: DraftModel) =>
  Object.fromEntries(Object.entries(model).filter(([, value]) => value !== undefined));

/** The adapter's models checked with `ModelInfo` (odd entries dropped), once each, sorted, capped. */
export function catalogueOf(draft: Draft): ModelCatalogue {
  const seen = new Map<string, ModelInfo>();
  for (const model of draft.models) {
    const parsed = ModelInfo.safeParse({ source: "inferred", ...defined(model) });
    if (parsed.success && !seen.has(parsed.data.id)) seen.set(parsed.data.id, parsed.data);
  }
  const models = [...seen.values()].sort(compareModels).slice(0, MAX_LISTED_MODELS);
  return ModelCatalogue.parse({ models, ...(draft.slots !== undefined && { slots: draft.slots }) });
}

/**
 * What an endpoint offers, for the model pickers of `aa init`, `aa model set`, the TUI and the
 * desktop (#264, #265): each model's kind, limits and request options as far as the provider
 * says, through the same allow-list and transport as every model call (hosted endpoints only
 * when allowed, redirects refused, certificates always checked). No evidence is sent; the key,
 * when given, goes only in the provider's auth header.
 */
export async function listModelInfo(
  endpoint: Pick<ModelEndpoint, "provider" | "baseUrl">,
  options: ListModelsOptions,
): Promise<Result<ModelCatalogue>> {
  const carriesKey = options.apiKey !== null;
  const allowed = allowEndpoint(options.policy, endpoint, options.env, carriesKey);
  if (!allowed.ok) return allowed;
  const reader = catalogueReader({
    allowed: allowed.value,
    apiKey: options.apiKey,
    auth: providerProfile(endpoint.provider).auth,
    timeoutMs: options.timeoutMs ?? CATALOGUE_TIMEOUT_MS,
  });
  const draft = await ADAPTERS[endpoint.provider](reader);
  return draft.ok ? ok(catalogueOf(draft.value)) : draft;
}
