import {
  aaError,
  err,
  type ModelEndpoint,
  type ModelProvider,
  ok,
  PROVIDER_BASES,
  type ProviderBase,
  type Result,
} from "@aa/core";

/**
 * The provider registry (Amendment A1; decision 0002): one table, the single source of truth for
 * how each provider id is reached and which parts of the chat-completions request it takes.
 * Every provider is called through the same `openai` client at its OpenAI-compatible endpoint, so
 * nothing here is code: only data the one adapter reads. Decision 0002's `local` id is the three
 * local server ids (`llama-cpp`, `ollama`, `vllm`), which differ only in their usual port.
 */

/**
 * Where a provider's base URL comes from: `@aa/core`'s PROVIDER_BASES, so `aa init`, setup and the
 * desktop app's wizard show the same addresses this registry enforces.
 */
export type { ProviderBase };

/**
 * How the API key can be sent, one entry per style. Every provider's OpenAI-compatible endpoint
 * (Anthropic's, Gemini's and Azure OpenAI's v1 API included) takes it as
 * `Authorization: Bearer <key>`. A new style (such as `x-api-key`) is added here and in
 * `authHeaders`; the transport and redaction tests run over every entry (#114). `goog-api-key`
 * is only for Gemini's native model list (`x-goog-api-key`), which the model picker reads for
 * token limits (#264); every model call still goes to the OpenAI-compatible path as a bearer.
 */
export const AUTH_STYLES = ["bearer", "goog-api-key"] as const;
export type AuthStyle = (typeof AUTH_STYLES)[number];

/** Whether the provider serves `/v1/embeddings`: `if_offered` depends on the server. */
export type EmbeddingsSupport = "yes" | "no" | "if_offered";

/** The request field that caps the reply's length. */
export type MaxTokensField = "max_tokens" | "max_completion_tokens";

export interface ProviderProfile {
  readonly base: ProviderBase;
  /** The environment variable an assessor would usually keep the key in, or null for none. */
  readonly keyVariable: string | null;
  readonly auth: AuthStyle;
  readonly embeddings: EmbeddingsSupport;
  /**
   * True when the provider forwards the OpenAI `dimensions` field of an embeddings request, so a
   * Matryoshka model whose profile takes it returns the stored length itself (decision 0011).
   */
  readonly embeddingDimensions: boolean;
  /**
   * True when the provider honours `response_format: { type: "json_schema" }`. Otherwise it is
   * not sent: the schema goes in a JSON-only instruction instead (A1-T3, `#src/structured.ts`),
   * and the reply is still parsed with the zod schema and repaired once.
   */
  readonly jsonSchema: boolean;
  readonly maxTokensField: MaxTokensField;
  /** True when the provider takes `seed` (BUILD-SPEC: seed passed where the server supports it). */
  readonly seed: boolean;
  /**
   * True when the provider takes `temperature` 0 (BUILD-SPEC: temperature 0 by default). When
   * false it is not sent and the provider's own default applies.
   */
  readonly temperature: boolean;
}

/** A local server: the assessor's machine or LAN; it takes the whole OpenAI request shape. */
const localServer = (provider: ModelProvider): ProviderProfile => ({
  base: PROVIDER_BASES[provider],
  keyVariable: null,
  auth: "bearer",
  embeddings: "yes",
  embeddingDimensions: false,
  jsonSchema: true,
  maxTokensField: "max_tokens",
  seed: true,
  temperature: true,
});

/**
 * The registry. Hosted rows follow each provider's OpenAI-compatibility documentation, checked
 * again on 19 December 2026 (#114):
 * - `openai`: `max_tokens` is refused by its reasoning models, so `max_completion_tokens`, which
 *   every current chat model takes; `seed` and `json_schema` are supported.
 * - `anthropic`: its OpenAI SDK compatibility page ignores `seed`; `response_format` takes only
 *   `json_schema` with `strict: true`, under its structured-output schema rules, which refuse
 *   (HTTP 400) the length, size and number bounds our zod schemas carry, so the JSON-only
 *   instruction is used instead (owner decision on #128); Claude 4.7 and later models refuse a
 *   `temperature` below 1 (HTTP 400), so none is sent; no embeddings endpoint.
 * - `gemini`: supports `json_schema` structured output and `/embeddings` on its OpenAI
 *   endpoint; `seed` is not documented there, so not sent.
 * - `openrouter`: `json_schema` and `seed` depend on the model it routes to, so neither is
 *   assumed unless the model's own `supported_parameters` say so (recorded as the endpoint's
 *   `facts` when it is picked from the list, #266); it serves `/embeddings` (checked on
 *   22 December 2026, with its embedding models at `/embeddings/models`).
 * - `vercel-gateway` (checked 22 December 2026 against its public `GET /models`): bearer auth
 *   with `AI_GATEWAY_API_KEY`; `/embeddings` (with `dimensions`); `response_format: json_schema`
 *   on most language models (each lists `structured_outputs` in `supported_parameters`, so a
 *   model's own entry decides when it is known); `max_tokens`; no model lists `seed`, so it is
 *   not sent; `temperature` on most, and a model marked otherwise has it left out.
 * - `dimensions` on embeddings: documented by OpenAI, OpenRouter (its embeddings request schema)
 *   and the Vercel AI Gateway ("auto-mapped to each provider's expected field"), checked on
 *   22 December 2026; Gemini's OpenAI-compatible page shows none (its native API calls it
 *   `output_dimensionality`), so it is not sent there and the vector is shortened when stored.
 * - `openai-compatible` (Groq, Mistral, Together, Azure OpenAI, ...): only the common core of the
 *   request is assumed, so neither `json_schema` nor `seed` is sent.
 * A server that refuses `json_schema` with HTTP 400 anyway is asked once more with the
 * instruction (#120, `#src/client.ts`).
 */
export const PROVIDER_REGISTRY: Readonly<Record<ModelProvider, ProviderProfile>> = Object.freeze({
  "llama-cpp": localServer("llama-cpp"),
  ollama: localServer("ollama"),
  vllm: localServer("vllm"),
  openai: {
    base: PROVIDER_BASES.openai,
    keyVariable: "OPENAI_API_KEY",
    auth: "bearer",
    embeddings: "yes",
    embeddingDimensions: true,
    jsonSchema: true,
    maxTokensField: "max_completion_tokens",
    seed: true,
    temperature: true,
  },
  anthropic: {
    base: PROVIDER_BASES.anthropic,
    keyVariable: "ANTHROPIC_API_KEY",
    auth: "bearer",
    embeddings: "no",
    embeddingDimensions: false,
    jsonSchema: false,
    maxTokensField: "max_tokens",
    seed: false,
    temperature: false,
  },
  gemini: {
    base: PROVIDER_BASES.gemini,
    keyVariable: "GEMINI_API_KEY",
    auth: "bearer",
    embeddings: "yes",
    embeddingDimensions: false,
    jsonSchema: true,
    maxTokensField: "max_tokens",
    seed: false,
    temperature: true,
  },
  openrouter: {
    base: PROVIDER_BASES.openrouter,
    keyVariable: "OPENROUTER_API_KEY",
    auth: "bearer",
    embeddings: "yes",
    embeddingDimensions: true,
    jsonSchema: false,
    maxTokensField: "max_tokens",
    seed: false,
    temperature: true,
  },
  "vercel-gateway": {
    base: PROVIDER_BASES["vercel-gateway"],
    keyVariable: "AI_GATEWAY_API_KEY",
    auth: "bearer",
    embeddings: "yes",
    embeddingDimensions: true,
    jsonSchema: true,
    maxTokensField: "max_tokens",
    seed: false,
    temperature: true,
  },
  "openai-compatible": {
    base: PROVIDER_BASES["openai-compatible"],
    keyVariable: null,
    auth: "bearer",
    embeddings: "if_offered",
    embeddingDimensions: false,
    jsonSchema: false,
    maxTokensField: "max_tokens",
    seed: false,
    temperature: true,
  },
});

/** The registry row for `provider`. */
export const providerProfile = (provider: ModelProvider): ProviderProfile =>
  PROVIDER_REGISTRY[provider];

/** The request options one model's calls take, and its own cap on the reply's length. */
export interface RequestShape
  extends Pick<ProviderProfile, "jsonSchema" | "maxTokensField" | "seed" | "temperature"> {
  readonly maxOutputTokens?: number;
}

/**
 * The shape of `endpoint`'s requests: the provider's row, with what the model's own list entry
 * said where it was recorded (`facts`, #266). A model that is known to refuse `json_schema`,
 * `seed` or `temperature` does not get it; a provider row that does not send one is never
 * overridden into sending it unless the model says it takes it.
 */
export function requestShape(endpoint: Pick<ModelEndpoint, "provider" | "facts">): RequestShape {
  const row = providerProfile(endpoint.provider);
  const facts = endpoint.facts ?? {};
  return {
    jsonSchema: facts.supportsJsonSchema ?? row.jsonSchema,
    maxTokensField: row.maxTokensField,
    seed: facts.supportsSeed ?? row.seed,
    temperature: facts.supportsTemperature ?? row.temperature,
    ...(facts.maxOutputTokens !== undefined && { maxOutputTokens: facts.maxOutputTokens }),
  };
}

/** The request headers that carry `key` in `style`. */
export function authHeaders(style: AuthStyle, key: string): Readonly<Record<string, string>> {
  switch (style) {
    case "bearer":
      return { authorization: `Bearer ${key}` };
    case "goog-api-key":
      return { "x-goog-api-key": key };
  }
}

const NO_EMBEDDINGS = aaError(
  "USER_INVALID_ARGUMENT",
  "This provider has no embeddings endpoint; use a local server or another provider for embeddings",
);

/**
 * Refuses a provider with no embeddings endpoint (`anthropic`) for the embeddings
 * role; the chat and embeddings providers are configured separately, so a hosted chat model can
 * pair with local embeddings. `if_offered` passes: the server decides.
 */
export const checkEmbeddingsProvider = (provider: ModelProvider): Result<void> =>
  providerProfile(provider).embeddings === "no" ? err(NO_EMBEDDINGS) : ok(undefined);
